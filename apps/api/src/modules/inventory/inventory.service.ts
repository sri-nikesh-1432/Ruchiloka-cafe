import {
  AlertStatus,
  Prisma,
  PurchaseStatus,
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
  normalizeProductExactMatchKey,
  resolveCriticalThreshold,
  sumMoneyInr,
  toMilliUnits,
  toPaise,
  type AdjustmentReasonDto,
  type BulkUploadRecordDto,
  type CategoryGroupKind,
  type CategoryHealthSummaryDto,
  type InventoryCategoryDto,
  type InventoryOverviewDto,
  type InventoryProductDto,
  type InventorySettingsDto,
  type PurchaseDto,
  type StockAlertDto,
  type StockMovementDto,
  type UsageInsightItemDto,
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

function generateAutoSku(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `PRD-${stamp}${rand}`;
}

async function resolveAdjustmentReasonInfo(
  tx: Prisma.TransactionClient,
  reasonCode: string
): Promise<{
  code: string;
  label: string;
  requiresExplanation: boolean;
  movementTypeFor: (deltaMilli: number, mode: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT') => StockMovementType;
}> {
  const normalized = reasonCode.trim().toUpperCase();
  const builtIn = ADJUSTMENT_REASON_OPTIONS.find(
    (r) => r.code === normalized || r.label.toLowerCase() === reasonCode.trim().toLowerCase()
  );

  let label = builtIn?.label ?? reasonCode.trim();
  let code = builtIn?.code ?? normalized;
  let requiresExplanation = Boolean(builtIn?.requiresExplanation);

  if (!builtIn && typeof (tx as { inventoryAdjustmentReason?: { findFirst?: unknown } }).inventoryAdjustmentReason?.findFirst === 'function') {
    const custom = await tx.inventoryAdjustmentReason.findFirst({
      where: {
        OR: [
          { code: normalized },
          { label: { equals: reasonCode.trim(), mode: 'insensitive' } },
        ],
      },
    });
    if (custom) {
      code = custom.code;
      label = custom.label;
      requiresExplanation = custom.requiresExplanation;
    }
  }

  return {
    code,
    label,
    requiresExplanation,
    movementTypeFor: (deltaMilli, mode) => {
      if (code === 'DAMAGED_PRODUCTS') return StockMovementType.DAMAGE;
      if (code === 'EXPIRED_PRODUCTS') return StockMovementType.EXPIRY;
      if (code === 'WASTAGE') return StockMovementType.WASTAGE;
      if (code === 'CUSTOMER_RETURN') return StockMovementType.RETURN;
      if (code === 'NEW_PURCHASE' || code === 'STOCK_RECEIVED') {
        return StockMovementType.PURCHASE_RECEIVED;
      }
      if (code === 'PHYSICAL_STOCK_CORRECTION' || mode === 'SET_EXACT') {
        return StockMovementType.EXACT_CORRECTION;
      }
      return deltaMilli >= 0 ? StockMovementType.MANUAL_INCREASE : StockMovementType.MANUAL_DECREASE;
    },
  };
}

export async function getInventoryOverview(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<InventoryOverviewDto> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  const branchFilter = branchScope.branchId ? { branchId: branchScope.branchId } : {};
  const includeCosts = canViewCosts(actor);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const now = new Date();

  return runWithRbacContext(
    actor,
    async (tx) => {
      const hasPurchaseModel =
        typeof (tx as { inventoryPurchase?: { findMany?: unknown } }).inventoryPurchase?.findMany ===
        'function';
      const hasBranchModel =
        typeof (tx as { branch?: { findUnique?: unknown } }).branch?.findUnique === 'function';

      const [
        branchRow,
        settings,
        products,
        activeAlertsCount,
        recentMovements,
        recentUploads,
        categories,
        thirtyDayMovements,
        pendingPurchaseRows,
      ] = await Promise.all([
        branchScope.branchId && hasBranchModel
          ? tx.branch.findUnique({ where: { id: branchScope.branchId }, select: { id: true, name: true } })
          : Promise.resolve(null),
        tx.inventorySetting.findUnique({ where: { key: 'default' } }),
        tx.inventoryProduct.findMany({
          where: branchFilter,
          include: {
            ...PRODUCT_INCLUDE,
            category: { include: { parent: true } },
          },
          orderBy: [{ lastStockUpdatedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        tx.inventoryAlert.count({ where: { ...branchFilter, status: AlertStatus.ACTIVE } }),
        tx.inventoryStockMovement.findMany({
          where: branchFilter,
          include: {
            product: { include: { unit: true, category: true, subcategoryRef: true } },
            branch: { select: { name: true } },
            employee: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 8,
        }),
        tx.inventoryUpload.findMany({
          where: branchFilter,
          include: {
            uploadedBy: { select: { email: true } },
            approvedBy: { select: { email: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        tx.inventoryCategory.findMany({
          where: { isActive: true, parentId: null },
          orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        }),
        tx.inventoryStockMovement.findMany({
          where: { ...branchFilter, createdAt: { gte: thirtyDaysAgo } },
          include: { product: { include: { unit: true } } },
          orderBy: { createdAt: 'desc' },
          take: 1500,
        }),
        hasPurchaseModel
          ? tx.inventoryPurchase.findMany({
              where: {
                ...branchFilter,
                status: {
                  in: [PurchaseStatus.CONFIRMED, PurchaseStatus.ORDERED, PurchaseStatus.PARTIALLY_RECEIVED],
                },
              },
              include: {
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
                  orderBy: { receivedAt: 'desc' },
                },
              },
              orderBy: { createdAt: 'desc' },
              take: 8,
            })
          : Promise.resolve([]),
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
    let expiredCount = 0;
    let totalMilliUnits = 0;
    const valuations: number[] = [];
    const needingReplenishment: InventoryProductDto[] = [];
    const categoryStatsMap = new Map<string, CategoryHealthSummaryDto>();

    for (const c of categories) {
      categoryStatsMap.set(c.id, {
        categoryId: c.id,
        name: c.name,
        slug: c.slug,
        groupKind: (c.groupKind as CategoryGroupKind) || 'CUSTOM',
        totalProducts: 0,
        healthyCount: 0,
        lowStockCount: 0,
        criticalStockCount: 0,
        outOfStockCount: 0,
      });
    }

    for (const p of activeProducts) {
      const qty = toNum(p.currentQuantity);
      const min = toNum(p.minimumStock);
      const crit = resolveCriticalThreshold(min, toNum(p.criticalStock));
      totalMilliUnits += toMilliUnits(qty);

      const health = computeStockHealth(qty, min, crit);
      if (health === 'HEALTHY') healthyCount++;
      else if (health === 'LOW') lowStockCount++;
      else if (health === 'CRITICAL') criticalStockCount++;
      else outOfStockCount++;

      const parentCat = (p.category as { parent?: { id: string; name: string; slug: string; groupKind?: string } | null }).parent ?? p.category;
      const summaryEntry =
        categoryStatsMap.get(parentCat.id) ?? {
          categoryId: parentCat.id,
          name: parentCat.name,
          slug: parentCat.slug,
          groupKind: ((parentCat as { groupKind?: string | null }).groupKind as CategoryGroupKind) || 'CUSTOM',
          totalProducts: 0,
          healthyCount: 0,
          lowStockCount: 0,
          criticalStockCount: 0,
          outOfStockCount: 0,
        };
      summaryEntry.totalProducts += 1;
      if (health === 'HEALTHY') summaryEntry.healthyCount += 1;
      else if (health === 'LOW') summaryEntry.lowStockCount += 1;
      else if (health === 'CRITICAL') summaryEntry.criticalStockCount += 1;
      else summaryEntry.outOfStockCount += 1;
      categoryStatsMap.set(parentCat.id, summaryEntry);

      if (health !== 'HEALTHY' && needingReplenishment.length < 12) {
        needingReplenishment.push(
          mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty })
        );
      }

      if (includeCosts) {
        valuations.push(computeValuationInr(toNum(p.averagePurchaseCost), qty));
      }

      const nextExp = p.batches?.[0]?.expiryDate;
      if (nextExp) {
        if (nextExp < now) expiredCount++;
        else if (nextExp <= soonThreshold) expiringSoonCount++;
      }
    }

    // Prioritize OUT_OF_STOCK -> CRITICAL -> LOW in attention queue
    const healthOrder: Record<string, number> = { OUT_OF_STOCK: 0, CRITICAL: 1, LOW: 2, HEALTHY: 3 };
    needingReplenishment.sort((a, b) => (healthOrder[a.stockHealth] ?? 4) - (healthOrder[b.stockHealth] ?? 4));

    // Fast-moving, wastage & 14-day flow analytics
    const deductionAgg = new Map<string, UsageInsightItemDto>();
    const wastageTotals = new Map<
      'DAMAGED' | 'EXPIRED' | 'WASTAGE' | 'INTERNAL_USE',
      { qtyMilli: number; events: number }
    >([
      ['DAMAGED', { qtyMilli: 0, events: 0 }],
      ['EXPIRED', { qtyMilli: 0, events: 0 }],
      ['WASTAGE', { qtyMilli: 0, events: 0 }],
      ['INTERNAL_USE', { qtyMilli: 0, events: 0 }],
    ]);

    const todayIst = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const dailyFlowMap = new Map<
      string,
      { label: string; inMilli: number; outMilli: number; wasteMilli: number; events: number }
    >();
    for (let offset = 13; offset >= 0; offset--) {
      const d = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
      const key = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const label =
        offset === 0
          ? 'Today'
          : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
      dailyFlowMap.set(key, { label, inMilli: 0, outMilli: 0, wasteMilli: 0, events: 0 });
    }

    for (const m of thirtyDayMovements) {
      const chg = toNum(m.quantityChange);
      const chgMilli = toMilliUnits(chg);
      const dateKey = m.createdAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const flowDay = dailyFlowMap.get(dateKey);

      if (chgMilli > 0) {
        if (flowDay) {
          flowDay.inMilli += chgMilli;
          flowDay.events += 1;
        }
        continue;
      }

      const absDecMilli = Math.abs(chgMilli);
      const dec = fromMilliUnits(absDecMilli);
      if (absDecMilli <= 0 || !m.product) continue;

      if (flowDay) {
        flowDay.outMilli += absDecMilli;
        flowDay.events += 1;
      }

      const mType = m.movementType;
      if (mType === StockMovementType.DAMAGE) {
        const b = wastageTotals.get('DAMAGED')!;
        b.qtyMilli += absDecMilli;
        b.events += 1;
        if (flowDay) flowDay.wasteMilli += absDecMilli;
      } else if (mType === StockMovementType.EXPIRY) {
        const b = wastageTotals.get('EXPIRED')!;
        b.qtyMilli += absDecMilli;
        b.events += 1;
        if (flowDay) flowDay.wasteMilli += absDecMilli;
      } else if (mType === StockMovementType.WASTAGE) {
        const b = wastageTotals.get('WASTAGE')!;
        b.qtyMilli += absDecMilli;
        b.events += 1;
        if (flowDay) flowDay.wasteMilli += absDecMilli;
      } else {
        const b = wastageTotals.get('INTERNAL_USE')!;
        b.qtyMilli += absDecMilli;
        b.events += 1;
      }

      const existing = deductionAgg.get(m.productId);
      if (existing) {
        existing.totalDecreased = fromMilliUnits(toMilliUnits(existing.totalDecreased) + absDecMilli);
        existing.decreaseEventsCount += 1;
        if (existing.lastMovementAt && m.createdAt.toISOString() > existing.lastMovementAt) {
          existing.lastMovementAt = m.createdAt.toISOString();
        }
      } else {
        deductionAgg.set(m.productId, {
          productId: m.productId,
          productNumber: m.product.productNumber ?? 0,
          productName: m.product.name,
          companyName: m.product.companyName,
          unitAbbreviation: m.product.unit.abbreviation,
          totalDecreased: dec,
          decreaseEventsCount: 1,
          lastMovementAt: m.createdAt.toISOString(),
        });
      }
    }

    const dailyTrend = Array.from(dailyFlowMap.entries()).map(([date, info]) => ({
      date,
      label: date === todayIst ? 'Today' : info.label,
      stockIn: fromMilliUnits(info.inMilli),
      stockOut: fromMilliUnits(info.outMilli),
      wastageOut: fromMilliUnits(info.wasteMilli),
      eventsCount: info.events,
    }));

    const subcategoryMap = new Map<
      string,
      {
        categoryId: string;
        name: string;
        parentName: string | null;
        groupKind: CategoryGroupKind;
        productCount: number;
        urgentCount: number;
        valuationPaise: number;
      }
    >();
    const productRunwayDays: Record<string, number | null> = {};

    for (const p of activeProducts) {
      const qty = toNum(p.currentQuantity);
      const min = toNum(p.minimumStock);
      const crit = resolveCriticalThreshold(min, toNum(p.criticalStock));
      const health = computeStockHealth(qty, min, crit);

      const used30d = deductionAgg.get(p.id)?.totalDecreased ?? 0;
      if (qty <= 0) {
        productRunwayDays[p.id] = 0;
      } else if (used30d > 0) {
        const dailyRate = used30d / 30;
        productRunwayDays[p.id] = Math.max(0.5, Math.round((qty / dailyRate) * 10) / 10);
      } else {
        productRunwayDays[p.id] = null;
      }

      const subKey = p.subcategoryRef?.id ?? p.categoryId;
      const subName = p.subcategoryRef?.name ?? p.subcategory ?? p.category.name;
      const parentObj = (p.category as { parent?: { id: string; name: string; groupKind?: string } | null }).parent ?? p.category;
      const entry = subcategoryMap.get(subKey) ?? {
        categoryId: subKey,
        name: subName,
        parentName: p.subcategoryRef ? parentObj.name : null,
        groupKind: ((parentObj as { groupKind?: string | null }).groupKind as CategoryGroupKind) || 'CUSTOM',
        productCount: 0,
        urgentCount: 0,
        valuationPaise: 0,
      };
      entry.productCount += 1;
      if (health !== 'HEALTHY') entry.urgentCount += 1;
      if (includeCosts) {
        entry.valuationPaise += toPaise(computeValuationInr(toNum(p.averagePurchaseCost), qty));
      }
      subcategoryMap.set(subKey, entry);
    }

    const subcategoryBreakdown = Array.from(subcategoryMap.values())
      .map((s) => ({
        categoryId: s.categoryId,
        name: s.name,
        parentName: s.parentName,
        groupKind: s.groupKind,
        productCount: s.productCount,
        urgentCount: s.urgentCount,
        valuationInr: includeCosts ? fromPaise(s.valuationPaise) : null,
      }))
      .sort((a, b) => b.productCount - a.productCount)
      .slice(0, 8);

    const wastageLabels: Record<'DAMAGED' | 'EXPIRED' | 'WASTAGE' | 'INTERNAL_USE', string> = {
      DAMAGED: 'Damaged items',
      EXPIRED: 'Expired stock',
      WASTAGE: 'Spillage & spoilage',
      INTERNAL_USE: 'Kitchen & daily use',
    };
    const wastageBreakdown = (['INTERNAL_USE', 'WASTAGE', 'DAMAGED', 'EXPIRED'] as const).map((cat) => {
      const d = wastageTotals.get(cat)!;
      return {
        category: cat,
        label: wastageLabels[cat],
        totalQty: fromMilliUnits(d.qtyMilli),
        eventsCount: d.events,
      };
    });

    const fastMovingProducts = Array.from(deductionAgg.values())
      .sort((a, b) => b.totalDecreased - a.totalDecreased)
      .slice(0, 5);

    const slowMovingProducts = activeProducts
      .filter((p) => !deductionAgg.has(p.id) && toNum(p.currentQuantity) > 0)
      .slice(0, 5)
      .map((p) => mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty }));

    const pendingDeliveries: PurchaseDto[] = (pendingPurchaseRows ?? []).map((p: any) => ({
      id: p.id,
      purchaseNumber: p.purchaseNumber,
      purchaseTitle: p.purchaseTitle ?? null,
      supplierId: p.supplierId ?? null,
      supplierName: p.supplier?.name ?? null,
      supplierCompany: p.supplier?.company ?? null,
      invoiceNumber: p.invoiceNumber ?? null,
      purchaseDate: p.purchaseDate.toISOString(),
      status: p.status,
      totalAmount: includeCosts ? toNum(p.totalAmount) : null,
      notes: p.notes ?? null,
      createdByEmail: p.createdBy?.email ?? '',
      confirmedByEmail: p.confirmedBy?.email ?? null,
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
      orderedByEmail: p.orderedBy?.email ?? null,
      orderedAt: p.orderedAt?.toISOString() ?? null,
      receivedByEmail: p.receivedBy?.email ?? null,
      receivedAt: p.receivedAt?.toISOString() ?? null,
      cancelledByEmail: p.cancelledBy?.email ?? null,
      cancelledAt: p.cancelledAt?.toISOString() ?? null,
      splitFromPurchaseId: p.splitFromPurchaseId ?? null,
      splitFromPurchaseNumber: p.splitFromPurchase?.purchaseNumber ?? null,
      splitChildPurchases: (p.splitChildOrders ?? []).map((sc: any) => ({
        id: sc.id,
        purchaseNumber: sc.purchaseNumber,
        status: sc.status,
      })),
      createdAt: p.createdAt.toISOString(),
      items: (p.items ?? []).map((it: any) => {
        const ordered = toNum(it.quantity);
        const received = toNum(it.receivedQuantity ?? 0);
        const rejected = toNum(it.rejectedQuantity ?? 0);
        const shortClosed = toNum(it.shortClosedQuantity ?? 0);
        return {
          id: it.id,
          productId: it.productId,
          productNumber: it.product.productNumber ?? 0,
          productName: it.product.name,
          companyName: it.product.companyName,
          productSku: it.product.sku,
          categoryGroupKind: ((it.product.category?.groupKind as CategoryGroupKind) ?? 'CUSTOM'),
          categoryName: it.product.category?.name ?? 'General',
          subcategoryName: it.product.subcategoryRef?.name ?? it.product.subcategory ?? null,
          unitAbbreviation: it.product.unit.abbreviation,
          quantity: ordered,
          receivedQuantity: received,
          rejectedQuantity: rejected,
          shortClosedQuantity: shortClosed,
          remainingQuantity: Math.max(
            0,
            fromMilliUnits(toMilliUnits(ordered) - toMilliUnits(received) - toMilliUnits(shortClosed))
          ),
          unitCost: includeCosts ? toNum(it.unitCost) : null,
          lineTotal: includeCosts ? toNum(it.lineTotal) : null,
          batchNumber: it.batchNumber ?? null,
          manufacturingDate: it.manufacturingDate?.toISOString() ?? null,
          expiryDate: it.expiryDate?.toISOString() ?? null,
          notes: it.notes ?? null,
        };
      }),
      receipts: (p.receipts ?? []).map((r: any) => ({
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
          companyName: ri.product.companyName,
          unitAbbreviation: ri.product.unit.abbreviation,
          quantityReceived: toNum(ri.quantityReceived),
          quantityRejected: toNum(ri.quantityRejected),
          rejectionReason: ri.rejectionReason ?? null,
          unitCost: includeCosts && ri.unitCost !== null ? toNum(ri.unitCost) : null,
        })),
      })),
    }));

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
      newProductsCount: (u as { newProductsCount?: number }).newProductsCount ?? 0,
      ambiguousRowsCount: (u as { ambiguousRowsCount?: number }).ambiguousRowsCount ?? 0,
      invalidRows: (u as { invalidRows?: number }).invalidRows ?? 0,
      duplicateSkuRows: (u as { duplicateSkuRows?: number }).duplicateSkuRows ?? 0,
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
      generatedAt: now.toISOString(),
      branchId: branchScope.branchId,
      branchName: branchRow?.name ?? (branchScope.branchId ? null : 'All Branches'),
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
        expiredCount,
        activeAlertsCount,
        pendingDeliveriesCount: pendingDeliveries.length,
      },
      categorySummaries: Array.from(categoryStatsMap.values()),
      subcategoryBreakdown,
      dailyTrend,
      wastageBreakdown,
      productRunwayDays,
      productsNeedingReplenishment: needingReplenishment,
      pendingDeliveries,
      fastMovingProducts,
      slowMovingProducts,
      recentMovements: recentMovements.map((m) => mapStockMovementDto(m, includeCosts)),
      recentUploads: uploadDtos,
      recentProducts,
    };
  },
  branchScope.branchId
  );
}

export async function listInventoryCategoriesAndUnits(
  actor: AuthenticatedRequestUser,
  includeArchived = false
) {
  return runWithRbacContext(actor, async (tx) => {
    const [categories, units] = await Promise.all([
      tx.inventoryCategory.findMany({
        where: includeArchived ? {} : { isActive: true },
        include: {
          parent: { select: { id: true, name: true } },
          _count: { select: { products: true, subcategoryProducts: true } },
        },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      }),
      tx.inventoryUnit.findMany({
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      }),
    ]);

    const mapped: InventoryCategoryDto[] = categories.map((c: any) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description ?? null,
      parentId: c.parentId ?? null,
      parentName: c.parent?.name ?? null,
      groupKind: ((c.groupKind as CategoryGroupKind) ?? 'CUSTOM'),
      isActive: c.isActive ?? true,
      isSystem: c.isSystem ?? false,
      displayOrder: c.displayOrder,
      productCount: (c._count?.products ?? 0) + (c._count?.subcategoryProducts ?? 0),
    }));

    const byParent = new Map<string, InventoryCategoryDto[]>();
    for (const item of mapped) {
      if (item.parentId) {
        const list = byParent.get(item.parentId) ?? [];
        list.push(item);
        byParent.set(item.parentId, list);
      }
    }

    const enrichedCategories = mapped.map((item) => ({
      ...item,
      subcategories: item.parentId ? undefined : (byParent.get(item.id) ?? []),
    }));

    return {
      categories: enrichedCategories,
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
  input: {
    name: string;
    description?: string;
    parentId?: string | null;
    groupKind?: CategoryGroupKind;
  };
  ipAddress?: string;
}) {
  const baseSlug =
    params.input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || `cat-${Date.now()}`;

  return runWithRbacContext(params.actor, async (tx) => {
    let parentGroupKind: CategoryGroupKind = params.input.groupKind ?? 'CUSTOM';
    let slug = baseSlug;

    if (params.input.parentId) {
      const parent = await tx.inventoryCategory.findUnique({
        where: { id: params.input.parentId },
      });
      if (!parent) {
        throw new HttpError(404, 'Parent category not found.', 'CATEGORY_NOT_FOUND');
      }
      parentGroupKind = ((parent as { groupKind?: CategoryGroupKind }).groupKind ?? parentGroupKind);
      slug = `${parent.slug}-${baseSlug}`.slice(0, 64);
    }

    const existing = await tx.inventoryCategory.findUnique({ where: { slug } });
    if (existing) {
      throw new HttpError(409, 'Category or subcategory already exists.', 'DUPLICATE_CATEGORY');
    }

    const count = await tx.inventoryCategory.count();
    const created = await tx.inventoryCategory.create({
      data: {
        slug,
        name: params.input.name.trim(),
        description: params.input.description?.trim() || null,
        parentId: params.input.parentId || null,
        groupKind: parentGroupKind,
        isActive: true,
        isSystem: false,
        displayOrder: count + 1,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_CATEGORY_CREATED',
      entityType: 'InventoryCategory',
      entityId: created.id,
      metadata: { name: created.name, parentId: created.parentId, groupKind: created.groupKind },
      ipAddress: params.ipAddress,
    });

    return created;
  });
}

export async function updateInventoryCategory(params: {
  actor: AuthenticatedRequestUser;
  categoryId: string;
  input: {
    name?: string;
    description?: string | null;
    isActive?: boolean;
    moveProductsToCategoryId?: string;
  };
  ipAddress?: string;
}) {
  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryCategory.findUnique({
      where: { id: params.categoryId },
    });
    if (!existing) {
      throw new HttpError(404, 'Category not found.', 'CATEGORY_NOT_FOUND');
    }

    let movedCount = 0;
    if (params.input.moveProductsToCategoryId) {
      if (params.input.moveProductsToCategoryId === params.categoryId) {
        throw new HttpError(400, 'Please select a different destination category.', 'INVALID_DESTINATION_CATEGORY');
      }
      const target = await tx.inventoryCategory.findUnique({
        where: { id: params.input.moveProductsToCategoryId },
      });
      if (!target) {
        throw new HttpError(404, 'Destination category not found.', 'CATEGORY_NOT_FOUND');
      }

      if (existing.parentId) {
        // Source is a subcategory
        const destCategoryId = target.parentId ?? target.id;
        const destSubcategoryId = target.parentId ? target.id : null;
        const res = await tx.inventoryProduct.updateMany({
          where: { OR: [{ subcategoryId: existing.id }, { categoryId: existing.id }] },
          data: {
            categoryId: destCategoryId,
            subcategoryId: destSubcategoryId,
            subcategory: target.parentId ? target.name : null,
          },
        });
        movedCount = res.count;
      } else {
        // Source is a primary category
        const destCategoryId = target.parentId ?? target.id;
        const destSubcategoryId = target.parentId ? target.id : undefined;
        const res = await tx.inventoryProduct.updateMany({
          where: { categoryId: existing.id },
          data: {
            categoryId: destCategoryId,
            ...(destSubcategoryId !== undefined
              ? { subcategoryId: destSubcategoryId, subcategory: target.name }
              : {}),
          },
        });
        movedCount = res.count;
      }
    }

    const updated = await tx.inventoryCategory.update({
      where: { id: params.categoryId },
      data: {
        ...(params.input.name !== undefined ? { name: params.input.name.trim() } : {}),
        ...(params.input.description !== undefined
          ? { description: params.input.description?.trim() || null }
          : {}),
        ...(params.input.isActive !== undefined ? { isActive: params.input.isActive } : {}),
      },
    });

    if (params.input.name && existing.parentId) {
      await tx.inventoryProduct.updateMany({
        where: { subcategoryId: existing.id },
        data: { subcategory: params.input.name.trim() },
      });
    }

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_CATEGORY_UPDATED',
      entityType: 'InventoryCategory',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        isActive: updated.isActive,
        movedProductsCount: movedCount,
      },
      ipAddress: params.ipAddress,
    });

    return { category: updated, movedProductsCount: movedCount };
  });
}

