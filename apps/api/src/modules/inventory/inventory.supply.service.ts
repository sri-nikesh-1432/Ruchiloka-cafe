import crypto from 'node:crypto';
import {
  Prisma,
  PurchaseStatus,
  StockMovementType,
} from '@prisma/client';
import {
  computeStockHealth,
  computeSuggestedPurchaseQty,
  computeValuationInr,
  fromMilliUnits,
  fromPaise,
  hasPermission,
  resolveCriticalThreshold,
  sumMoneyInr,
  toMilliUnits,
  toPaise,
  type CategoryGroupKind,
  type PurchaseDto,
  type PurchaseListSuggestionDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import {
  assertRecordBranchAccess,
  resolveAuthorizedBranchScope,
  resolveWriteBranchId,
} from '../../lib/branchScope';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import { PRODUCT_INCLUDE, syncAlertsForProduct, toNum } from './inventory.helpers';

function canViewCosts(actor: AuthenticatedRequestUser): boolean {
  return Boolean(actor.staff?.isSuperAdmin || hasPermission(actor.staff?.permissions, 'inventory.cost.view'));
}

export async function listInventorySuppliers(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<SupplierDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const suppliers = await tx.inventorySupplier.findMany({
        where: branchScope.branchId ? { branchId: branchScope.branchId } : undefined,
        include: {
          branch: { select: { name: true } },
          _count: { select: { products: true, purchases: true } },
        },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      });

      return suppliers.map((s: any) => ({
        id: s.id,
        branchId: s.branchId ?? null,
        branchName: s.branch?.name ?? null,
        name: s.name,
        company: s.company,
        contactPerson: s.contactPerson,
        phone: s.phone,
        email: s.email,
        address: s.address,
        gstin: s.gstin,
        notes: s.notes,
        isActive: s.isActive,
        productCount: s._count.products,
        purchaseCount: s._count.purchases,
        createdAt: s.createdAt.toISOString(),
      }));
    },
    branchScope.branchId
  );
}

export async function createInventorySupplier(params: {
  actor: AuthenticatedRequestUser;
  input: {
    branchId?: string | null;
    name: string;
    company: string;
    contactPerson?: string;
    phone: string;
    email?: string;
    address?: string;
    gstin?: string;
    notes?: string;
    isActive?: boolean;
  };
  ipAddress?: string;
}): Promise<SupplierDto> {
  const writeBranchId = resolveWriteBranchId(params.actor, params.input.branchId);
  return runWithRbacContext(
    params.actor,
    async (tx) => {
      const created = await tx.inventorySupplier.create({
        data: {
          branchId: writeBranchId,
          name: params.input.name,
        company: params.input.company,
        contactPerson: params.input.contactPerson || null,
        phone: params.input.phone,
        email: params.input.email || null,
        address: params.input.address || null,
        gstin: params.input.gstin || null,
        notes: params.input.notes || null,
        isActive: params.input.isActive ?? true,
      },
      include: { _count: { select: { products: true, purchases: true } } },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: writeBranchId,
      action: 'INVENTORY_SUPPLIER_CREATED',
      entityType: 'InventorySupplier',
      entityId: created.id,
      metadata: { name: created.name, company: created.company, branchId: writeBranchId },
      ipAddress: params.ipAddress,
    });

    return {
      id: created.id,
      branchId: (created as { branchId?: string | null }).branchId ?? writeBranchId,
      name: created.name,
      company: created.company,
      contactPerson: created.contactPerson,
      phone: created.phone,
      email: created.email,
      address: created.address,
      gstin: created.gstin,
      notes: created.notes,
      isActive: created.isActive,
      productCount: created._count.products,
      purchaseCount: created._count.purchases,
      createdAt: created.createdAt.toISOString(),
    };
  },
  writeBranchId
  );
}

export async function updateInventorySupplier(params: {
  actor: AuthenticatedRequestUser;
  supplierId: string;
  input: Record<string, unknown>;
  ipAddress?: string;
}): Promise<SupplierDto> {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventorySupplier.findUnique({ where: { id: params.supplierId } });
    if (!existing) {
      throw new HttpError(404, 'Supplier not found.', 'SUPPLIER_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Supplier');

    const updated = await tx.inventorySupplier.update({
      where: { id: params.supplierId },
      data: {
        ...(params.input.name !== undefined ? { name: String(params.input.name) } : {}),
        ...(params.input.company !== undefined ? { company: String(params.input.company) } : {}),
        ...(params.input.contactPerson !== undefined
          ? { contactPerson: (params.input.contactPerson as string) || null }
          : {}),
        ...(params.input.phone !== undefined ? { phone: String(params.input.phone) } : {}),
        ...(params.input.email !== undefined ? { email: (params.input.email as string) || null } : {}),
        ...(params.input.address !== undefined ? { address: (params.input.address as string) || null } : {}),
        ...(params.input.gstin !== undefined ? { gstin: (params.input.gstin as string) || null } : {}),
        ...(params.input.notes !== undefined ? { notes: (params.input.notes as string) || null } : {}),
        ...(params.input.isActive !== undefined ? { isActive: Boolean(params.input.isActive) } : {}),
      },
      include: { _count: { select: { products: true, purchases: true } } },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_SUPPLIER_UPDATED',
      entityType: 'InventorySupplier',
      entityId: updated.id,
      ipAddress: params.ipAddress,
    });

    return {
      id: updated.id,
      name: updated.name,
      company: updated.company,
      contactPerson: updated.contactPerson,
      phone: updated.phone,
      email: updated.email,
      address: updated.address,
      gstin: updated.gstin,
      notes: updated.notes,
      isActive: updated.isActive,
      productCount: updated._count.products,
      purchaseCount: updated._count.purchases,
      createdAt: updated.createdAt.toISOString(),
    };
  });
}

const PURCHASE_INCLUDE = {
  branch: { select: { name: true } },
  supplier: true,
  createdBy: { select: { email: true } },
  confirmedBy: { select: { email: true } },
  orderedBy: { select: { email: true } },
  receivedBy: { select: { email: true } },
  cancelledBy: { select: { email: true } },
  splitFromPurchase: { select: { id: true, purchaseNumber: true } },
  splitChildOrders: { select: { id: true, purchaseNumber: true, status: true } },
  items: {
    include: {
      product: { include: { unit: true, category: true, subcategoryRef: true } },
    },
  },
  receipts: {
    include: {
      receivedBy: { select: { email: true } },
      items: {
        include: {
          product: { include: { unit: true } },
        },
      },
    },
    orderBy: { receivedAt: 'desc' as const },
  },
};

