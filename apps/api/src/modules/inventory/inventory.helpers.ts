import {
  AlertStatus,
  Prisma,
  StockAlertType,
} from '@prisma/client';
import {
  computeStockHealth,
  computeValuationInr,
  fromMilliUnits,
  fromPaise,
  toMilliUnits,
  toPaise,
  type InventoryProductDto,
  type StockMovementDto,
} from '@ruchiloka/shared';

export const PRODUCT_INCLUDE = {
  branch: { select: { id: true, slug: true, name: true } },
  category: true,
  subcategoryRef: true,
  unit: true,
  primarySupplier: true,
  batches: {
    where: { quantityRemaining: { gt: 0 } },
    orderBy: { expiryDate: 'asc' as const },
    take: 1,
  },
} satisfies Prisma.InventoryProductInclude;

export type ProductWithRelations = Prisma.InventoryProductGetPayload<{
  include: typeof PRODUCT_INCLUDE;
}>;

export function toNum(val: unknown): number {
  if (val === null || val === undefined) return 0;
  return Number(val);
}

/**
 * Serializes an InventoryProduct database record to a DTO, stripping all cost and
 * valuation fields whenever the caller lacks `inventory.cost.view`.
 */
export function mapInventoryProductDto(
  row: ProductWithRelations,
  options: { includeCosts: boolean; includeQuantity?: boolean }
): InventoryProductDto {
  const curQty = fromMilliUnits(toMilliUnits(toNum(row.currentQuantity)));
  const minStock = fromMilliUnits(toMilliUnits(toNum(row.minimumStock)));
  const critStock = fromMilliUnits(toMilliUnits(toNum(row.criticalStock)));
  const avgCost = fromPaise(toPaise(toNum(row.averagePurchaseCost)));

  const stockHealth = computeStockHealth(curQty, minStock, critStock);
  const nearestBatchExpiry = row.batches?.[0]?.expiryDate ?? null;

  return {
    id: row.id,
    branchId: (row as { branchId?: string | null }).branchId ?? null,
    branchName: (row as { branch?: { name: string } | null }).branch?.name ?? null,
    productNumber: (row as { productNumber?: number }).productNumber ?? 0,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode,
    description: row.description,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    categorySlug: row.category.slug,
    categoryGroupKind: (((row.category as { groupKind?: string | null }).groupKind as 'FOOD_BEVERAGES' | 'NON_FOOD' | 'CUSTOM') ?? 'CUSTOM'),
    subcategoryId: (row as { subcategoryId?: string | null }).subcategoryId ?? null,
    subcategory: (row as { subcategoryRef?: { name: string } | null }).subcategoryRef?.name ?? row.subcategory ?? null,
    restockTarget: row.restockTarget !== undefined && row.restockTarget !== null ? Number(row.restockTarget) : null,
    productType: row.productType,
    isActive: row.isActive,

    companyName: row.companyName,
    brandName: row.brandName,
    variant: row.variant,
    manufacturerRef: row.manufacturerRef,

    purchaseCost: options.includeCosts ? fromPaise(toPaise(toNum(row.purchaseCost))) : null,
    lastPurchasePrice: options.includeCosts ? fromPaise(toPaise(toNum(row.lastPurchasePrice))) : null,
    averagePurchaseCost: options.includeCosts ? avgCost : null,
    inventoryValuation: options.includeCosts ? computeValuationInr(avgCost, curQty) : null,

    sellingPrice: fromPaise(toPaise(toNum(row.sellingPrice))),
    taxRatePercent: Number(toNum(row.taxRatePercent).toFixed(2)),

    openingQuantity: fromMilliUnits(toMilliUnits(toNum(row.openingQuantity))),
    currentQuantity: options.includeQuantity === false ? null : curQty,
    minimumStock: minStock,
    criticalStock: critStock,
    maximumStock: row.maximumStock !== null ? fromMilliUnits(toMilliUnits(toNum(row.maximumStock))) : null,
    reorderQuantity: fromMilliUnits(toMilliUnits(toNum(row.reorderQuantity))),
    unitId: row.unitId,
    unitCode: row.unit.code,
    unitName: row.unit.name,
    unitAbbreviation: row.unit.abbreviation,
    allowDecimal: row.unit.allowDecimal,

    stockHealth,
    primarySupplierId: row.primarySupplierId,
    primarySupplierName: row.primarySupplier?.name ?? null,
    storageLocation: row.storageLocation,
    trackBatchExpiry: row.trackBatchExpiry,
    nearestExpiryDate: nearestBatchExpiry ? nearestBatchExpiry.toISOString() : null,
    version: row.version,
    lastStockUpdatedAt: row.lastStockUpdatedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapStockMovementDto(
  row: {
    id: string;
    branchId?: string | null;
    branch?: { name: string } | null;
    productId: string;
    movementType: StockMovementDto['movementType'];
    previousQuantity: unknown;
    quantityChange: unknown;
    finalQuantity: unknown;
    unitCostAtTime: unknown;
    reason: string;
    notes: string | null;
    uploadId: string | null;
    purchaseId: string | null;
    employeeId: string;
    employeeEmail: string;
    createdAt: Date;
    product: {
      name: string;
      sku: string;
      productNumber?: number | null;
      companyName?: string | null;
      subcategory?: string | null;
      category?: { name: string; groupKind?: string | null } | null;
      subcategoryRef?: { name: string } | null;
      unit: { abbreviation: string };
    };
    productNameSnapshot?: string | null;
    companyNameSnapshot?: string | null;
    productNumberSnapshot?: number | null;
    employee?: { name: string } | null;
  },
  includeCosts: boolean
): StockMovementDto {
  return {
    id: row.id,
    branchId: row.branchId ?? null,
    branchName: row.branch?.name ?? null,
    productId: row.productId,
    productNumber: row.productNumberSnapshot ?? row.product.productNumber ?? 0,
    productName: row.productNameSnapshot ?? row.product.name,
    companyName: row.companyNameSnapshot ?? row.product.companyName ?? '',
    productSku: row.product.sku,
    categoryName: row.product.category?.name ?? 'Uncategorized',
    categoryGroupKind: ((row.product.category?.groupKind as 'FOOD_BEVERAGES' | 'NON_FOOD' | 'CUSTOM') ?? 'CUSTOM'),
    subcategoryName: row.product.subcategoryRef?.name ?? row.product.subcategory ?? null,
    unitAbbreviation: row.product.unit.abbreviation,
    movementType: row.movementType,
    previousQuantity: fromMilliUnits(toMilliUnits(toNum(row.previousQuantity))),
    quantityChange: fromMilliUnits(toMilliUnits(toNum(row.quantityChange))),
    finalQuantity: fromMilliUnits(toMilliUnits(toNum(row.finalQuantity))),
    unitCostAtTime:
      includeCosts && row.unitCostAtTime !== null
        ? fromPaise(toPaise(toNum(row.unitCostAtTime)))
        : null,
    reason: row.reason,
    notes: row.notes,
    uploadId: row.uploadId,
    purchaseId: row.purchaseId,
    employeeId: row.employeeId,
    employeeName: row.employee?.name ?? row.employeeEmail.split('@')[0],
    employeeEmail: row.employeeEmail,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Re-evaluates low, critical, out-of-stock, and expiry alerts for a product inside
 * an active transaction without creating duplicate alerts for the same severity state.
 */
export async function syncAlertsForProduct(
  tx: Prisma.TransactionClient,
  product: {
    id: string;
    branchId?: string | null;
    name: string;
    isActive: boolean;
    currentQuantity: unknown;
    minimumStock: unknown;
    criticalStock: unknown;
    reorderQuantity: unknown;
    trackBatchExpiry: boolean;
  },
  unitAbbr: string,
  expiryWarningDays = 14
) {
  const stockAlertTypes: StockAlertType[] = [
    StockAlertType.OUT_OF_STOCK,
    StockAlertType.CRITICAL_STOCK,
    StockAlertType.LOW_STOCK,
  ];

  const now = new Date();
  if (!product.isActive) {
    await tx.inventoryAlert.updateMany({
      where: {
        productId: product.id,
        status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
      },
      data: { status: AlertStatus.RESOLVED, resolvedAt: now },
    });
    return;
  }

  const curQty = fromMilliUnits(toMilliUnits(toNum(product.currentQuantity)));
  const minStock = fromMilliUnits(toMilliUnits(toNum(product.minimumStock)));
  const critStock = fromMilliUnits(toMilliUnits(toNum(product.criticalStock)));
  const health = computeStockHealth(curQty, minStock, critStock);

  const desiredStockType: StockAlertType | null =
    health === 'OUT_OF_STOCK'
      ? StockAlertType.OUT_OF_STOCK
      : health === 'CRITICAL'
        ? StockAlertType.CRITICAL_STOCK
        : health === 'LOW'
          ? StockAlertType.LOW_STOCK
          : null;

  if (!desiredStockType) {
    await tx.inventoryAlert.updateMany({
      where: {
        productId: product.id,
        alertType: { in: stockAlertTypes },
        status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
      },
      data: { status: AlertStatus.RESOLVED, resolvedAt: now },
    });
  } else {
    // Resolve differing severity levels before ensuring desired alert exists
    await tx.inventoryAlert.updateMany({
      where: {
        productId: product.id,
        alertType: { in: stockAlertTypes.filter((t) => t !== desiredStockType) },
        status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
      },
      data: { status: AlertStatus.RESOLVED, resolvedAt: now },
    });

    const thresholdVal =
      desiredStockType === StockAlertType.OUT_OF_STOCK
        ? 0
        : desiredStockType === StockAlertType.CRITICAL_STOCK
          ? critStock
          : minStock;

    const message =
      desiredStockType === StockAlertType.OUT_OF_STOCK
        ? `${product.name} is out of stock (0 ${unitAbbr} remaining). Reorder needed.`
        : desiredStockType === StockAlertType.CRITICAL_STOCK
          ? `Critical alert: Only ${curQty} ${unitAbbr} of ${product.name} remaining (critical threshold: ${critStock} ${unitAbbr}).`
          : `Only ${curQty} ${unitAbbr} of ${product.name} remaining. Minimum required: ${minStock} ${unitAbbr}. Replenishment needed.`;

    const existingSame = await tx.inventoryAlert.findFirst({
      where: {
        productId: product.id,
        alertType: desiredStockType,
        status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
      },
    });

    if (existingSame) {
      await tx.inventoryAlert.update({
        where: { id: existingSame.id },
        data: {
          currentQuantity: curQty,
          thresholdValue: thresholdVal,
          message,
        },
      });
    } else {
      await tx.inventoryAlert.create({
        data: {
          ...(product.branchId ? { branchId: product.branchId } : {}),
          productId: product.id,
          alertType: desiredStockType,
          thresholdValue: thresholdVal,
          currentQuantity: curQty,
          message,
          status: AlertStatus.ACTIVE,
        },
      });
    }
  }

  // Expiry alerts for batch-tracked items
  if (product.trackBatchExpiry) {
    const soonDate = new Date(now.getTime() + expiryWarningDays * 24 * 60 * 60 * 1000);
    const activeBatches = await tx.inventoryBatch.findMany({
      where: {
        productId: product.id,
        quantityRemaining: { gt: 0 },
        expiryDate: { not: null },
      },
      orderBy: { expiryDate: 'asc' },
    });

    const hasExpired = activeBatches.some((b) => b.expiryDate && b.expiryDate < now);
    const hasExpiringSoon = activeBatches.some(
      (b) => b.expiryDate && b.expiryDate >= now && b.expiryDate <= soonDate
    );

    const desiredExpiryType = hasExpired
      ? StockAlertType.EXPIRED
      : hasExpiringSoon
        ? StockAlertType.EXPIRING_SOON
        : null;

    if (!desiredExpiryType) {
      await tx.inventoryAlert.updateMany({
        where: {
          productId: product.id,
          alertType: { in: [StockAlertType.EXPIRED, StockAlertType.EXPIRING_SOON] },
          status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
        },
        data: { status: AlertStatus.RESOLVED, resolvedAt: now },
      });
    } else {
      const existingExp = await tx.inventoryAlert.findFirst({
        where: {
          productId: product.id,
          alertType: desiredExpiryType,
          status: { in: [AlertStatus.ACTIVE, AlertStatus.REVIEWED] },
        },
      });
      const earliest = activeBatches[0]?.expiryDate?.toISOString().slice(0, 10) ?? '';
      const msg = hasExpired
        ? `${product.name} has an expired batch (expiry: ${earliest}). Inspect and remove wasted stock.`
        : `${product.name} has stock expiring soon (next expiry: ${earliest}).`;

      if (existingExp) {
        await tx.inventoryAlert.update({
          where: { id: existingExp.id },
          data: { currentQuantity: curQty, message: msg },
        });
      } else {
        await tx.inventoryAlert.create({
          data: {
            ...(product.branchId ? { branchId: product.branchId } : {}),
            productId: product.id,
            alertType: desiredExpiryType,
            currentQuantity: curQty,
            message: msg,
            status: AlertStatus.ACTIVE,
          },
        });
      }
    }
  }
}