export async function listAdjustmentReasons(actor: AuthenticatedRequestUser): Promise<AdjustmentReasonDto[]> {
  return runWithRbacContext(actor, async (tx) => {
    const hasReasonModel = typeof (tx as { inventoryAdjustmentReason?: { findMany?: unknown } }).inventoryAdjustmentReason?.findMany === 'function';
    if (!hasReasonModel) {
      return ADJUSTMENT_REASON_OPTIONS.map((r, idx) => ({
        id: r.code,
        code: r.code,
        label: r.label,
        description: r.description,
        defaultDirection: r.defaultDirection,
        requiresExplanation: r.requiresExplanation,
        isSystem: true,
        isActive: true,
        displayOrder: idx + 1,
      }));
    }

    const rows = await tx.inventoryAdjustmentReason.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { label: 'asc' }],
    });

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      label: r.label,
      description: r.description ?? null,
      defaultDirection: (r.defaultDirection as 'INCREASE' | 'DECREASE' | 'ANY') || 'ANY',
      requiresExplanation: r.requiresExplanation,
      isSystem: r.isSystem,
      isActive: r.isActive,
      displayOrder: r.displayOrder,
    }));
  });
}

export async function createAdjustmentReason(params: {
  actor: AuthenticatedRequestUser;
  input: {
    label: string;
    description?: string;
    defaultDirection?: 'INCREASE' | 'DECREASE' | 'ANY';
    requiresExplanation?: boolean;
  };
  ipAddress?: string;
}): Promise<AdjustmentReasonDto> {
  const code =
    params.input.label
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/(^_|_$)/g, '') || `CUSTOM_${Date.now()}`;

  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.inventoryAdjustmentReason.findUnique({ where: { code } });
    if (existing) {
      throw new HttpError(409, 'This adjustment reason already exists.', 'DUPLICATE_REASON');
    }
    const count = await tx.inventoryAdjustmentReason.count();
    const created = await tx.inventoryAdjustmentReason.create({
      data: {
        code,
        label: params.input.label.trim(),
        description: params.input.description?.trim() || null,
        defaultDirection: params.input.defaultDirection ?? 'ANY',
        requiresExplanation: params.input.requiresExplanation ?? false,
        isSystem: false,
        isActive: true,
        displayOrder: count + 1,
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'INVENTORY_REASON_CREATED',
      entityType: 'InventoryAdjustmentReason',
      entityId: created.id,
      metadata: { code: created.code, label: created.label },
      ipAddress: params.ipAddress,
    });

    return {
      id: created.id,
      code: created.code,
      label: created.label,
      description: created.description ?? null,
      defaultDirection: (created.defaultDirection as 'INCREASE' | 'DECREASE' | 'ANY') || 'ANY',
      requiresExplanation: created.requiresExplanation,
      isSystem: created.isSystem,
      isActive: created.isActive,
      displayOrder: created.displayOrder,
    };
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
    branchId?: string;
    search?: string;
    searchMode?: 'exact' | 'starts_with';
    startsWithLetter?: string;
    categoryId?: string;
    subcategoryId?: string;
    groupKind?: string;
    supplierId?: string;
    health?: string;
    active?: 'all' | 'active' | 'archived';
    sort?: string;
  }
) {
  const branchScope = resolveAuthorizedBranchScope(actor, params.branchId);
  const includeCosts = canViewCosts(actor);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 25));
  const cleanSearch = params.search?.trim() ?? '';
  const searchMode = params.searchMode === 'starts_with' ? 'starts_with' : 'exact';
  const exactKey = cleanSearch ? normalizeProductExactMatchKey(cleanSearch) : '';
  const cleanLetter =
    typeof params.startsWithLetter === 'string' && /^[A-Za-z]$/.test(params.startsWithLetter.trim())
      ? params.startsWithLetter.trim().toUpperCase()
      : undefined;

  return runWithRbacContext(
    actor,
    async (tx) => {
      const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
      const allowQty = canViewStockQty(actor, settings?.allowWaiterViewStockQty ?? true);

      const where: Prisma.InventoryProductWhereInput = {};
      if (branchScope.branchId) {
        where.branchId = branchScope.branchId;
      }
      if (params.active === 'archived') {
        where.isActive = false;
      } else if (params.active !== 'all') {
        where.isActive = true;
      }

      const andConditions: Prisma.InventoryProductWhereInput[] = [];
      if (params.categoryId) {
        andConditions.push({
          OR: [
            { categoryId: params.categoryId },
            { subcategoryId: params.categoryId },
            { category: { parentId: params.categoryId } },
          ],
        });
      }
      if (params.subcategoryId) {
        andConditions.push({ subcategoryId: params.subcategoryId });
      }
      if (params.groupKind && ['FOOD_BEVERAGES', 'NON_FOOD', 'CUSTOM'].includes(params.groupKind)) {
        andConditions.push({
          category: { groupKind: params.groupKind as CategoryGroupKind },
        });
      }
      if (params.supplierId) where.primarySupplierId = params.supplierId;

      if (cleanLetter) {
        andConditions.push({
          name: { startsWith: cleanLetter, mode: 'insensitive' },
        });
      }

      const numericMatch = cleanSearch ? /^#?(\d+)$/.exec(cleanSearch) : null;
      if (cleanSearch && exactKey.length > 0) {
        const firstToken = exactKey.split(' ')[0] || exactKey;
        const orClause: Prisma.InventoryProductWhereInput[] =
          searchMode === 'starts_with'
            ? [{ name: { startsWith: firstToken, mode: 'insensitive' } }]
            : [
                { name: { contains: firstToken, mode: 'insensitive' } },
                { sku: { equals: cleanSearch, mode: 'insensitive' } },
              ];
        if (numericMatch) {
          orClause.push({ productNumber: Number(numericMatch[1]) });
        }
        andConditions.push({ OR: orClause });
      }

      if (andConditions.length > 0) {
        where.AND = andConditions;
      }

      const orderBy: Prisma.InventoryProductOrderByWithRelationInput =
        params.sort === 'number'
          ? { productNumber: 'asc' }
          : params.sort === 'sku'
            ? { sku: 'asc' }
            : params.sort === 'stock_asc'
              ? { currentQuantity: 'asc' }
              : params.sort === 'stock_desc'
                ? { currentQuantity: 'desc' }
                : params.sort === 'updated'
                  ? { updatedAt: 'desc' }
                  : { name: 'asc' };

      const needsPostFilter = Boolean(params.health || cleanSearch || cleanLetter);
      const allMatched = await tx.inventoryProduct.findMany({
        where,
        include: PRODUCT_INCLUDE,
        orderBy,
        take: needsPostFilter ? 2000 : pageSize,
        skip: needsPostFilter ? undefined : (page - 1) * pageSize,
      });

      const mapped = allMatched.map((p) =>
        mapInventoryProductDto(p, { includeCosts, includeQuantity: allowQty })
      );

      if (needsPostFilter) {
        const filtered = mapped.filter((m) => {
          if (branchScope.branchId && m.branchId && m.branchId !== branchScope.branchId) {
            return false;
          }
          if (cleanLetter) {
            const firstChar = normalizeProductExactMatchKey(m.name).slice(0, 1).toUpperCase();
            if (firstChar !== cleanLetter) return false;
          }
          if (cleanSearch && exactKey.length > 0) {
            const normalizedName = normalizeProductExactMatchKey(m.name);
            const normalizedSku = normalizeProductExactMatchKey(m.sku);
            if (searchMode === 'starts_with') {
              if (!normalizedName.startsWith(exactKey)) return false;
            } else {
              const isExact =
                normalizedName === exactKey ||
                normalizedSku === exactKey ||
                (Boolean(numericMatch) && m.productNumber === Number(numericMatch![1]));
              if (!isExact) return false;
            }
          }
          if (
            params.health &&
            ['HEALTHY', 'LOW', 'CRITICAL', 'OUT_OF_STOCK'].includes(params.health)
          ) {
            if (m.stockHealth !== params.health) return false;
          }
          return true;
        });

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
    },
    branchScope.branchId
  );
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
    assertRecordBranchAccess(actor, product.branchId, 'Inventory product');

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
          product: { include: { unit: true, category: true, subcategoryRef: true } },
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
    branchId?: string | null;
    name: string;
    sku?: string | null;
    barcode?: string | null;
    description?: string | null;
    categoryId: string;
    subcategoryId?: string | null;
    subcategory?: string | null;
    productType?: string | null;
    isActive?: boolean;
    companyName: string;
    brandName?: string | null;
    variant?: string | null;
    manufacturerRef?: string | null;
    purchaseCost?: number;
    sellingPrice?: number;
    lastPurchasePrice?: number | null;
    taxRatePercent?: number;
    openingQuantity?: number;
    currentQuantity?: number;
    minimumStock?: number;
    criticalStock?: number | null;
    restockTarget?: number | null;
    maximumStock?: number | null;
    reorderQuantity?: number;
    unitId: string;
    primarySupplierId?: string | null;
    storageLocation?: string | null;
    trackBatchExpiry?: boolean;
    initialBatchNumber?: string | null;
    initialInvoiceNumber?: string | null;
    initialPurchaseDate?: string | null;
    initialManufacturingDate?: string | null;
    initialExpiryDate?: string | null;
  };
  ipAddress?: string;
}): Promise<InventoryProductDto> {
  const { input, actor } = params;
  const writeBranchId = resolveWriteBranchId(actor, input.branchId);
  const includeCosts = canViewCosts(actor);
  const resolvedSku = input.sku?.trim() || generateAutoSku();
  const resolvedBrandName = input.brandName?.trim() || input.companyName.trim();

  return runWithRbacContext(
    actor,
    async (tx) => {
      const existingSku = await tx.inventoryProduct.findFirst({
        where: { branchId: writeBranchId, sku: resolvedSku },
      });
      if (existingSku) {
        throw new HttpError(
          409,
          `SKU "${resolvedSku}" already exists in this branch's inventory.`,
          'DUPLICATE_SKU'
        );
      }

    const [unit, category, subcategoryRow, settings] = await Promise.all([
      tx.inventoryUnit.findUnique({ where: { id: input.unitId } }),
      tx.inventoryCategory.findUnique({ where: { id: input.categoryId } }),
      input.subcategoryId
        ? tx.inventoryCategory.findUnique({ where: { id: input.subcategoryId } })
        : Promise.resolve(null),
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
    ]);

    if (!unit) throw new HttpError(404, 'Selected unit does not exist.', 'UNIT_NOT_FOUND');
    if (!category) throw new HttpError(404, 'Selected category does not exist.', 'CATEGORY_NOT_FOUND');
    if (input.subcategoryId && !subcategoryRow) {
      throw new HttpError(404, 'Selected subcategory does not exist.', 'CATEGORY_NOT_FOUND');
    }

    const openingQty = fromMilliUnits(toMilliUnits(input.openingQuantity ?? 0));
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

    const purchaseCost = fromPaise(toPaise(input.purchaseCost ?? 0));
    const sellingPrice = fromPaise(toPaise(input.sellingPrice ?? 0));
    const lastPurchasePrice =
      input.lastPurchasePrice !== undefined && input.lastPurchasePrice !== null
        ? fromPaise(toPaise(input.lastPurchasePrice))
        : purchaseCost;

    const minStock = fromMilliUnits(
      toMilliUnits(input.minimumStock ?? (settings ? toNum(settings.defaultMinimumStock) : 5))
    );
    const critStock = fromMilliUnits(
      toMilliUnits(resolveCriticalThreshold(minStock, input.criticalStock))
    );
    const restockTarget =
      input.restockTarget !== undefined && input.restockTarget !== null
        ? fromMilliUnits(toMilliUnits(input.restockTarget))
        : null;

    const created = await tx.inventoryProduct.create({
      data: {
        branchId: writeBranchId,
        name: input.name.trim(),
        sku: resolvedSku,
        barcode: input.barcode || null,
        description: input.description || null,
        imageUrl: null,
        categoryId: input.categoryId,
        subcategoryId: subcategoryRow?.id ?? null,
        subcategory: subcategoryRow?.name ?? input.subcategory ?? null,
        productType: input.productType || null,
        isActive: input.isActive ?? true,

        companyName: input.companyName.trim(),
        brandName: resolvedBrandName,
        variant: input.variant || null,
        manufacturerRef: input.manufacturerRef || null,

        purchaseCost,
        sellingPrice,
        lastPurchasePrice,
        averagePurchaseCost: purchaseCost,
        taxRatePercent: input.taxRatePercent ?? 0,

        openingQuantity: openingQty,
        currentQuantity: currentQty,
        minimumStock: minStock,
        criticalStock: critStock,
        restockTarget,
        maximumStock:
          input.maximumStock !== undefined && input.maximumStock !== null
            ? fromMilliUnits(toMilliUnits(input.maximumStock))
            : null,
        reorderQuantity: fromMilliUnits(toMilliUnits(input.reorderQuantity ?? 0)),
        unitId: input.unitId,

        primarySupplierId: input.primarySupplierId || null,
        storageLocation: input.storageLocation || null,
        trackBatchExpiry: input.trackBatchExpiry ?? false,
        lastStockUpdatedAt: new Date(),
        createdById: actor.id,
        lastEditedById: actor.id,
      },
      include: PRODUCT_INCLUDE,
    });

    if (currentQty > 0) {
      await tx.inventoryStockMovement.create({
        data: {
          branchId: writeBranchId,
          productId: created.id,
          productNameSnapshot: created.name,
          companyNameSnapshot: created.companyName,
          productNumberSnapshot: created.productNumber ?? 0,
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
          branchId: writeBranchId,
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
      branchId: writeBranchId,
      action: 'INVENTORY_PRODUCT_CREATED',
      entityType: 'InventoryProduct',
      entityId: created.id,
      metadata: {
        branchId: writeBranchId,
        productNumber: created.productNumber,
        companyName: created.companyName,
        name: created.name,
        openingQty: currentQty,
      },
      ipAddress: params.ipAddress,
    });

    return mapInventoryProductDto(created, { includeCosts, includeQuantity: true });
  },
  writeBranchId
  );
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
    assertRecordBranchAccess(actor, existing.branchId, 'Product');

    if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
      throw new HttpError(
        409,
        'This product was modified concurrently. Please refresh before saving metadata.',
        'CONCURRENT_MODIFICATION'
      );
    }

    if (typeof input.sku === 'string' && input.sku !== existing.sku) {
      const dup = await tx.inventoryProduct.findFirst({
        where: { branchId: existing.branchId, sku: input.sku, id: { not: existing.id } },
      });
      if (dup) {
        throw new HttpError(
          409,
          `SKU "${input.sku}" is already used by another product in this branch.`,
          'DUPLICATE_SKU'
        );
      }
    }

    let resolvedSubcategoryName: string | null | undefined;
    if (input.subcategoryId !== undefined) {
      if (input.subcategoryId) {
        const sub = await tx.inventoryCategory.findUnique({
          where: { id: input.subcategoryId as string },
        });
        if (!sub) throw new HttpError(404, 'Selected subcategory does not exist.', 'CATEGORY_NOT_FOUND');
        resolvedSubcategoryName = sub.name;
      } else {
        resolvedSubcategoryName = null;
      }
    }

    const nextMinimum =
      input.minimumStock !== undefined
        ? fromMilliUnits(toMilliUnits(input.minimumStock as number))
        : toNum(existing.minimumStock);
    const nextCritical =
      input.criticalStock !== undefined
        ? fromMilliUnits(
            toMilliUnits(
              resolveCriticalThreshold(
                nextMinimum,
                input.criticalStock as number | null | undefined
              )
            )
          )
        : input.minimumStock !== undefined
          ? fromMilliUnits(toMilliUnits(resolveCriticalThreshold(nextMinimum, null)))
          : undefined;

    // Notice: currentQuantity is intentionally NEVER included in direct product metadata updates
    const updateData: Prisma.InventoryProductUpdateInput = {
      ...(input.name !== undefined ? { name: (input.name as string).trim() } : {}),
      ...(input.sku !== undefined && typeof input.sku === 'string' && input.sku.trim().length > 0
        ? { sku: input.sku.trim() }
        : {}),
      ...(input.barcode !== undefined ? { barcode: (input.barcode as string) || null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) || null } : {}),
      ...(input.categoryId !== undefined ? { category: { connect: { id: input.categoryId as string } } } : {}),
      ...(input.subcategoryId !== undefined
        ? input.subcategoryId
          ? {
              subcategoryRef: { connect: { id: input.subcategoryId as string } },
              subcategory: resolvedSubcategoryName ?? null,
            }
          : {
              subcategoryRef: { disconnect: true },
              subcategory: null,
            }
        : input.subcategory !== undefined
          ? { subcategory: (input.subcategory as string) || null }
          : {}),
      ...(input.productType !== undefined ? { productType: (input.productType as string) || null } : {}),
      ...(input.isActive !== undefined ? { isActive: Boolean(input.isActive) } : {}),
      ...(input.companyName !== undefined
        ? {
            companyName: (input.companyName as string).trim(),
            ...(input.brandName === undefined ? { brandName: (input.companyName as string).trim() } : {}),
          }
        : {}),
      ...(input.brandName !== undefined && input.brandName !== null
        ? { brandName: (input.brandName as string).trim() }
        : {}),
      ...(input.variant !== undefined ? { variant: (input.variant as string) || null } : {}),
      ...(input.manufacturerRef !== undefined ? { manufacturerRef: (input.manufacturerRef as string) || null } : {}),
      ...(input.purchaseCost !== undefined
        ? { purchaseCost: fromPaise(toPaise(input.purchaseCost as number)) }
        : {}),
      ...(input.sellingPrice !== undefined
        ? { sellingPrice: fromPaise(toPaise(input.sellingPrice as number)) }
        : {}),
      ...(input.taxRatePercent !== undefined ? { taxRatePercent: Number(input.taxRatePercent) } : {}),
      ...(input.minimumStock !== undefined ? { minimumStock: nextMinimum } : {}),
      ...(nextCritical !== undefined ? { criticalStock: nextCritical } : {}),
      ...(input.restockTarget !== undefined
        ? {
            restockTarget:
              input.restockTarget === null
                ? null
                : fromMilliUnits(toMilliUnits(input.restockTarget as number)),
          }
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
      metadata: { productNumber: updated.productNumber, name: updated.name, version: updated.version },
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
    assertRecordBranchAccess(params.actor, existing.branchId, 'Product');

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
    isReusableReturn?: boolean;
  };
  ipAddress?: string;
}): Promise<{ product: InventoryProductDto; movement: StockMovementDto }> {
  const { actor, productId, input } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const [current, settings, reasonInfo] = await Promise.all([
      tx.inventoryProduct.findUnique({
        where: { id: productId },
        include: PRODUCT_INCLUDE,
      }),
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
      resolveAdjustmentReasonInfo(tx, input.reasonCode),
    ]);

    if (!current) {
      throw new HttpError(404, 'Inventory product not found.', 'PRODUCT_NOT_FOUND');
    }
    assertRecordBranchAccess(actor, current.branchId, 'Inventory product');
    if (!current.isActive) {
      throw new HttpError(400, 'Cannot adjust stock on an archived product.', 'PRODUCT_ARCHIVED');
    }

    if (current.version !== input.expectedVersion) {
      throw new HttpError(
        409,
        'Another team member updated this item just before your save. Please refresh to see the latest count before reapplying.',
        'CONCURRENT_MODIFICATION',
        { latestQuantity: toNum(current.currentQuantity), latestVersion: current.version }
      );
    }

    if (!current.unit.allowDecimal && !Number.isInteger(input.quantityValue)) {
      throw new HttpError(
        400,
        `Unit "${current.unit.name}" requires whole number quantities.`,
        'DECIMAL_NOT_ALLOWED_FOR_UNIT'
      );
    }

    if (reasonInfo.code === 'NEW_PURCHASE') {
      throw new HttpError(
        400,
        'Creating a purchase record does not increase stock until items are physically delivered. Use Purchase List -> Receive Stock, or select "Stock received".',
        'PURCHASE_REQUIRES_RECEIPT'
      );
    }

    if (reasonInfo.requiresExplanation && (!input.notes || input.notes.trim().length < 3)) {
      throw new HttpError(
        400,
        `Please enter a brief explanation note for "${reasonInfo.label}".`,
        'EXPLANATION_REQUIRED'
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

    if (reasonInfo.code === 'CUSTOMER_RETURN') {
      if (input.isReusableReturn === false) {
        throw new HttpError(
          400,
          'Opened or unusable returns cannot be added back to usable stock. Please record them under Damaged products or Wastage / spoilage.',
          'UNUSABLE_RETURN_CANNOT_RESTOCK'
        );
      }
      if (deltaMilli < 0) {
        throw new HttpError(
          400,
          'Customer returns only add sealed/reusable items back to stock. To remove damaged goods, select Damaged products.',
          'CUSTOMER_RETURN_MUST_INCREASE'
        );
      }
    }

    if (
      ['DAMAGED_PRODUCTS', 'EXPIRED_PRODUCTS', 'WASTAGE', 'INTERNAL_CONSUMPTION'].includes(reasonInfo.code) &&
      deltaMilli > 0
    ) {
      throw new HttpError(
        400,
        `Reason "${reasonInfo.label}" is for stock reductions and cannot increase usable stock.`,
        'DECREASE_ONLY_REASON'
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

    const movementType = reasonInfo.movementTypeFor(deltaMilli, input.mode);

    const movementRow = await tx.inventoryStockMovement.create({
      data: {
        branchId: current.branchId,
        productId,
        productNameSnapshot: current.name,
        companyNameSnapshot: current.companyName,
        productNumberSnapshot: current.productNumber ?? 0,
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
        product: { include: { unit: true, category: true, subcategoryRef: true } },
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
        productNumber: refreshed.productNumber,
        name: refreshed.name,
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
  params: { branchId?: string; status?: string; alertType?: string }
): Promise<StockAlertDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, params.branchId);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const where: Prisma.InventoryAlertWhereInput = {};
      if (branchScope.branchId) {
        where.branchId = branchScope.branchId;
      }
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
          branch: { select: { name: true } },
          product: {
            include: {
              category: true,
              subcategoryRef: true,
              unit: true,
              primarySupplier: true,
            },
          },
          reviewedBy: { select: { email: true } },
        },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }],
        take: 250,
      });

      return alerts.map((a: any) => ({
        id: a.id,
        branchId: a.branchId ?? null,
        branchName: a.branch?.name ?? null,
        productId: a.productId,
        productNumber: a.product.productNumber ?? 0,
        productName: a.product.name,
        companyName: a.product.companyName ?? '',
        productSku: a.product.sku,
        categoryName: a.product.category.name,
        categoryGroupKind: ((a.product.category?.groupKind as CategoryGroupKind) ?? 'CUSTOM'),
        subcategoryName: a.product.subcategoryRef?.name ?? a.product.subcategory ?? null,
        unitAbbreviation: a.product.unit.abbreviation,
        currentQuantity: fromMilliUnits(toMilliUnits(toNum(a.product.currentQuantity))),
        minimumStock: fromMilliUnits(toMilliUnits(toNum(a.product.minimumStock))),
        criticalStock: fromMilliUnits(toMilliUnits(toNum(a.product.criticalStock))),
        restockTarget: a.product.restockTarget !== null && a.product.restockTarget !== undefined ? toNum(a.product.restockTarget) : null,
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
    },
    branchScope.branchId
  );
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
    assertRecordBranchAccess(params.actor, existing.branchId, 'Alert');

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
    branchId?: string;
    page?: number;
    pageSize?: number;
    productId?: string;
    categoryId?: string;
    groupKind?: string;
    reason?: string;
    movementType?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }
) {
  const branchScope = resolveAuthorizedBranchScope(actor, params.branchId);
  const includeCosts = canViewCosts(actor);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, params.pageSize ?? 30));

  return runWithRbacContext(
    actor,
    async (tx) => {
      const where: Prisma.InventoryStockMovementWhereInput = {};
      const andConditions: Prisma.InventoryStockMovementWhereInput[] = [];

      if (branchScope.branchId) where.branchId = branchScope.branchId;
      if (params.productId) where.productId = params.productId;
    if (params.movementType) {
      where.movementType = params.movementType as StockMovementType;
    }
    if (params.reason) {
      andConditions.push({ reason: { contains: params.reason.trim(), mode: 'insensitive' } });
    }
    if (params.categoryId) {
      andConditions.push({
        product: {
          OR: [
            { categoryId: params.categoryId },
            { subcategoryId: params.categoryId },
            { category: { parentId: params.categoryId } },
          ],
        },
      });
    }
    if (params.groupKind && ['FOOD_BEVERAGES', 'NON_FOOD', 'CUSTOM'].includes(params.groupKind)) {
      andConditions.push({
        product: { category: { groupKind: params.groupKind as CategoryGroupKind } },
      });
    }
    if (params.search && params.search.trim().length > 0) {
      const q = params.search.trim();
      andConditions.push({
        OR: [
          { reason: { contains: q, mode: 'insensitive' } },
          { employeeEmail: { contains: q, mode: 'insensitive' } },
          { productNameSnapshot: { contains: q, mode: 'insensitive' } },
          { companyNameSnapshot: { contains: q, mode: 'insensitive' } },
          { product: { name: { contains: q, mode: 'insensitive' } } },
          { product: { companyName: { contains: q, mode: 'insensitive' } } },
          { product: { sku: { contains: q, mode: 'insensitive' } } },
        ],
      });
    }
    if (andConditions.length > 0) {
      where.AND = andConditions;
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
          product: { include: { unit: true, category: true, subcategoryRef: true } },
          branch: { select: { name: true } },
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
  },
  branchScope.branchId
  );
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