function mapPurchaseDto(row: any, includeCosts: boolean): PurchaseDto {
  return {
    id: row.id,
    branchId: row.branchId ?? null,
    branchName: row.branch?.name ?? null,
    purchaseNumber: row.purchaseNumber,
    purchaseTitle: row.purchaseTitle ?? null,
    supplierId: row.supplierId ?? null,
    supplierName: row.supplier?.name ?? null,
    supplierCompany: row.supplier?.company ?? null,
    invoiceNumber: row.invoiceNumber ?? null,
    purchaseDate: row.purchaseDate.toISOString().slice(0, 10),
    status: row.status,
    totalAmount: includeCosts ? fromPaise(toPaise(toNum(row.totalAmount))) : null,
    notes: row.notes ?? null,
    createdByEmail: row.createdBy?.email ?? '',
    confirmedByEmail: row.confirmedBy?.email ?? null,
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    orderedByEmail: row.orderedBy?.email ?? null,
    orderedAt: row.orderedAt?.toISOString() ?? null,
    receivedByEmail: row.receivedBy?.email ?? null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    cancelledByEmail: row.cancelledBy?.email ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    splitFromPurchaseId: row.splitFromPurchaseId ?? null,
    splitFromPurchaseNumber: row.splitFromPurchase?.purchaseNumber ?? null,
    splitChildPurchases: (row.splitChildOrders ?? []).map((sc: any) => ({
      id: sc.id,
      purchaseNumber: sc.purchaseNumber,
      status: sc.status,
    })),
    createdAt: row.createdAt.toISOString(),
    items: (row.items ?? []).map((item: any) => {
      const ordered = fromMilliUnits(toMilliUnits(toNum(item.quantity)));
      const received = fromMilliUnits(toMilliUnits(toNum(item.receivedQuantity ?? 0)));
      const rejected = fromMilliUnits(toMilliUnits(toNum(item.rejectedQuantity ?? 0)));
      const shortClosed = fromMilliUnits(toMilliUnits(toNum(item.shortClosedQuantity ?? 0)));
      const remaining = Math.max(
        0,
        fromMilliUnits(toMilliUnits(ordered) - toMilliUnits(received) - toMilliUnits(shortClosed))
      );
      return {
        id: item.id,
        productId: item.productId,
        productNumber: item.product.productNumber ?? 0,
        productName: item.product.name,
        companyName: item.product.companyName ?? '',
        productSku: item.product.sku,
        categoryGroupKind: ((item.product.category?.groupKind as CategoryGroupKind) ?? 'CUSTOM'),
        categoryName: item.product.category?.name ?? 'General',
        subcategoryName: item.product.subcategoryRef?.name ?? item.product.subcategory ?? null,
        unitAbbreviation: item.product.unit.abbreviation,
        quantity: ordered,
        receivedQuantity: received,
        rejectedQuantity: rejected,
        shortClosedQuantity: shortClosed,
        remainingQuantity: remaining,
        unitCost: includeCosts ? fromPaise(toPaise(toNum(item.unitCost))) : null,
        lineTotal: includeCosts ? fromPaise(toPaise(toNum(item.lineTotal))) : null,
        batchNumber: item.batchNumber ?? null,
        manufacturingDate: item.manufacturingDate?.toISOString().slice(0, 10) ?? null,
        expiryDate: item.expiryDate?.toISOString().slice(0, 10) ?? null,
        notes: item.notes ?? null,
      };
    }),
    receipts: (row.receipts ?? []).map((r: any) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      notes: r.notes ?? null,
      receivedByEmail: r.receivedBy?.email ?? '',
      receivedAt: r.receivedAt.toISOString(),
      items: (r.items ?? []).map((ri: any) => ({
        id: ri.id,
        purchaseItemId: ri.purchaseItemId,
        productId: ri.productId,
        productNumber: ri.product.productNumber ?? 0,
        productName: ri.product.name,
        companyName: ri.product.companyName ?? '',
        unitAbbreviation: ri.product.unit.abbreviation,
        quantityReceived: fromMilliUnits(toMilliUnits(toNum(ri.quantityReceived))),
        quantityRejected: fromMilliUnits(toMilliUnits(toNum(ri.quantityRejected))),
        rejectionReason: ri.rejectionReason ?? null,
        unitCost: includeCosts && ri.unitCost !== null ? fromPaise(toPaise(toNum(ri.unitCost))) : null,
      })),
    })),
  };
}

export async function getPurchaseListSuggestions(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<PurchaseListSuggestionDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  const branchFilter = branchScope.branchId ? { branchId: branchScope.branchId } : {};
  const includeCosts = canViewCosts(actor);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const [products, openPurchases] = await Promise.all([
        tx.inventoryProduct.findMany({
          where: { ...branchFilter, isActive: true },
          include: {
            ...PRODUCT_INCLUDE,
            category: { include: { parent: true } },
          },
          orderBy: [{ productNumber: 'asc' }, { name: 'asc' }],
        }),
        tx.inventoryPurchase.findMany({
          where: {
            ...branchFilter,
            status: {
              in: [PurchaseStatus.CONFIRMED, PurchaseStatus.ORDERED, PurchaseStatus.PARTIALLY_RECEIVED],
            },
          },
          include: { items: true },
        }),
      ]);

    const pendingByProductMilli = new Map<string, number>();
    for (const pur of openPurchases) {
      for (const item of pur.items) {
        const remMilli = Math.max(
          0,
          toMilliUnits(toNum(item.quantity)) -
            toMilliUnits(toNum((item as { receivedQuantity?: unknown }).receivedQuantity ?? 0)) -
            toMilliUnits(toNum((item as { shortClosedQuantity?: unknown }).shortClosedQuantity ?? 0))
        );
        if (remMilli > 0) {
          pendingByProductMilli.set(
            item.productId,
            (pendingByProductMilli.get(item.productId) ?? 0) + remMilli
          );
        }
      }
    }

    const suggestions: PurchaseListSuggestionDto[] = [];
    for (const p of products) {
      const currentQty = toNum(p.currentQuantity);
      const minStock = toNum(p.minimumStock);
      const critStock = resolveCriticalThreshold(minStock, toNum(p.criticalStock));
      const restockTarget = p.restockTarget !== null && p.restockTarget !== undefined ? toNum(p.restockTarget) : null;
      const pendingQty = fromMilliUnits(pendingByProductMilli.get(p.id) ?? 0);

      const health = computeStockHealth(currentQty, minStock, critStock);
      let suggested = computeSuggestedPurchaseQty({
        currentQty,
        minStock,
        restockTarget,
        pendingOrderedQty: pendingQty,
      });

      if (suggested <= 0 && health !== 'HEALTHY' && toNum(p.reorderQuantity) > 0 && pendingQty === 0) {
        suggested = fromMilliUnits(toMilliUnits(toNum(p.reorderQuantity)));
      }

      if (suggested <= 0 && health === 'HEALTHY') continue;
      if (suggested <= 0 && pendingQty > 0) continue;
      if (suggested <= 0) continue;

      const parentCat = (p.category as { parent?: { id: string; name: string; groupKind?: string } | null }).parent ?? p.category;
      const estCost = includeCosts ? fromPaise(toPaise(toNum(p.purchaseCost))) : null;

      suggestions.push({
        productId: p.id,
        productNumber: p.productNumber ?? 0,
        productName: p.name,
        companyName: p.companyName,
        categoryId: parentCat.id,
        categoryName: parentCat.name,
        categoryGroupKind: (((parentCat as { groupKind?: string | null }).groupKind as CategoryGroupKind) ?? 'CUSTOM'),
        subcategoryId: p.subcategoryId ?? null,
        subcategoryName: p.subcategoryRef?.name ?? p.subcategory ?? null,
        unitId: p.unitId,
        unitAbbreviation: p.unit.abbreviation,
        currentQuantity: currentQty,
        minimumStock: minStock,
        criticalStock: critStock,
        restockTarget,
        pendingOrderedQuantity: pendingQty,
        suggestedQuantity: suggested,
        estimatedUnitCost: estCost,
        estimatedLineTotal: includeCosts && estCost !== null ? computeValuationInr(estCost, suggested) : null,
        supplierId: p.primarySupplierId ?? null,
        supplierName: p.primarySupplier?.name ?? null,
        stockHealth: health,
        priority: health === 'OUT_OF_STOCK' ? 'OUT_OF_STOCK' : health === 'CRITICAL' ? 'CRITICAL' : 'LOW',
      });
    }

    const priorityRank = { OUT_OF_STOCK: 0, CRITICAL: 1, LOW: 2 };
    suggestions.sort((a, b) => {
      const diff = priorityRank[a.priority] - priorityRank[b.priority];
      return diff !== 0 ? diff : a.productNumber - b.productNumber;
    });

    return suggestions;
  },
  branchScope.branchId
  );
}

