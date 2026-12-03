import {
  AlertStatus,
  Prisma,
  StockAlertType,
  StockMovementType,
} from '@prisma/client';
import {
  ADJUSTMENT_REASON_OPTIONS,
  computeStockHealth,
  computeValuationInr,
  fromMilliUnits,
  fromPaise,
  hasPermission,
  sumMoneyInr,
  toMilliUnits,
  toPaise,
  type BulkUploadRecordDto,
  type InventoryOverviewDto,
  type InventoryProductDto,
  type InventorySettingsDto,
  type StockAlertDto,
  type StockMovementDto,
} from '@ruchiloka/shared';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import {
  mapInventoryProductDto,
  mapStockMovementDto,
  PRODUCT_INCLUDE,
  syncAlertsForProduct,
  toNum,
} from './inventory.helpers';

function canViewCosts(actor: AuthenticatedRequestUser): boolean {
  return Boolean(actor.staff?.isSuperAdmin || hasPermission(actor.staff?.permissions, 'inventory.cost.view'));
}

function canViewStockQty(actor: AuthenticatedRequestUser, allowWaiterViewStockQty: boolean): boolean {
  if (actor.staff?.isSuperAdmin) return true;
  if (hasPermission(actor.staff?.permissions, 'inventory.adjust')) return true;
  if (hasPermission(actor.staff?.permissions, 'inventory.edit')) return true;
  if (hasPermission(actor.staff?.permissions, 'inventory.reports.view')) return true;
  if (actor.staff?.roleSlug === 'waiter') return allowWaiterViewStockQty;
  return hasPermission(actor.staff?.permissions, 'inventory.view');
}