export async function exportPurchaseListFile(params: {
  actor: AuthenticatedRequestUser;
  format: 'xlsx' | 'csv';
  branchId?: string;
}): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const includeCosts = canViewCosts(params.actor);
  const suggestions = await getPurchaseListSuggestions(params.actor, params.branchId);
  const Excel = (await import('exceljs')).default ?? (await import('exceljs'));
  const workbook = new Excel.Workbook();
  const sheet = workbook.addWorksheet('Purchase List');

  const cols = [
    { header: 'Group', key: 'group', width: 18 },
    { header: 'Product #', key: 'productNumber', width: 12 },
    { header: 'Company Name', key: 'companyName', width: 22 },
    { header: 'Product Name', key: 'productName', width: 28 },
    { header: 'Category / Subcategory', key: 'subcategory', width: 22 },
    { header: 'Status', key: 'priority', width: 16 },
    { header: 'Current Stock', key: 'currentStock', width: 15 },
    { header: 'Target / Min Stock', key: 'targetStock', width: 18 },
    { header: 'Already Ordered', key: 'pending', width: 16 },
    { header: 'Order Quantity', key: 'suggestedQuantity', width: 16 },
    { header: 'Unit', key: 'unit', width: 10 },
    ...(includeCosts
      ? [
          { header: 'Est. Unit Cost (INR)', key: 'estimatedUnitCost', width: 18 },
          { header: 'Est. Total (INR)', key: 'estimatedLineTotal', width: 18 },
        ]
      : []),
  ];
  sheet.columns = cols;

  for (const s of suggestions) {
    sheet.addRow({
      group:
        s.categoryGroupKind === 'NON_FOOD'
          ? 'Cleaning & Housekeeping'
          : s.categoryGroupKind === 'FOOD_BEVERAGES'
            ? 'Food & Beverages'
            : s.categoryName,
      productNumber: s.productNumber,
      companyName: s.companyName,
      productName: s.productName,
      subcategory: s.subcategoryName ? `${s.categoryName} / ${s.subcategoryName}` : s.categoryName,
      priority: s.priority.replace('_', ' '),
      currentStock: s.currentQuantity,
      targetStock: s.restockTarget ?? s.minimumStock,
      pending: s.pendingOrderedQuantity,
      suggestedQuantity: s.suggestedQuantity,
      unit: s.unitAbbreviation,
      ...(includeCosts
        ? {
            estimatedUnitCost: s.estimatedUnitCost ?? 0,
            estimatedLineTotal: s.estimatedLineTotal ?? 0,
          }
        : {}),
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  if (params.format === 'csv') {
    const buf = await workbook.csv.writeBuffer();
    return {
      buffer: Buffer.from(buf),
      filename: `ruchiloka-purchase-list-${stamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  sheet.getRow(1).font = { bold: true, color: { argb: 'FF24160E' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1E6D2' } };
  const buf = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(buf),
    filename: `ruchiloka-purchase-list-${stamp}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

async function applyPurchaseReceiptLinesInTx(
  tx: Prisma.TransactionClient,
  params: {
    purchase: any;
    actor: AuthenticatedRequestUser;
    idempotencyKey?: string;
    notes?: string;
    unreceivedAction?: 'BACKORDER' | 'SPLIT_TO_NEW_ORDER' | 'CLOSE_SHORT';
    splitTargetStatus?: 'DRAFT' | 'CONFIRMED';
    lines: Array<{
      purchaseItemId: string;
      quantityReceived: number;
      quantityRejected?: number;
      rejectionReason?: string;
      unitCost?: number;
      batchNumber?: string;
      manufacturingDate?: string;
      expiryDate?: string;
    }>;
  }
): Promise<{ splitPurchaseRow: any | null }> {
  const {
    purchase,
    actor,
    lines,
    idempotencyKey,
    notes,
    unreceivedAction = 'BACKORDER',
    splitTargetStatus = 'CONFIRMED',
  } = params;

  if (idempotencyKey) {
    const existingReceipt = await tx.inventoryPurchaseReceipt.findUnique({
      where: { idempotencyKey },
    });
    if (existingReceipt) {
      // Idempotent duplicate delivery prevention: do not double-add stock
      return { splitPurchaseRow: null };
    }
  }

  const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
  const expiryWarningDays = settings?.expiryWarningDays ?? 14;
  const itemById = new Map<string, any>(purchase.items.map((it: any) => [it.id, it]));

  const receiptItemCreates: Array<{
    purchaseItemId: string;
    productId: string;
    quantityReceived: number;
    quantityRejected: number;
    rejectionReason: string | null;
    unitCost: number | null;
  }> = [];

  for (const line of lines) {
    const purchaseItem = itemById.get(line.purchaseItemId);
    if (!purchaseItem) {
      throw new HttpError(404, 'Purchase line item was not found on this order.', 'PURCHASE_ITEM_NOT_FOUND');
    }

    const orderedMilli = toMilliUnits(toNum(purchaseItem.quantity));
    const prevReceivedMilli = toMilliUnits(toNum(purchaseItem.receivedQuantity ?? 0));
    const prevShortMilli = toMilliUnits(toNum(purchaseItem.shortClosedQuantity ?? 0));
    const remainingMilli = Math.max(0, orderedMilli - prevReceivedMilli - prevShortMilli);

    const recvQty = fromMilliUnits(toMilliUnits(line.quantityReceived ?? 0));
    const rejQty = fromMilliUnits(toMilliUnits(line.quantityRejected ?? 0));
    const recvMilli = toMilliUnits(recvQty);
    const rejMilli = toMilliUnits(rejQty);

    if (recvMilli === 0 && rejMilli === 0) {
      continue;
    }

    if (recvMilli > remainingMilli) {
      throw new HttpError(
        400,
        `Cannot receive ${recvQty} for "${purchaseItem.product.name}"; only ${fromMilliUnits(remainingMilli)} ${purchaseItem.product.unit.abbreviation} remaining to deliver.`,
        'EXCEEDS_REMAINING_QUANTITY'
      );
    }

    const product = await tx.inventoryProduct.findUniqueOrThrow({
      where: { id: purchaseItem.productId },
      include: { unit: true },
    });

    if (!product.unit.allowDecimal && (!Number.isInteger(recvQty) || !Number.isInteger(rejQty))) {
      throw new HttpError(
        400,
        `Unit "${product.unit.name}" only accepts whole numbers.`,
        'DECIMAL_NOT_ALLOWED_FOR_UNIT'
      );
    }

    const effectiveUnitCost =
      line.unitCost !== undefined
        ? fromPaise(toPaise(line.unitCost))
        : fromPaise(toPaise(toNum(purchaseItem.unitCost)));

    await tx.inventoryPurchaseItem.update({
      where: { id: purchaseItem.id },
      data: {
        receivedQuantity: { increment: recvQty },
        ...(rejQty > 0 ? { rejectedQuantity: { increment: rejQty } } : {}),
      },
    });

    // Only usable received quantity increments inventory stock; rejected/damaged items NEVER count as usable stock
    if (recvMilli > 0) {
      const prevQty = toNum(product.currentQuantity);
      const prevMilli = toMilliUnits(prevQty);
      const nextMilli = prevMilli + recvMilli;
      const finalQty = fromMilliUnits(nextMilli);

      const prevAvgPaise = BigInt(toPaise(toNum(product.averagePurchaseCost)));
      const recvCostPaise = BigInt(toPaise(effectiveUnitCost));
      const newAvgPaise =
        BigInt(nextMilli) > 0n
          ? Number((prevAvgPaise * BigInt(prevMilli) + recvCostPaise * BigInt(recvMilli)) / BigInt(nextMilli))
          : Number(recvCostPaise);

      const updatedProduct = await tx.inventoryProduct.update({
        where: { id: product.id },
        data: {
          currentQuantity: finalQty,
          lastPurchasePrice: fromPaise(Number(recvCostPaise)),
          averagePurchaseCost: fromPaise(newAvgPaise),
          purchaseCost: fromPaise(Number(recvCostPaise)),
          version: { increment: 1 },
          lastStockUpdatedAt: new Date(),
          lastEditedById: actor.id,
        },
      });

      await tx.inventoryBatch.create({
        data: {
          branchId: purchase.branchId ?? product.branchId ?? null,
          productId: product.id,
          supplierId: purchase.supplierId ?? null,
          purchaseId: purchase.id,
          batchNumber: line.batchNumber?.trim() || purchaseItem.batchNumber || null,
          invoiceNumber: purchase.invoiceNumber ?? null,
          purchaseDate: purchase.purchaseDate,
          manufacturingDate: line.manufacturingDate
            ? new Date(line.manufacturingDate)
            : purchaseItem.manufacturingDate ?? null,
          expiryDate: line.expiryDate ? new Date(line.expiryDate) : purchaseItem.expiryDate ?? null,
          quantityReceived: recvQty,
          quantityRemaining: recvQty,
          unitCost: fromPaise(Number(recvCostPaise)),
        },
      });

      await tx.inventoryStockMovement.create({
        data: {
          branchId: purchase.branchId ?? product.branchId ?? null,
          productId: product.id,
          productNameSnapshot: product.name,
          companyNameSnapshot: product.companyName,
          productNumberSnapshot: product.productNumber ?? 0,
          movementType: StockMovementType.PURCHASE_RECEIVED,
          previousQuantity: prevQty,
          quantityChange: recvQty,
          finalQuantity: finalQty,
          unitCostAtTime: fromPaise(Number(recvCostPaise)),
          reason: `Stock received (${purchase.purchaseNumber})`,
          notes:
            rejQty > 0
              ? `${rejQty} ${product.unit.abbreviation} damaged/rejected (${line.rejectionReason?.trim() || 'not usable'})`
              : notes?.trim() || (purchase.invoiceNumber ? `Invoice #${purchase.invoiceNumber}` : null),
          purchaseId: purchase.id,
          employeeId: actor.id,
          employeeEmail: actor.email,
        },
      });

      await syncAlertsForProduct(tx, updatedProduct, product.unit.abbreviation, expiryWarningDays);
    }

    receiptItemCreates.push({
      purchaseItemId: purchaseItem.id,
      productId: product.id,
      quantityReceived: recvQty,
      quantityRejected: rejQty,
      rejectionReason: line.rejectionReason?.trim() || null,
      unitCost: effectiveUnitCost,
    });
  }

  if (receiptItemCreates.length === 0 && unreceivedAction === 'BACKORDER') {
    throw new HttpError(
      400,
      'Please enter at least one received or damaged quantity greater than zero.',
      'EMPTY_RECEIPT'
    );
  }

  if (receiptItemCreates.length > 0) {
    const receiptNumber = `RCV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    await tx.inventoryPurchaseReceipt.create({
      data: {
        purchaseId: purchase.id,
        receiptNumber,
        idempotencyKey: idempotencyKey || null,
        notes: notes?.trim() || null,
        receivedById: actor.id,
        items: { create: receiptItemCreates },
      },
    });
  }

  // Compute updated completion & handle SPLIT_TO_NEW_ORDER or CLOSE_SHORT for remaining undelivered quantities
  const refreshedItems = await tx.inventoryPurchaseItem.findMany({
    where: { purchaseId: purchase.id },
  });

  const unreceivedSlices: Array<{
    purchaseItemId: string;
    productId: string;
    remainingQty: number;
    unitCost: number;
    notes: string | null;
  }> = [];

  for (const it of refreshedItems as any[]) {
    const remMilli = Math.max(
      0,
      toMilliUnits(toNum(it.quantity)) -
        toMilliUnits(toNum(it.receivedQuantity ?? 0)) -
        toMilliUnits(toNum(it.shortClosedQuantity ?? 0))
    );
    if (remMilli > 0) {
      unreceivedSlices.push({
        purchaseItemId: it.id,
        productId: it.productId,
        remainingQty: fromMilliUnits(remMilli),
        unitCost: fromPaise(toPaise(toNum(it.unitCost))),
        notes: it.notes ?? null,
      });
    }
  }

  let splitPurchaseRow: any | null = null;
  if (unreceivedAction !== 'BACKORDER' && unreceivedSlices.length > 0) {
    for (const sl of unreceivedSlices) {
      await tx.inventoryPurchaseItem.update({
        where: { id: sl.purchaseItemId },
        data: {
          shortClosedQuantity: { increment: sl.remainingQty },
        },
      });
    }

    if (unreceivedAction === 'SPLIT_TO_NEW_ORDER') {
      const todayStr = new Date().toISOString().slice(0, 10);
      const splitNum = `PUR-${todayStr.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const splitLineTotals = unreceivedSlices.map((sl) =>
        computeValuationInr(sl.unitCost, sl.remainingQty)
      );
      const targetSplitStatus =
        splitTargetStatus === 'DRAFT' ? PurchaseStatus.DRAFT : PurchaseStatus.CONFIRMED;
      const now = new Date();

      splitPurchaseRow = await tx.inventoryPurchase.create({
        data: {
          branchId: purchase.branchId ?? null,
          purchaseNumber: splitNum,
          purchaseTitle: `Missing items from ${purchase.purchaseNumber}`,
          supplierId: null,
          purchaseDate: new Date(`${todayStr}T00:00:00.000Z`),
          status: targetSplitStatus,
          totalAmount: sumMoneyInr(splitLineTotals),
          notes: `Split automatically for ${unreceivedSlices.length} undelivered item(s) from ${purchase.purchaseNumber}.`,
          splitFromPurchaseId: purchase.id,
          createdById: actor.id,
          ...(targetSplitStatus === PurchaseStatus.CONFIRMED
            ? { confirmedById: actor.id, confirmedAt: now }
            : {}),
          items: {
            create: unreceivedSlices.map((sl, i) => ({
              productId: sl.productId,
              quantity: sl.remainingQty,
              unitCost: sl.unitCost,
              lineTotal: splitLineTotals[i],
              notes: sl.notes,
            })),
          },
        },
        include: PURCHASE_INCLUDE,
      });
    }
  }

  const anyReceived = refreshedItems.some(
    (it: any) => toMilliUnits(toNum(it.receivedQuantity ?? 0)) > 0
  );
  const allClosedOrFulfilled =
    unreceivedAction !== 'BACKORDER' ||
    refreshedItems.every(
      (it: any) =>
        toMilliUnits(toNum(it.receivedQuantity ?? 0)) +
          toMilliUnits(toNum(it.shortClosedQuantity ?? 0)) >=
        toMilliUnits(toNum(it.quantity))
    );

  const nextPurchaseStatus = allClosedOrFulfilled
    ? anyReceived
      ? PurchaseStatus.RECEIVED
      : PurchaseStatus.CANCELLED
    : anyReceived
      ? PurchaseStatus.PARTIALLY_RECEIVED
      : purchase.status;

  await tx.inventoryPurchase.update({
    where: { id: purchase.id },
    data: {
      status: nextPurchaseStatus,
      ...(anyReceived ? { receivedById: actor.id, receivedAt: new Date() } : {}),
      ...(nextPurchaseStatus === PurchaseStatus.CANCELLED
        ? { cancelledById: actor.id, cancelledAt: new Date() }
        : {}),
    },
  });

  return { splitPurchaseRow };
}

export async function listInventoryPurchases(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<PurchaseDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  const includeCosts = canViewCosts(actor);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const rows = await tx.inventoryPurchase.findMany({
        where: branchScope.branchId ? { branchId: branchScope.branchId } : undefined,
        include: PURCHASE_INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: 80,
      });
      return rows.map((r) => mapPurchaseDto(r, includeCosts));
    },
    branchScope.branchId
  );
}

export async function createInventoryPurchase(params: {
  actor: AuthenticatedRequestUser;
  input: {
    branchId?: string | null;
    supplierId?: string | null;
    purchaseTitle?: string;
    invoiceNumber?: string;
    purchaseDate: string;
    status: 'DRAFT' | 'CONFIRMED' | 'ORDERED' | 'RECEIVED';
    notes?: string;
    items: Array<{
      productId: string;
      quantity: number;
      unitCost?: number;
      batchNumber?: string;
      manufacturingDate?: string;
      expiryDate?: string;
      notes?: string;
    }>;
  };
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const { actor, input } = params;
  const writeBranchId = resolveWriteBranchId(actor, input.branchId);
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(
    actor,
    async (tx) => {
      let supplierId: string | null = null;
      if (input.supplierId) {
        const supplier = await tx.inventorySupplier.findUnique({ where: { id: input.supplierId } });
        if (!supplier) {
          throw new HttpError(404, 'Selected supplier not found.', 'SUPPLIER_NOT_FOUND');
        }
        assertRecordBranchAccess(actor, supplier.branchId, 'Selected supplier');
        if (supplier.branchId && supplier.branchId !== writeBranchId) {
          throw new HttpError(
            403,
            'Selected supplier belongs to a different branch.',
            'BRANCH_ACCESS_DENIED'
          );
        }
        supplierId = supplier.id;
      }

      const prods = await tx.inventoryProduct.findMany({
        where: { id: { in: input.items.map((it) => it.productId) } },
        select: { id: true, branchId: true, purchaseCost: true },
      });
      const productCostMap = new Map<string, number>();
      const productBranchMap = new Map<string, string | null>();
      for (const p of prods) {
        productCostMap.set(p.id, toNum(p.purchaseCost));
        productBranchMap.set(p.id, (p as { branchId?: string | null }).branchId ?? null);
      }
      for (const it of input.items) {
        if (!productBranchMap.has(it.productId)) {
          throw new HttpError(404, 'One or more ordered products were not found.', 'PRODUCT_NOT_FOUND');
        }
        const prodBranchId = productBranchMap.get(it.productId);
        assertRecordBranchAccess(actor, prodBranchId, 'Ordered product');
        if (prodBranchId && prodBranchId !== writeBranchId) {
          throw new HttpError(
            403,
            'All products in a purchase order must belong to the target branch.',
            'BRANCH_ACCESS_DENIED'
          );
        }
      }

    const lineTotals: number[] = [];
    const preparedItems = input.items.map((item) => {
      const qty = fromMilliUnits(toMilliUnits(item.quantity));
      const unitCost = fromPaise(toPaise(item.unitCost ?? productCostMap.get(item.productId) ?? 0));
      const lineTotal = computeValuationInr(unitCost, qty);
      lineTotals.push(lineTotal);
      return {
        productId: item.productId,
        quantity: qty,
        unitCost,
        lineTotal,
        batchNumber: item.batchNumber?.trim() || null,
        manufacturingDate: item.manufacturingDate ? new Date(item.manufacturingDate) : null,
        expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
        notes: item.notes?.trim() || null,
      };
    });

    const totalAmount = sumMoneyInr(lineTotals);
    const purchaseNumber = `PUR-${input.purchaseDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = new Date();

    const targetStatus: PurchaseStatus =
      input.status === 'RECEIVED'
        ? PurchaseStatus.RECEIVED
        : input.status === 'ORDERED'
          ? PurchaseStatus.ORDERED
          : input.status === 'CONFIRMED'
            ? PurchaseStatus.CONFIRMED
            : PurchaseStatus.DRAFT;

    const created = await tx.inventoryPurchase.create({
      data: {
        branchId: writeBranchId,
        purchaseNumber,
        purchaseTitle: input.purchaseTitle?.trim() || null,
        supplierId,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        purchaseDate: new Date(`${input.purchaseDate}T00:00:00.000Z`),
        status: targetStatus,
        totalAmount,
        notes: input.notes?.trim() || null,
        createdById: actor.id,
        confirmedById:
          targetStatus === PurchaseStatus.CONFIRMED || targetStatus === PurchaseStatus.ORDERED || targetStatus === PurchaseStatus.RECEIVED
            ? actor.id
            : null,
        confirmedAt:
          targetStatus === PurchaseStatus.CONFIRMED || targetStatus === PurchaseStatus.ORDERED || targetStatus === PurchaseStatus.RECEIVED
            ? now
            : null,
        orderedById: targetStatus === PurchaseStatus.ORDERED ? actor.id : null,
        orderedAt: targetStatus === PurchaseStatus.ORDERED ? now : null,
        receivedById: null,
        receivedAt: null,
        items: { create: preparedItems },
      },
      include: PURCHASE_INCLUDE,
    });

    let finalPurchase = created;
    if (input.status === 'RECEIVED') {
      await applyPurchaseReceiptLinesInTx(tx, {
        purchase: created,
        actor,
        lines: created.items.map((it: any) => ({
          purchaseItemId: it.id,
          quantityReceived: toNum(it.quantity),
          quantityRejected: 0,
        })),
      });
      finalPurchase = await tx.inventoryPurchase.findUniqueOrThrow({
        where: { id: created.id },
        include: PURCHASE_INCLUDE,
      });
    }

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action:
        input.status === 'RECEIVED'
          ? 'INVENTORY_PURCHASE_RECEIVED'
          : `INVENTORY_PURCHASE_${targetStatus}_CREATED`,
      entityType: 'InventoryPurchase',
      entityId: finalPurchase.id,
      metadata: {
        purchaseNumber: finalPurchase.purchaseNumber,
        status: finalPurchase.status,
        itemCount: finalPurchase.items.length,
      },
      ipAddress: params.ipAddress,
    });

    return mapPurchaseDto(finalPurchase, includeCosts);
  },
  writeBranchId
  );
}

export async function updatePurchaseStatus(params: {
  actor: AuthenticatedRequestUser;
  purchaseId: string;
  status: 'CONFIRMED' | 'ORDERED' | 'CANCELLED';
  notes?: string;
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const { actor, purchaseId, status } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const existing = await tx.inventoryPurchase.findUnique({
      where: { id: purchaseId },
    });
    if (!existing) {
      throw new HttpError(404, 'Purchase order not found.', 'PURCHASE_NOT_FOUND');
    }
    assertRecordBranchAccess(actor, existing.branchId, 'Purchase order');

    if (existing.status === PurchaseStatus.RECEIVED || existing.status === PurchaseStatus.CANCELLED) {
      throw new HttpError(
        409,
        `Purchase is already ${existing.status.toLowerCase()} and cannot be changed.`,
        'INVALID_PURCHASE_STATUS_TRANSITION'
      );
    }

    if (status === 'CONFIRMED' && existing.status !== PurchaseStatus.DRAFT) {
      throw new HttpError(409, 'Only draft purchase lists can be confirmed.', 'INVALID_PURCHASE_STATUS_TRANSITION');
    }

    if (status === 'ORDERED' && existing.status === PurchaseStatus.PARTIALLY_RECEIVED) {
      throw new HttpError(409, 'This purchase has already started receiving stock.', 'INVALID_PURCHASE_STATUS_TRANSITION');
    }

    const now = new Date();
    const updated = await tx.inventoryPurchase.update({
      where: { id: purchaseId },
      data: {
        status: PurchaseStatus[status],
        ...(status === 'CONFIRMED' ? { confirmedById: actor.id, confirmedAt: now } : {}),
        ...(status === 'ORDERED' ? { orderedById: actor.id, orderedAt: now } : {}),
        ...(status === 'CANCELLED' ? { cancelledById: actor.id, cancelledAt: now } : {}),
        ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
      },
      include: PURCHASE_INCLUDE,
    });

    // Notice: Changing status to CONFIRMED / ORDERED / CANCELLED intentionally NEVER changes usable stock
    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: `INVENTORY_PURCHASE_${status}`,
      entityType: 'InventoryPurchase',
      entityId: updated.id,
      metadata: { purchaseNumber: updated.purchaseNumber, status: updated.status },
      ipAddress: params.ipAddress,
    });

    return mapPurchaseDto(updated, includeCosts);
  });
}

export async function receivePurchaseStock(params: {
  actor: AuthenticatedRequestUser;
  purchaseId: string;
  input: {
    idempotencyKey?: string;
    notes?: string;
    unreceivedAction?: 'BACKORDER' | 'SPLIT_TO_NEW_ORDER' | 'CLOSE_SHORT';
    splitTargetStatus?: 'DRAFT' | 'CONFIRMED';
    items: Array<{
      purchaseItemId: string;
      quantityReceived: number;
      quantityRejected?: number;
      rejectionReason?: string;
      unitCost?: number;
      batchNumber?: string;
      manufacturingDate?: string;
      expiryDate?: string;
    }>;
  };
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const { actor, purchaseId, input } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const existing = await tx.inventoryPurchase.findUnique({
      where: { id: purchaseId },
      include: PURCHASE_INCLUDE,
    });
    if (!existing) {
      throw new HttpError(404, 'Purchase order not found.', 'PURCHASE_NOT_FOUND');
    }
    assertRecordBranchAccess(actor, existing.branchId, 'Purchase order');
    if (existing.status === PurchaseStatus.CANCELLED) {
      throw new HttpError(409, 'Cancelled purchase orders cannot receive stock.', 'PURCHASE_CANCELLED');
    }
    if (existing.status === PurchaseStatus.RECEIVED) {
      // If matching idempotency key already landed, return cleanly without double counting
      if (input.idempotencyKey) {
        const dup = await tx.inventoryPurchaseReceipt.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (dup) {
          return mapPurchaseDto(existing, includeCosts);
        }
      }
      throw new HttpError(409, 'All items in this purchase have already been received.', 'PURCHASE_ALREADY_PROCESSED');
    }

    const { splitPurchaseRow } = await applyPurchaseReceiptLinesInTx(tx, {
      purchase: existing,
      actor,
      idempotencyKey: input.idempotencyKey,
      notes: input.notes,
      unreceivedAction: input.unreceivedAction,
      splitTargetStatus: input.splitTargetStatus,
      lines: input.items,
    });

    const refreshed = await tx.inventoryPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: PURCHASE_INCLUDE,
    });

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action:
        refreshed.status === PurchaseStatus.RECEIVED
          ? 'INVENTORY_PURCHASE_RECEIVED'
          : 'INVENTORY_PURCHASE_PARTIAL_RECEIVED',
      entityType: 'InventoryPurchase',
      entityId: refreshed.id,
      metadata: {
        purchaseNumber: refreshed.purchaseNumber,
        status: refreshed.status,
        unreceivedAction: input.unreceivedAction ?? 'BACKORDER',
        splitPurchaseNumber: splitPurchaseRow?.purchaseNumber ?? null,
        linesCount: input.items.length,
      },
      ipAddress: params.ipAddress,
    });

    const dto = mapPurchaseDto(refreshed, includeCosts);
    if (splitPurchaseRow) {
      dto.splitPurchase = mapPurchaseDto(splitPurchaseRow, includeCosts);
    }
    return dto;
  });
}

export async function confirmPurchaseReceipt(params: {
  actor: AuthenticatedRequestUser;
  purchaseId: string;
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const includeCosts = canViewCosts(params.actor);
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryPurchase.findUnique({
      where: { id: params.purchaseId },
      include: PURCHASE_INCLUDE,
    });
    if (!existing) {
      throw new HttpError(404, 'Purchase order not found.', 'PURCHASE_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'Purchase order');
    if (existing.status === PurchaseStatus.RECEIVED || existing.status === PurchaseStatus.CANCELLED) {
      throw new HttpError(
        409,
        `Purchase is already marked ${existing.status.toLowerCase()}.`,
        'PURCHASE_ALREADY_PROCESSED'
      );
    }

    const lines = existing.items
      .map((it: any) => ({
        purchaseItemId: it.id,
        quantityReceived: Math.max(
          0,
          fromMilliUnits(
            toMilliUnits(toNum(it.quantity)) -
              toMilliUnits(toNum(it.receivedQuantity ?? 0)) -
              toMilliUnits(toNum(it.shortClosedQuantity ?? 0))
          )
        ),
        quantityRejected: 0,
      }))
      .filter((l) => l.quantityReceived > 0);

    if (lines.length === 0) {
      throw new HttpError(409, 'All items in this purchase are already received.', 'PURCHASE_ALREADY_PROCESSED');
    }

    await applyPurchaseReceiptLinesInTx(tx, {
      purchase: existing,
      actor: params.actor,
      lines,
    });

    const refreshed = await tx.inventoryPurchase.findUniqueOrThrow({
      where: { id: params.purchaseId },
      include: PURCHASE_INCLUDE,
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_PURCHASE_RECEIVED',
      entityType: 'InventoryPurchase',
      entityId: refreshed.id,
      metadata: { purchaseNumber: refreshed.purchaseNumber },
      ipAddress: params.ipAddress,
    });

    return mapPurchaseDto(refreshed, includeCosts);
  });
}

export type InventoryReportType =
  | 'current_inventory'
  | 'stock_valuation'
  | 'low_stock'
  | 'out_of_stock'
  | 'movement_history'
  | 'daily_changes'
  | 'monthly_changes'
  | 'purchase_history'
  | 'expiry_report'
  | 'adjustments'
  | 'upload_history';

export interface InventoryReportPayload {
  reportType: InventoryReportType;
  title: string;
  generatedAt: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  summary: Record<string, string | number>;
}

export async function generateInventoryReportData(params: {
  actor: AuthenticatedRequestUser;
  reportType: InventoryReportType;
  branchId?: string;
  fromDate?: string;
  toDate?: string;
}): Promise<InventoryReportPayload> {
  const branchScope = resolveAuthorizedBranchScope(params.actor, params.branchId);
  const branchFilter = branchScope.branchId ? { branchId: branchScope.branchId } : {};
  const includeCosts = canViewCosts(params.actor);
  if (params.reportType === 'stock_valuation' && !includeCosts) {
    throw new HttpError(
      403,
      'Financial stock valuation reports require inventory.cost.view permission.',
      'MISSING_PERMISSION'
    );
  }

  return runWithRbacContext<InventoryReportPayload>(
    params.actor,
    async (tx): Promise<InventoryReportPayload> => {
    const generatedAt = new Date().toISOString();
    const dateFilter =
      params.fromDate || params.toDate
        ? {
            ...(params.fromDate ? { gte: new Date(`${params.fromDate}T00:00:00.000Z`) } : {}),
            ...(params.toDate ? { lte: new Date(`${params.toDate}T23:59:59.999Z`) } : {}),
          }
        : undefined;

    if (
      params.reportType === 'current_inventory' ||
      params.reportType === 'stock_valuation' ||
      params.reportType === 'low_stock' ||
      params.reportType === 'out_of_stock'
    ) {
      const products = await tx.inventoryProduct.findMany({
        where: { ...branchFilter, isActive: true },
        include: { category: true, unit: true, primarySupplier: true },
        orderBy: [{ category: { displayOrder: 'asc' } }, { name: 'asc' }],
      });

      const enriched = products
        .map((p) => {
          const qty = fromMilliUnits(toMilliUnits(toNum(p.currentQuantity)));
          const min = fromMilliUnits(toMilliUnits(toNum(p.minimumStock)));
          const crit = fromMilliUnits(toMilliUnits(toNum(p.criticalStock)));
          const avgCost = fromPaise(toPaise(toNum(p.averagePurchaseCost)));
          const val = computeValuationInr(avgCost, qty);
          const health = computeStockHealth(qty, min, crit);
          return { p, qty, min, crit, avgCost, val, health };
        })
        .filter((r) => {
          if (params.reportType === 'low_stock') {
            return r.health === 'LOW' || r.health === 'CRITICAL';
          }
          if (params.reportType === 'out_of_stock') {
            return r.health === 'OUT_OF_STOCK';
          }
          return true;
        });

      const columns = [
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Product' },
        { key: 'company', label: 'Company' },
        { key: 'brand', label: 'Brand' },
        { key: 'category', label: 'Category' },
        { key: 'quantity', label: 'Current Qty' },
        { key: 'unit', label: 'Unit' },
        { key: 'minimumStock', label: 'Min Stock' },
        { key: 'health', label: 'Status' },
        ...(includeCosts
          ? [
              { key: 'purchaseCost', label: 'Avg Cost (INR)' },
              { key: 'valuation', label: 'Stock Value (INR)' },
            ]
          : []),
        { key: 'supplier', label: 'Primary Supplier' },
      ];

      const rows = enriched.map(({ p, qty, min, avgCost, val, health }) => ({
        sku: p.sku,
        name: p.name,
        company: p.companyName,
        brand: p.brandName,
        category: p.category.name,
        quantity: qty,
        unit: p.unit.abbreviation,
        minimumStock: min,
        health,
        ...(includeCosts ? { purchaseCost: avgCost, valuation: val } : {}),
        supplier: p.primarySupplier?.name ?? '—',
      }));

      const totalVal = includeCosts ? sumMoneyInr(enriched.map((e) => e.val)) : null;

      const summary: Record<string, string | number> = {
        'Total Items Listed': rows.length,
      };
      if (totalVal !== null) {
        summary['Total Inventory Value (INR)'] = totalVal;
      }

      return {
        reportType: params.reportType,
        title:
          params.reportType === 'stock_valuation'
            ? 'Inventory Valuation Report'
            : params.reportType === 'low_stock'
              ? 'Low & Critical Stock Replenishment Report'
              : params.reportType === 'out_of_stock'
                ? 'Out-of-Stock Products Report'
                : 'Current Inventory Status Report',
        generatedAt,
        columns,
        rows,
        summary,
      };
    }

    if (
      params.reportType === 'movement_history' ||
      params.reportType === 'adjustments' ||
      params.reportType === 'daily_changes' ||
      params.reportType === 'monthly_changes'
    ) {
      const isAdjustOnly = params.reportType === 'adjustments';
      const movements = await tx.inventoryStockMovement.findMany({
        where: {
          ...branchFilter,
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(isAdjustOnly
            ? {
                movementType: {
                  in: [
                    StockMovementType.MANUAL_INCREASE,
                    StockMovementType.MANUAL_DECREASE,
                    StockMovementType.EXACT_CORRECTION,
                    StockMovementType.DAMAGE,
                    StockMovementType.EXPIRY,
                    StockMovementType.WASTAGE,
                  ],
                },
              }
            : {}),
        },
        include: { product: { include: { unit: true } } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });

      if (params.reportType === 'daily_changes' || params.reportType === 'monthly_changes') {
        const grouped = new Map<string, { count: number; added: number; deducted: number }>();
        for (const m of movements) {
          const period =
            params.reportType === 'daily_changes'
              ? m.createdAt.toISOString().slice(0, 10)
              : m.createdAt.toISOString().slice(0, 7);
          const entry = grouped.get(period) ?? { count: 0, added: 0, deducted: 0 };
          const delta = toMilliUnits(toNum(m.quantityChange));
          entry.count += 1;
          if (delta >= 0) entry.added += delta;
          else entry.deducted += Math.abs(delta);
          grouped.set(period, entry);
        }

        const rows = Array.from(grouped.entries()).map(([period, stats]) => ({
          period,
          movementsCount: stats.count,
          totalAddedUnits: fromMilliUnits(stats.added),
          totalDeductedUnits: fromMilliUnits(stats.deducted),
        }));

        return {
          reportType: params.reportType,
          title:
            params.reportType === 'daily_changes'
              ? 'Daily Stock Changes Summary'
              : 'Monthly Stock Changes Summary',
          generatedAt,
          columns: [
            { key: 'period', label: 'Period' },
            { key: 'movementsCount', label: 'Movements Recorded' },
            { key: 'totalAddedUnits', label: 'Units Added' },
            { key: 'totalDeductedUnits', label: 'Units Deducted' },
          ],
          rows,
          summary: { 'Total Periods': rows.length, 'Total Movements Analyzed': movements.length },
        };
      }

      return {
        reportType: params.reportType,
        title: isAdjustOnly ? 'Product Stock Adjustments Report' : 'Stock Movement History Ledger',
        generatedAt,
        columns: [
          { key: 'timestamp', label: 'Timestamp (UTC)' },
          { key: 'sku', label: 'SKU' },
          { key: 'product', label: 'Product' },
          { key: 'type', label: 'Movement Type' },
          { key: 'previousQuantity', label: 'Previous Qty' },
          { key: 'change', label: 'Change' },
          { key: 'finalQuantity', label: 'Final Qty' },
          { key: 'unit', label: 'Unit' },
          { key: 'reason', label: 'Reason' },
          { key: 'employee', label: 'Recorded By' },
        ],
        rows: movements.map((m) => ({
          timestamp: m.createdAt.toISOString(),
          sku: m.product.sku,
          product: m.product.name,
          type: m.movementType,
          previousQuantity: toNum(m.previousQuantity),
          change: toNum(m.quantityChange),
          finalQuantity: toNum(m.finalQuantity),
          unit: m.product.unit.abbreviation,
          reason: m.reason,
          employee: m.employeeEmail,
        })),
        summary: { 'Movements Listed': movements.length },
      };
    }

    if (params.reportType === 'purchase_history') {
      const purchases = await tx.inventoryPurchase.findMany({
        where: {
          ...branchFilter,
          ...(dateFilter ? { purchaseDate: dateFilter } : {}),
        },
        include: { supplier: true, items: true },
        orderBy: { purchaseDate: 'desc' },
        take: 500,
      });

      const summary: Record<string, string | number> = {
        'Total Purchases': purchases.length,
      };
      if (includeCosts) {
        summary['Received Total (INR)'] = sumMoneyInr(
          purchases
            .filter((p) => p.status === PurchaseStatus.RECEIVED)
            .map((p) => toNum(p.totalAmount))
        );
      }

      return {
        reportType: 'purchase_history',
        title: 'Supplier Purchase History Report',
        generatedAt,
        columns: [
          { key: 'purchaseNumber', label: 'Purchase #' },
          { key: 'purchaseDate', label: 'Date' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'status', label: 'Status' },
          { key: 'itemsCount', label: 'Items' },
          ...(includeCosts ? [{ key: 'totalAmount', label: 'Total Amount (INR)' }] : []),
        ],
        rows: purchases.map((p) => ({
          purchaseNumber: p.purchaseNumber,
          purchaseDate: p.purchaseDate.toISOString().slice(0, 10),
          supplier: p.supplier ? `${p.supplier.name} (${p.supplier.company})` : 'Direct / Mixed Vendors',
          invoiceNumber: p.invoiceNumber ?? '—',
          status: p.status,
          itemsCount: p.items.length,
          ...(includeCosts ? { totalAmount: fromPaise(toPaise(toNum(p.totalAmount))) } : {}),
        })),
        summary,
      };
    }

    if (params.reportType === 'expiry_report') {
      const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
      const warningDays = settings?.expiryWarningDays ?? 14;
      const horizon = new Date(Date.now() + warningDays * 24 * 60 * 60 * 1000);

      const batches = await tx.inventoryBatch.findMany({
        where: {
          ...branchFilter,
          quantityRemaining: { gt: 0 },
          expiryDate: { not: null },
        },
        include: {
          product: { include: { unit: true } },
          supplier: true,
        },
        orderBy: { expiryDate: 'asc' },
        take: 500,
      });

      const now = new Date();
      return {
        reportType: 'expiry_report',
        title: 'Batch & Expiry Tracking Report',
        generatedAt,
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'product', label: 'Product' },
          { key: 'batchNumber', label: 'Batch #' },
          { key: 'expiryDate', label: 'Expiry Date' },
          { key: 'status', label: 'Expiry Status' },
          { key: 'remaining', label: 'Remaining Qty' },
          { key: 'unit', label: 'Unit' },
          { key: 'supplier', label: 'Supplier' },
        ],
        rows: batches.map((b) => {
          const exp = b.expiryDate!;
          const expState =
            exp < now ? 'EXPIRED' : exp <= horizon ? 'EXPIRING_SOON' : 'VALID';
          return {
            sku: b.product.sku,
            product: b.product.name,
            batchNumber: b.batchNumber ?? '—',
            expiryDate: exp.toISOString().slice(0, 10),
            status: expState,
            remaining: toNum(b.quantityRemaining),
            unit: b.product.unit.abbreviation,
            supplier: b.supplier?.name ?? '—',
          };
        }),
        summary: { 'Tracked Active Batches': batches.length },
      };
    }

    // upload_history
    const uploads = await tx.inventoryUpload.findMany({
      where: {
        ...branchFilter,
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      include: { uploadedBy: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });

    return {
      reportType: 'upload_history',
      title: 'Excel & CSV Bulk Upload History Report',
      generatedAt,
      columns: [
        { key: 'uploadCode', label: 'Batch Code' },
        { key: 'fileName', label: 'File Name' },
        { key: 'mode', label: 'Mode' },
        { key: 'status', label: 'Status' },
        { key: 'totalRows', label: 'Total Rows' },
        { key: 'successfulRows', label: 'Successful' },
        { key: 'failedRows', label: 'Failed / Skipped' },
        { key: 'uploadedBy', label: 'Uploaded By' },
        { key: 'createdAt', label: 'Timestamp' },
      ],
      rows: uploads.map((u) => ({
        uploadCode: u.uploadCode,
        fileName: u.fileName,
        mode: u.uploadMode,
        status: u.status,
        totalRows: u.totalRows,
        successfulRows: u.successfulRows,
        failedRows: u.failedRows,
        uploadedBy: u.uploadedBy.email,
        createdAt: u.createdAt.toISOString(),
      })),
      summary: { 'Total Bulk Uploads': uploads.length },
    };
  },
  branchScope.branchId
  );
}

export async function exportInventoryReportFile(params: {
  actor: AuthenticatedRequestUser;
  reportType: InventoryReportType;
  format: 'xlsx' | 'csv';
  branchId?: string;
  fromDate?: string;
  toDate?: string;
}): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const report = await generateInventoryReportData(params);
  const Excel = (await import('exceljs')).default ?? (await import('exceljs'));
  const workbook = new Excel.Workbook();
  const sheet = workbook.addWorksheet(report.reportType.slice(0, 31));

  sheet.columns = report.columns.map((c) => ({
    header: c.label,
    key: c.key,
    width: Math.max(14, c.label.length + 5),
  }));

  for (const r of report.rows) {
    sheet.addRow(r);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  if (params.format === 'csv') {
    const csvBuf = await workbook.csv.writeBuffer();
    return {
      buffer: Buffer.from(csvBuf),
      filename: `ruchiloka-${report.reportType}-${stamp}.csv`,
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  sheet.getRow(1).font = { bold: true, color: { argb: 'FF24160E' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1E6D2' },
  };
  const xlsxBuf = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(xlsxBuf),
    filename: `ruchiloka-${report.reportType}-${stamp}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}