function resolveAdjustmentReasonText(reasonCode: string, notes?: string): {
  label: string;
  movementTypeFor: (deltaMilli: number, mode: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT') => StockMovementType;
} {
  const match = ADJUSTMENT_REASON_OPTIONS.find((r) => r.code === reasonCode);
  const label = match ? match.label : reasonCode;

  return {
    label,
    movementTypeFor: (deltaMilli, mode) => {
      if (reasonCode === 'DAMAGED_PRODUCTS') return StockMovementType.DAMAGE;
      if (reasonCode === 'EXPIRED_PRODUCTS') return StockMovementType.EXPIRY;
      if (reasonCode === 'WASTAGE') return StockMovementType.WASTAGE;
      if (reasonCode === 'CUSTOMER_RETURN') return StockMovementType.RETURN;
      if (reasonCode === 'NEW_PURCHASE' || reasonCode === 'STOCK_RECEIVED') {
        return StockMovementType.PURCHASE_RECEIVED;
      }
      if (mode === 'SET_EXACT') return StockMovementType.EXACT_CORRECTION;
      return deltaMilli >= 0 ? StockMovementType.MANUAL_INCREASE : StockMovementType.MANUAL_DECREASE;
    },
  };
}

export async function getInventoryOverview(actor: AuthenticatedRequestUser): Promise<InventoryOverviewDto> {
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const [settings, products, activeAlertsCount, recentMovements, recentUploads] = await Promise.all([
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
      tx.inventoryProduct.findMany({
        include: PRODUCT_INCLUDE,
        orderBy: [{ lastStockUpdatedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      tx.inventoryAlert.count({ where: { status: AlertStatus.ACTIVE } }),
      tx.inventoryStockMovement.findMany({
        include: {
          product: { include: { unit: true } },
          employee: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      tx.inventoryUpload.findMany({
        include: {
          uploadedBy: { select: { email: true } },
          approvedBy: { select: { email: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    const allowQty = canViewStockQty(actor, settings?.allowWaiterViewStockQty ?? true);
    const activeProducts = products.filter((p) => p.isActive);
    const archivedProducts = products.length - activeProducts.length;
    const expiryWarningDays = settings?.expiryWarningDays ?? 14;
    const soonThreshold = new Date(Date.now() + expiryWarningDays * 24 * 60 * 60 * 1000);

    let healthyCount = 0;
    let lowStockCount = 0;
    let criticalStockCount = 0;
    let outOfStockCount = 0;
    let expiringSoonCount = 0;
    let totalMilliUnits = 0;
    const valuations: number[] = [];
    const needingReplenishment: InventoryProductDto[] = [];

    for (const p of activeProducts) {
      const qty = toNum(p.currentQuantity);
      const min = toNum(p.minimumStock);
      const crit = toNum(p.criticalStock);
      totalMilliUnits += toMilliUnits(qty);

      const health = computeStockHealth(qty, min, crit);
      if (health === 'HEALTHY') healthyCount++;
      else if (health === 'LOW') lowStockCount++;
      else if (health === 'CRITICAL') criticalStockCount++;
      else outOfStockCount++;

      if (health !== 'HEALTHY' && needingReplenishment.length < 10) {
        needingReplenishment.push(
          mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty })
        );
      }

      if (includeCosts) {
        valuations.push(computeValuationInr(toNum(p.averagePurchaseCost), qty));
      }

      const nextExp = p.batches?.[0]?.expiryDate;
      if (nextExp && nextExp <= soonThreshold) {
        expiringSoonCount++;
      }
    }

    const recentProducts = [...activeProducts]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 5)
      .map((p) => mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty }));

    const uploadDtos: BulkUploadRecordDto[] = recentUploads.map((u) => ({
      id: u.id,
      uploadCode: u.uploadCode,
      fileName: u.fileName,
      uploadMode: u.uploadMode,
      status: u.status,
      totalRows: u.totalRows,
      matchedRows: u.matchedRows,
      unmatchedRows: u.unmatchedRows,
      invalidRows: 0,
      duplicateSkuRows: 0,
      successfulRows: u.successfulRows,
      failedRows: u.failedRows,
      stockIncreasesCount: u.stockIncreasesCount,
      stockDecreasesCount: u.stockDecreasesCount,
      uploadedByEmail: u.uploadedBy.email,
      approvedByEmail: u.approvedBy?.email ?? null,
      confirmedAt: u.confirmedAt?.toISOString() ?? null,
      errorSummary: u.errorSummary,
      createdAt: u.createdAt.toISOString(),
    }));

    return {
      kpis: {
        totalProducts: products.length,
        activeProducts: activeProducts.length,
        archivedProducts,
        totalUnitsInStock: fromMilliUnits(totalMilliUnits),
        totalInventoryValuationInr: includeCosts ? sumMoneyInr(valuations) : null,
        healthyCount,
        lowStockCount,
        criticalStockCount,
        outOfStockCount,
        expiringSoonCount,
        activeAlertsCount,
      },
      productsNeedingReplenishment: needingReplenishment,
      recentMovements: recentMovements.map((m) => mapStockMovementDto(m, includeCosts)),
      recentUploads: uploadDtos,
      recentProducts,
    };
  });
}

export async function listInventoryCategoriesAndUnits(actor: AuthenticatedRequestUser) {
  return runWithRbacContext(actor, async (tx) => {
    const [categories, units] = await Promise.all([
      tx.inventoryCategory.findMany({
        include: { _count: { select: { products: true } } },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      }),
      tx.inventoryUnit.findMany({
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      }),
    ]);

    return {
      categories: categories.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        description: c.description,
        displayOrder: c.displayOrder,
        productCount: c._count.products,
      })),
      units: units.map((u) => ({
        id: u.id,
        code: u.code,
        name: u.name,
        abbreviation: u.abbreviation,
        allowDecimal: u.allowDecimal,
        isSystem: u.isSystem,
      })),
    };
  });
}

export async function createInventoryCategory(params: {
  actor: AuthenticatedRequestUser;
  input: { name: string; description?: string };
}) {
  const slug =
    params.input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`;

  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryCategory.findUnique({ where: { slug } });
    if (existing) {
      throw new HttpError(409, 'Category already exists.', 'DUPLICATE_CATEGORY');
    }
    const count = await tx.inventoryCategory.count();
    return tx.inventoryCategory.create({
      data: {
        slug,
        name: params.input.name,
        description: params.input.description || null,
        displayOrder: count + 1,
      },
    });
  });
}

export async function createInventoryUnit(params: {
  actor: AuthenticatedRequestUser;
  input: { code: string; name: string; abbreviation: string; allowDecimal: boolean };
}) {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryUnit.findUnique({ where: { code: params.input.code } });
    if (existing) {
      throw new HttpError(409, 'Unit code already exists.', 'DUPLICATE_UNIT');
    }
    return tx.inventoryUnit.create({
      data: {
        code: params.input.code,
        name: params.input.name,
        abbreviation: params.input.abbreviation,
        allowDecimal: params.input.allowDecimal,
        isSystem: false,
      },
    });
  });
}

export async function listInventoryProducts(
  actor: AuthenticatedRequestUser,
  params: {
    page?: number;
    pageSize?: number;
    search?: string;
    categoryId?: string;
    supplierId?: string;
    health?: string;
    active?: 'all' | 'active' | 'archived';
    sort?: string;
  }
) {
  const includeCosts = canViewCosts(actor);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 25));

  return runWithRbacContext(actor, async (tx) => {
    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    const allowQty = canViewStockQty(actor, settings?.allowWaiterViewStockQty ?? true);

    const where: Prisma.InventoryProductWhereInput = {};
    if (params.active === 'archived') {
      where.isActive = false;
    } else if (params.active !== 'all') {
      where.isActive = true;
    }

    if (params.categoryId) where.categoryId = params.categoryId;
    if (params.supplierId) where.primarySupplierId = params.supplierId;

    if (params.search && params.search.trim().length > 0) {
      const q = params.search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { sku: { contains: q, mode: 'insensitive' } },
        { barcode: { contains: q, mode: 'insensitive' } },
        { companyName: { contains: q, mode: 'insensitive' } },
        { brandName: { contains: q, mode: 'insensitive' } },
      ];
    }

    const orderBy: Prisma.InventoryProductOrderByWithRelationInput =
      params.sort === 'sku'
        ? { sku: 'asc' }
        : params.sort === 'stock_asc'
          ? { currentQuantity: 'asc' }
          : params.sort === 'stock_desc'
            ? { currentQuantity: 'desc' }
            : params.sort === 'updated'
              ? { updatedAt: 'desc' }
              : { name: 'asc' };

    // When filtering by computed health state, retrieve bounded candidate keys cleanly
    const allMatched = await tx.inventoryProduct.findMany({
      where,
      include: PRODUCT_INCLUDE,
      orderBy,
      take: params.health ? 1000 : undefined,
      skip: params.health ? undefined : (page - 1) * pageSize,
      ...(params.health ? {} : { take: pageSize }),
    });

    const mapped = allMatched.map((p) =>
      mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty })
    );

    if (params.health && ['HEALTHY', 'LOW', 'CRITICAL', 'OUT_OF_STOCK'].includes(params.health)) {
      const filtered = mapped.filter((m) => m.stockHealth === params.health);
      const total = filtered.length;
      const sliced = filtered.slice((page - 1) * pageSize, page * pageSize);
      return {
        items: sliced,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      };
    }

    const total = await tx.inventoryProduct.count({ where });
    return {
      items: mapped,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getInventoryProductDetail(actor: AuthenticatedRequestUser, productId: string) {
  const includeCosts = canViewCosts(actor);
  return runWithRbacContext(actor, async (tx) => {
    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    const allowQty = canViewStockQty(actor, settings?.allowWaiterViewStockQty ?? true);

    const product = await tx.inventoryProduct.findUnique({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });
    if (!product) {
      throw new HttpError(404, 'Inventory product not found.', 'PRODUCT_NOT_FOUND');
    }

    const [batches, movements, alerts] = await Promise.all([
      tx.inventoryBatch.findMany({
        where: { productId },
        include: { supplier: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      tx.inventoryStockMovement.findMany({
        where: { productId },
        include: {
          product: { include: { unit: true } },
          employee: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      tx.inventoryAlert.findMany({
        where: { productId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    return {
      product: mapInventoryProductDto(product, { includeCosts, includeQuantity: allowQty }),
      batches: batches.map((b) => ({
        id: b.id,
        productId: b.productId,
        supplierId: b.supplierId,
        supplierName: b.supplier?.name ?? null,
        batchNumber: b.batchNumber,
        invoiceNumber: b.invoiceNumber,
        purchaseDate: b.purchaseDate?.toISOString() ?? null,
        manufacturingDate: b.manufacturingDate?.toISOString() ?? null,
        expiryDate: b.expiryDate?.toISOString() ?? null,
        quantityReceived: fromMilliUnits(toMilliUnits(toNum(b.quantityReceived))),
        quantityRemaining: fromMilliUnits(toMilliUnits(toNum(b.quantityRemaining))),
        unitCost: includeCosts ? fromPaise(toPaise(toNum(b.unitCost))) : null,
        createdAt: b.createdAt.toISOString(),
      })),
      movements: movements.map((m) => mapStockMovementDto(m, includeCosts)),
      alerts,
    };
  });
}

export async function createInventoryProduct(params: {
  actor: AuthenticatedRequestUser;
  input: Record<string, unknown> & {
    name: string;
    sku: string;
    barcode?: string | null;
    description?: string | null;
    imageUrl?: string | null;
    categoryId: string;
    subcategory?: string | null;
    productType?: string | null;
    isActive: boolean;
    companyName: string;
    brandName: string;
    variant?: string | null;
    manufacturerRef?: string | null;
    purchaseCost: number;
    sellingPrice: number;
    lastPurchasePrice?: number | null;
    taxRatePercent: number;
    openingQuantity: number;
    currentQuantity?: number;
    minimumStock: number;
    criticalStock: number;
    maximumStock?: number | null;
    reorderQuantity: number;
    unitId: string;
    primarySupplierId?: string | null;
    storageLocation?: string | null;
    trackBatchExpiry: boolean;
    initialBatchNumber?: string | null;
    initialInvoiceNumber?: string | null;
    initialPurchaseDate?: string | null;
    initialManufacturingDate?: string | null;
    initialExpiryDate?: string | null;
  };
  ipAddress?: string;
}): Promise<InventoryProductDto> {
  const { input, actor } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const existingSku = await tx.inventoryProduct.findUnique({
      where: { sku: input.sku },
    });
    if (existingSku) {
      throw new HttpError(409, `SKU "${input.sku}" already exists in inventory.`, 'DUPLICATE_SKU');
    }

    const [unit, category, settings] = await Promise.all([
      tx.inventoryUnit.findUnique({ where: { id: input.unitId } }),
      tx.inventoryCategory.findUnique({ where: { id: input.categoryId } }),
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
    ]);

    if (!unit) throw new HttpError(404, 'Selected unit does not exist.', 'UNIT_NOT_FOUND');
    if (!category) throw new HttpError(404, 'Selected category does not exist.', 'CATEGORY_NOT_FOUND');

    const openingQty = fromMilliUnits(toMilliUnits(input.openingQuantity));
    const currentQty =
      input.currentQuantity !== undefined
        ? fromMilliUnits(toMilliUnits(input.currentQuantity))
        : openingQty;

    if (!unit.allowDecimal && (!Number.isInteger(openingQty) || !Number.isInteger(currentQty))) {
      throw new HttpError(
        400,
        `Unit "${unit.name}" only accepts whole numbers.`,
        'DECIMAL_NOT_ALLOWED_FOR_UNIT'
      );
    }

    const purchaseCost = fromPaise(toPaise(input.purchaseCost));
    const sellingPrice = fromPaise(toPaise(input.sellingPrice));
    const lastPurchasePrice =
      input.lastPurchasePrice !== undefined && input.lastPurchasePrice !== null
        ? fromPaise(toPaise(input.lastPurchasePrice))
        : purchaseCost;

    const created = await tx.inventoryProduct.create({
      data: {
        name: input.name,
        sku: input.sku,
        barcode: input.barcode || null,
        description: input.description || null,
        imageUrl: input.imageUrl || null,
        categoryId: input.categoryId,
        subcategory: input.subcategory || null,
        productType: input.productType || null,
        isActive: input.isActive,

        companyName: input.companyName,
        brandName: input.brandName,
        variant: input.variant || null,
        manufacturerRef: input.manufacturerRef || null,

        purchaseCost,
        sellingPrice,
        lastPurchasePrice,
        averagePurchaseCost: purchaseCost,
        taxRatePercent: input.taxRatePercent,

        openingQuantity: openingQty,
        currentQuantity: currentQty,
        minimumStock: fromMilliUnits(toMilliUnits(input.minimumStock)),
        criticalStock: fromMilliUnits(toMilliUnits(input.criticalStock)),
        maximumStock:
          input.maximumStock !== undefined && input.maximumStock !== null
            ? fromMilliUnits(toMilliUnits(input.maximumStock))
            : null,
        reorderQuantity: fromMilliUnits(toMilliUnits(input.reorderQuantity)),
        unitId: input.unitId,

        primarySupplierId: input.primarySupplierId || null,
        storageLocation: input.storageLocation || null,
        trackBatchExpiry: input.trackBatchExpiry,
        lastStockUpdatedAt: new Date(),
        createdById: actor.id,
        lastEditedById: actor.id,
      },
      include: PRODUCT_INCLUDE,
    });

    if (currentQty > 0) {
      await tx.inventoryStockMovement.create({
        data: {
          productId: created.id,
          movementType: StockMovementType.OPENING_STOCK,
          previousQuantity: 0,
          quantityChange: currentQty,
          finalQuantity: currentQty,
          unitCostAtTime: purchaseCost,
          reason: 'Initial opening stock balance',
          employeeId: actor.id,
          employeeEmail: actor.email,
        },
      });
    }

    if (
      input.initialBatchNumber ||
      input.initialInvoiceNumber ||
      input.initialExpiryDate ||
      input.initialPurchaseDate
    ) {
      await tx.inventoryBatch.create({
        data: {
          productId: created.id,
          supplierId: input.primarySupplierId || null,
          batchNumber: input.initialBatchNumber || null,
          invoiceNumber: input.initialInvoiceNumber || null,
          purchaseDate: input.initialPurchaseDate ? new Date(input.initialPurchaseDate) : null,
          manufacturingDate: input.initialManufacturingDate
            ? new Date(input.initialManufacturingDate)
            : null,
          expiryDate: input.initialExpiryDate ? new Date(input.initialExpiryDate) : null,
          quantityReceived: currentQty,
          quantityRemaining: currentQty,
          unitCost: purchaseCost,
        },
      });
    }

    await syncAlertsForProduct(
      tx,
      created,
      unit.abbreviation,
      settings?.expiryWarningDays ?? 14
    );

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'INVENTORY_PRODUCT_CREATED',
      entityType: 'InventoryProduct',
      entityId: created.id,
      metadata: { sku: created.sku, name: created.name, openingQty: currentQty },
      ipAddress: params.ipAddress,
    });

    return mapInventoryProductDto(created, { includeCosts, includeQuantity: true });
  });
}

export async function updateInventoryProductMetadata(params: {
  actor: AuthenticatedRequestUser;
  productId: string;
  input: Record<string, unknown> & { expectedVersion?: number };
  ipAddress?: string;
}): Promise<InventoryProductDto> {
  const { actor, productId, input } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const existing = await tx.inventoryProduct.findUnique({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });
    if (!existing) {
      throw new HttpError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    }

    if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
      throw new HttpError(
        409,
        'This product was modified concurrently. Please refresh before saving metadata.',
        'CONCURRENT_MODIFICATION'
      );
    }

    if (typeof input.sku === 'string' && input.sku !== existing.sku) {
      const dup = await tx.inventoryProduct.findUnique({ where: { sku: input.sku } });
      if (dup) {
        throw new HttpError(409, `SKU "${input.sku}" is already used by another product.`, 'DUPLICATE_SKU');
      }
    }

    // Notice: currentQuantity is intentionally NEVER included in direct product metadata updates
    const updateData: Prisma.InventoryProductUpdateInput = {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.sku !== undefined ? { sku: input.sku as string } : {}),
      ...(input.barcode !== undefined ? { barcode: (input.barcode as string) || null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) || null } : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: (input.imageUrl as string) || null } : {}),
      ...(input.categoryId !== undefined ? { category: { connect: { id: input.categoryId as string } } } : {}),
      ...(input.subcategory !== undefined ? { subcategory: (input.subcategory as string) || null } : {}),
      ...(input.productType !== undefined ? { productType: (input.productType as string) || null } : {}),
      ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
      ...(input.companyName !== undefined ? { companyName: input.companyName as string } : {}),
      ...(input.brandName !== undefined ? { brandName: input.brandName as string } : {}),
      ...(input.variant !== undefined ? { variant: (input.variant as string) || null } : {}),
      ...(input.manufacturerRef !== undefined ? { manufacturerRef: (input.manufacturerRef as string) || null } : {}),
      ...(input.purchaseCost !== undefined
        ? { purchaseCost: fromPaise(toPaise(input.purchaseCost as number)) }
        : {}),
      ...(input.sellingPrice !== undefined
        ? { sellingPrice: fromPaise(toPaise(input.sellingPrice as number)) }
        : {}),
      ...(input.taxRatePercent !== undefined ? { taxRatePercent: Number(input.taxRatePercent) } : {}),
      ...(input.minimumStock !== undefined
        ? { minimumStock: fromMilliUnits(toMilliUnits(input.minimumStock as number)) }
        : {}),
      ...(input.criticalStock !== undefined
        ? { criticalStock: fromMilliUnits(toMilliUnits(input.criticalStock as number)) }
        : {}),
      ...(input.maximumStock !== undefined
        ? {
            maximumStock:
              input.maximumStock === null
                ? null
                : fromMilliUnits(toMilliUnits(input.maximumStock as number)),
          }
        : {}),
      ...(input.reorderQuantity !== undefined
        ? { reorderQuantity: fromMilliUnits(toMilliUnits(input.reorderQuantity as number)) }
        : {}),
      ...(input.unitId !== undefined ? { unit: { connect: { id: input.unitId as string } } } : {}),
      ...(input.primarySupplierId !== undefined
        ? input.primarySupplierId
          ? { primarySupplier: { connect: { id: input.primarySupplierId as string } } }
          : { primarySupplier: { disconnect: true } }
        : {}),
      ...(input.storageLocation !== undefined
        ? { storageLocation: (input.storageLocation as string) || null }
        : {}),
      ...(input.trackBatchExpiry !== undefined ? { trackBatchExpiry: Boolean(input.trackBatchExpiry) } : {}),
      version: { increment: 1 },
      lastEditedById: actor.id,
    };

    const updated = await tx.inventoryProduct.update({
      where: { id: productId },
      data: updateData,
      include: PRODUCT_INCLUDE,
    });

    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    await syncAlertsForProduct(tx, updated, updated.unit.abbreviation, settings?.expiryWarningDays ?? 14);

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'INVENTORY_PRODUCT_UPDATED',
      entityType: 'InventoryProduct',
      entityId: updated.id,
      metadata: { sku: updated.sku, version: updated.version },
      ipAddress: params.ipAddress,
    });

    return mapInventoryProductDto(updated, { includeCosts, includeQuantity: true });
  });
}

export async function archiveOrRestoreProduct(params: {
  actor: AuthenticatedRequestUser;
  productId: string;
  isActive: boolean;
  ipAddress?: string;
}): Promise<InventoryProductDto> {
  const includeCosts = canViewCosts(params.actor);
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryProduct.findUnique({ where: { id: params.productId } });
    if (!existing) {
      throw new HttpError(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    }

    const updated = await tx.inventoryProduct.update({
      where: { id: params.productId },
      data: {
        isActive: params.isActive,
        version: { increment: 1 },
        lastEditedById: params.actor.id,
      },
      include: PRODUCT_INCLUDE,
    });

    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    await syncAlertsForProduct(tx, updated, updated.unit.abbreviation, settings?.expiryWarningDays ?? 14);

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: params.isActive ? 'INVENTORY_PRODUCT_RESTORED' : 'INVENTORY_PRODUCT_ARCHIVED',
      entityType: 'InventoryProduct',
      entityId: updated.id,
      metadata: { sku: updated.sku },
      ipAddress: params.ipAddress,
    });

    return mapInventoryProductDto(updated, { includeCosts, includeQuantity: true });
  });
}

/**
 * Atomic manual stock adjustment (+ / - / Set Exact Quantity) with optimistic concurrency
 * version locking, negative-stock protection, immutable movement logging, and alert sync.
 */
export async function adjustProductStock(params: {
  actor: AuthenticatedRequestUser;
  productId: string;
  input: {
    mode: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT';
    quantityValue: number;
    expectedVersion: number;
    reasonCode: string;
    notes?: string;
  };
  ipAddress?: string;
}): Promise<{ product: InventoryProductDto; movement: StockMovementDto }> {
  const { actor, productId, input } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const [current, settings] = await Promise.all([
      tx.inventoryProduct.findUnique({
        where: { id: productId },
        include: PRODUCT_INCLUDE,
      }),
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
    ]);

    if (!current) {
      throw new HttpError(404, 'Inventory product not found.', 'PRODUCT_NOT_FOUND');
    }
    if (!current.isActive) {
      throw new HttpError(400, 'Cannot adjust stock on an archived product.', 'PRODUCT_ARCHIVED');
    }

    if (!current.unit.allowDecimal && !Number.isInteger(input.quantityValue)) {
      throw new HttpError(
        400,
        `Unit "${current.unit.name}" requires whole number quantities.`,
        'DECIMAL_NOT_ALLOWED_FOR_UNIT'
      );
    }

    const prevMilli = toMilliUnits(toNum(current.currentQuantity));
    const valMilli = toMilliUnits(input.quantityValue);

    let nextMilli = prevMilli;
    if (input.mode === 'INCREMENT') {
      if (valMilli <= 0) {
        throw new HttpError(400, 'Increase amount must be greater than zero.', 'INVALID_QUANTITY');
      }
      nextMilli = prevMilli + valMilli;
    } else if (input.mode === 'DECREMENT') {
      if (valMilli <= 0) {
        throw new HttpError(400, 'Decrease amount must be greater than zero.', 'INVALID_QUANTITY');
      }
      nextMilli = prevMilli - valMilli;
    } else {
      nextMilli = valMilli;
    }

    if (nextMilli < 0) {
      throw new HttpError(
        400,
        `Insufficient stock. Current stock is ${fromMilliUnits(prevMilli)} ${current.unit.abbreviation}; stock cannot go negative.`,
        'NEGATIVE_STOCK_FORBIDDEN'
      );
    }

    const deltaMilli = nextMilli - prevMilli;
    if (deltaMilli === 0) {
      throw new HttpError(
        400,
        'New quantity matches current stock; no quantity change to record.',
        'NO_CHANGE'
      );
    }

    // Optimistic concurrency lock: fails cleanly if another staff member saved first
    const lockResult = await tx.inventoryProduct.updateMany({
      where: {
        id: productId,
        version: input.expectedVersion,
      },
      data: {
        currentQuantity: fromMilliUnits(nextMilli),
        version: { increment: 1 },
        lastStockUpdatedAt: new Date(),
        lastEditedById: actor.id,
      },
    });

    if (lockResult.count === 0) {
      throw new HttpError(
        409,
        'Another team member updated this item just before your save. Please refresh to see the latest count before reapplying.',
        'CONCURRENT_MODIFICATION',
        { latestQuantity: fromMilliUnits(prevMilli), latestVersion: current.version }
      );
    }

    const reasonInfo = resolveAdjustmentReasonText(input.reasonCode, input.notes);
    const movementType = reasonInfo.movementTypeFor(deltaMilli, input.mode);

    const movementRow = await tx.inventoryStockMovement.create({
      data: {
        productId,
        movementType,
        previousQuantity: fromMilliUnits(prevMilli),
        quantityChange: fromMilliUnits(deltaMilli),
        finalQuantity: fromMilliUnits(nextMilli),
        unitCostAtTime: toNum(current.averagePurchaseCost),
        reason: reasonInfo.label,
        notes: input.notes?.trim() || null,
        employeeId: actor.id,
        employeeEmail: actor.email,
      },
      include: {
        product: { include: { unit: true } },
        employee: { select: { name: true } },
      },
    });

    const refreshed = await tx.inventoryProduct.findUniqueOrThrow({
      where: { id: productId },
      include: PRODUCT_INCLUDE,
    });

    await syncAlertsForProduct(
      tx,
      refreshed,
      refreshed.unit.abbreviation,
      settings?.expiryWarningDays ?? 14
    );

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'INVENTORY_STOCK_ADJUSTED',
      entityType: 'InventoryProduct',
      entityId: productId,
      metadata: {
        sku: refreshed.sku,
        mode: input.mode,
        previousQuantity: fromMilliUnits(prevMilli),
        finalQuantity: fromMilliUnits(nextMilli),
        delta: fromMilliUnits(deltaMilli),
        reason: reasonInfo.label,
      },
      ipAddress: params.ipAddress,
    });

    return {
      product: mapInventoryProductDto(refreshed, { includeCosts, includeQuantity: true }),
      movement: mapStockMovementDto(movementRow, includeCosts),
    };
  });
}

export async function listStockAlerts(
  actor: AuthenticatedRequestUser,
  params: { status?: string; alertType?: string }
): Promise<StockAlertDto[]> {
  return runWithRbacContext(actor, async (tx) => {
    const where: Prisma.InventoryAlertWhereInput = {};
    if (params.status && ['ACTIVE', 'REVIEWED', 'RESOLVED'].includes(params.status)) {
      where.status = params.status as AlertStatus;
    } else if (params.status !== 'ALL') {
      where.status = { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] };
    }

    if (
      params.alertType &&
      ['LOW_STOCK', 'CRITICAL_STOCK', 'OUT_OF_STOCK', 'EXPIRING_SOON', 'EXPIRED'].includes(
        params.alertType
      )
    ) {
      where.alertType = params.alertType as StockAlertType;
    }

    const alerts = await tx.inventoryAlert.findMany({
      where,
      include: {
        product: {
          include: {
            category: true,
            unit: true,
            primarySupplier: true,
          },
        },
        reviewedBy: { select: { email: true } },
      },
      orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
      take: 250,
    });

    return alerts.map((a) => ({
      id: a.id,
      productId: a.productId,
      productName: a.product.name,
      productSku: a.product.sku,
      categoryName: a.product.category.name,
      unitAbbreviation: a.product.unit.abbreviation,
      currentQuantity: fromMilliUnits(toMilliUnits(toNum(a.product.currentQuantity))),
      minimumStock: fromMilliUnits(toMilliUnits(toNum(a.product.minimumStock))),
      criticalStock: fromMilliUnits(toMilliUnits(toNum(a.product.criticalStock))),
      reorderQuantity: fromMilliUnits(toMilliUnits(toNum(a.product.reorderQuantity))),
      supplierId: a.product.primarySupplierId,
      supplierName: a.product.primarySupplier?.name ?? null,
      supplierPhone: a.product.primarySupplier?.phone ?? null,
      alertType: a.alertType,
      thresholdValue: a.thresholdValue !== null ? toNum(a.thresholdValue) : null,
      message: a.message,
      status: a.status,
      reviewedByEmail: a.reviewedBy?.email ?? null,
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      reviewNote: a.reviewNote,
      lastStockUpdatedAt: a.product.lastStockUpdatedAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    }));
  });
}

export async function markStockAlertReviewed(params: {
  actor: AuthenticatedRequestUser;
  alertId: string;
  reviewNote?: string;
  ipAddress?: string;
}) {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryAlert.findUnique({ where: { id: params.alertId } });
    if (!existing) {
      throw new HttpError(404, 'Alert not found.', 'ALERT_NOT_FOUND');
    }

    // Notice: Marking reviewed NEVER alters product.currentQuantity
    const updated = await tx.inventoryAlert.update({
      where: { id: params.alertId },
      data: {
        status: AlertStatus.REVIEWED,
        reviewedById: params.actor.id,
        reviewedAt: new Date(),
        reviewNote: params.reviewNote?.trim() || null,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_ALERT_REVIEWED',
      entityType: 'InventoryAlert',
      entityId: updated.id,
      metadata: { alertType: updated.alertType, reviewNote: updated.reviewNote },
      ipAddress: params.ipAddress,
    });

    return updated;
  });
}

export async function listStockMovements(
  actor: AuthenticatedRequestUser,
  params: {
    page?: number;
    pageSize?: number;
    productId?: string;
    movementType?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }
) {
  const includeCosts = canViewCosts(actor);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, params.pageSize ?? 30));

  return runWithRbacContext(actor, async (tx) => {
    const where: Prisma.InventoryStockMovementWhereInput = {};
    if (params.productId) where.productId = params.productId;
    if (params.movementType) {
      where.movementType = params.movementType as StockMovementType;
    }
    if (params.search && params.search.trim().length > 0) {
      const q = params.search.trim();
      where.OR = [
        { reason: { contains: q, mode: 'insensitive' } },
        { employeeEmail: { contains: q, mode: 'insensitive' } },
        { product: { name: { contains: q, mode: 'insensitive' } } },
        { product: { sku: { contains: q, mode: 'insensitive' } } },
      ];
    }
    if (params.fromDate || params.toDate) {
      where.createdAt = {
        ...(params.fromDate ? { gte: new Date(`${params.fromDate}T00:00:00.000Z`) } : {}),
        ...(params.toDate ? { lte: new Date(`${params.toDate}T23:59:59.999Z`) } : {}),
      };
    }

    const [rows, total] = await Promise.all([
      tx.inventoryStockMovement.findMany({
        where,
        include: {
          product: { include: { unit: true } },
          employee: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      tx.inventoryStockMovement.count({ where }),
    ]);

    return {
      items: rows.map((r) => mapStockMovementDto(r, includeCosts)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });
}

export async function getInventorySettingsRecord(
  actor: AuthenticatedRequestUser
): Promise<InventorySettingsDto> {
  return runWithRbacContext(actor, async (tx) => {
    const s = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    if (!s) {
      return {
        defaultMinimumStock: 5,
        defaultCriticalStock: 2,
        expiryWarningDays: 14,
        invitationExpiryHours: 48,
        requireReasonForManualAdjust: true,
        allowWaiterViewStockQty: true,
        enableExpiryAlerts: true,
        currencyCode: 'INR',
        updatedAt: new Date().toISOString(),
      };
    }
    return {
      defaultMinimumStock: toNum(s.defaultMinimumStock),
      defaultCriticalStock: toNum(s.defaultCriticalStock),
      expiryWarningDays: s.expiryWarningDays,
      invitationExpiryHours: s.invitationExpiryHours,
      requireReasonForManualAdjust: s.requireReasonForManualAdjust,
      allowWaiterViewStockQty: s.allowWaiterViewStockQty,
      enableExpiryAlerts: s.enableExpiryAlerts,
      currencyCode: s.currencyCode,
      updatedAt: s.updatedAt.toISOString(),
    };
  });
}

export async function updateInventorySettingsRecord(params: {
  actor: AuthenticatedRequestUser;
  input: Record<string, unknown>;
  ipAddress?: string;
}): Promise<InventorySettingsDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const updated = await tx.inventorySetting.upsert({
      where: { key: 'default' },
      update: {
        ...(params.input.defaultMinimumStock !== undefined
          ? { defaultMinimumStock: Number(params.input.defaultMinimumStock) }
          : {}),
        ...(params.input.defaultCriticalStock !== undefined
          ? { defaultCriticalStock: Number(params.input.defaultCriticalStock) }
          : {}),
        ...(params.input.expiryWarningDays !== undefined
          ? { expiryWarningDays: Number(params.input.expiryWarningDays) }
          : {}),
        ...(params.input.invitationExpiryHours !== undefined
          ? { invitationExpiryHours: Number(params.input.invitationExpiryHours) }
          : {}),
        ...(params.input.requireReasonForManualAdjust !== undefined
          ? { requireReasonForManualAdjust: Boolean(params.input.requireReasonForManualAdjust) }
          : {}),
        ...(params.input.allowWaiterViewStockQty !== undefined
          ? { allowWaiterViewStockQty: Boolean(params.input.allowWaiterViewStockQty) }
          : {}),
        ...(params.input.enableExpiryAlerts !== undefined
          ? { enableExpiryAlerts: Boolean(params.input.enableExpiryAlerts) }
          : {}),
      },
      create: {
        key: 'default',
        defaultMinimumStock: Number(params.input.defaultMinimumStock ?? 5),
        defaultCriticalStock: Number(params.input.defaultCriticalStock ?? 2),
        expiryWarningDays: Number(params.input.expiryWarningDays ?? 14),
        invitationExpiryHours: Number(params.input.invitationExpiryHours ?? 48),
        requireReasonForManualAdjust: Boolean(params.input.requireReasonForManualAdjust ?? true),
        allowWaiterViewStockQty: Boolean(params.input.allowWaiterViewStockQty ?? true),
        enableExpiryAlerts: Boolean(params.input.enableExpiryAlerts ?? true),
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_SETTINGS_UPDATED',
      entityType: 'InventorySetting',
      entityId: updated.id,
      metadata: params.input,
      ipAddress: params.ipAddress,
    });

    return {
      defaultMinimumStock: toNum(updated.defaultMinimumStock),
      defaultCriticalStock: toNum(updated.defaultCriticalStock),
      expiryWarningDays: updated.expiryWarningDays,
      invitationExpiryHours: updated.invitationExpiryHours,
      requireReasonForManualAdjust: updated.requireReasonForManualAdjust,
      allowWaiterViewStockQty: updated.allowWaiterViewStockQty,
      enableExpiryAlerts: updated.enableExpiryAlerts,
      currencyCode: updated.currencyCode,
      updatedAt: updated.updatedAt.toISOString(),
    };
  });
}
