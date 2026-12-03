import crypto from 'node:crypto';
import {
  Prisma,
  PurchaseStatus,
  StockMovementType,
} from '@prisma/client';
import {
  computeStockHealth,
  computeValuationInr,
  fromMilliUnits,
  fromPaise,
  hasPermission,
  sumMoneyInr,
  toMilliUnits,
  toPaise,
  type PurchaseDto,
  type SupplierDto,
} from '@ruchiloka/shared';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import { syncAlertsForProduct, toNum } from './inventory.helpers';

function canViewCosts(actor: AuthenticatedRequestUser): boolean {
  return Boolean(actor.staff?.isSuperAdmin || hasPermission(actor.staff?.permissions, 'inventory.cost.view'));
}

export async function listInventorySuppliers(actor: AuthenticatedRequestUser): Promise<SupplierDto[]> {
  return runWithRbacContext(actor, async (tx) => {
    const suppliers = await tx.inventorySupplier.findMany({
      include: { _count: { select: { products: true, purchases: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });

    return suppliers.map((s) => ({
      id: s.id,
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
  });
}

export async function createInventorySupplier(params: {
  actor: AuthenticatedRequestUser;
  input: {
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
  return runWithRbacContext(params.actor, async (tx) => {
    const created = await tx.inventorySupplier.create({
      data: {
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
      action: 'INVENTORY_SUPPLIER_CREATED',
      entityType: 'InventorySupplier',
      entityId: created.id,
      metadata: { name: created.name, company: created.company },
      ipAddress: params.ipAddress,
    });

    return {
      id: created.id,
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
  });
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

function mapPurchaseDto(
  row: {
    id: string;
    purchaseNumber: string;
    supplierId: string;
    invoiceNumber: string | null;
    purchaseDate: Date;
    status: PurchaseStatus;
    totalAmount: unknown;
    notes: string | null;
    createdAt: Date;
    receivedAt: Date | null;
    supplier: { name: string; company: string };
    createdBy: { email: string };
    receivedBy: { email: string } | null;
    items: Array<{
      id: string;
      productId: string;
      quantity: unknown;
      unitCost: unknown;
      lineTotal: unknown;
      batchNumber: string | null;
      manufacturingDate: Date | null;
      expiryDate: Date | null;
      product: { name: string; sku: string; unit: { abbreviation: string } };
    }>;
  },
  includeCosts: boolean
): PurchaseDto {
  return {
    id: row.id,
    purchaseNumber: row.purchaseNumber,
    supplierId: row.supplierId,
    supplierName: row.supplier.name,
    supplierCompany: row.supplier.company,
    invoiceNumber: row.invoiceNumber,
    purchaseDate: row.purchaseDate.toISOString().slice(0, 10),
    status: row.status,
    totalAmount: includeCosts ? fromPaise(toPaise(toNum(row.totalAmount))) : null,
    notes: row.notes,
    createdByEmail: row.createdBy.email,
    receivedByEmail: row.receivedBy?.email ?? null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.product.name,
      productSku: item.product.sku,
      unitAbbreviation: item.product.unit.abbreviation,
      quantity: fromMilliUnits(toMilliUnits(toNum(item.quantity))),
      unitCost: includeCosts ? fromPaise(toPaise(toNum(item.unitCost))) : null,
      lineTotal: includeCosts ? fromPaise(toPaise(toNum(item.lineTotal))) : null,
      batchNumber: item.batchNumber,
      manufacturingDate: item.manufacturingDate?.toISOString().slice(0, 10) ?? null,
      expiryDate: item.expiryDate?.toISOString().slice(0, 10) ?? null,
    })),
  };
}

async function applyReceivedPurchaseToStock(
  tx: Prisma.TransactionClient,
  purchaseId: string,
  actor: AuthenticatedRequestUser
) {
  const purchase = await tx.inventoryPurchase.findUniqueOrThrow({
    where: { id: purchaseId },
    include: {
      items: {
        include: { product: { include: { unit: true } } },
      },
    },
  });

  const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
  const expiryWarningDays = settings?.expiryWarningDays ?? 14;

  for (const item of purchase.items) {
    const product = await tx.inventoryProduct.findUniqueOrThrow({
      where: { id: item.productId },
      include: { unit: true },
    });

    const prevQty = toNum(product.currentQuantity);
    const recvQty = toNum(item.quantity);
    const prevMilli = toMilliUnits(prevQty);
    const recvMilli = toMilliUnits(recvQty);
    const nextMilli = prevMilli + recvMilli;
    const finalQty = fromMilliUnits(nextMilli);

    const prevAvgPaise = BigInt(toPaise(toNum(product.averagePurchaseCost)));
    const recvCostPaise = BigInt(toPaise(toNum(item.unitCost)));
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
        productId: product.id,
        supplierId: purchase.supplierId,
        purchaseId: purchase.id,
        batchNumber: item.batchNumber,
        invoiceNumber: purchase.invoiceNumber,
        purchaseDate: purchase.purchaseDate,
        manufacturingDate: item.manufacturingDate,
        expiryDate: item.expiryDate,
        quantityReceived: recvQty,
        quantityRemaining: recvQty,
        unitCost: fromPaise(Number(recvCostPaise)),
      },
    });

    await tx.inventoryStockMovement.create({
      data: {
        productId: product.id,
        movementType: StockMovementType.PURCHASE_RECEIVED,
        previousQuantity: prevQty,
        quantityChange: recvQty,
        finalQuantity: finalQty,
        unitCostAtTime: fromPaise(Number(recvCostPaise)),
        reason: `Purchase goods receipt (${purchase.purchaseNumber})`,
        notes: purchase.invoiceNumber ? `Invoice #${purchase.invoiceNumber}` : null,
        purchaseId: purchase.id,
        employeeId: actor.id,
        employeeEmail: actor.email,
      },
    });

    await syncAlertsForProduct(tx, updatedProduct, product.unit.abbreviation, expiryWarningDays);
  }
}

export async function listInventoryPurchases(actor: AuthenticatedRequestUser): Promise<PurchaseDto[]> {
  const includeCosts = canViewCosts(actor);
  return runWithRbacContext(actor, async (tx) => {
    const rows = await tx.inventoryPurchase.findMany({
      include: {
        supplier: true,
        createdBy: { select: { email: true } },
        receivedBy: { select: { email: true } },
        items: {
          include: {
            product: { include: { unit: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 80,
    });
    return rows.map((r) => mapPurchaseDto(r, includeCosts));
  });
}

export async function createInventoryPurchase(params: {
  actor: AuthenticatedRequestUser;
  input: {
    supplierId: string;
    invoiceNumber?: string;
    purchaseDate: string;
    status: 'DRAFT' | 'RECEIVED';
    notes?: string;
    items: Array<{
      productId: string;
      quantity: number;
      unitCost: number;
      batchNumber?: string;
      manufacturingDate?: string;
      expiryDate?: string;
    }>;
  };
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const { actor, input } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const supplier = await tx.inventorySupplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) {
      throw new HttpError(404, 'Selected supplier not found.', 'SUPPLIER_NOT_FOUND');
    }

    const lineTotals: number[] = [];
    const preparedItems = input.items.map((item) => {
      const qty = fromMilliUnits(toMilliUnits(item.quantity));
      const unitCost = fromPaise(toPaise(item.unitCost));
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
      };
    });

    const totalAmount = sumMoneyInr(lineTotals);
    const purchaseNumber = `PUR-${input.purchaseDate.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await tx.inventoryPurchase.create({
      data: {
        purchaseNumber,
        supplierId: supplier.id,
        invoiceNumber: input.invoiceNumber?.trim() || null,
        purchaseDate: new Date(`${input.purchaseDate}T00:00:00.000Z`),
        status: input.status === 'RECEIVED' ? PurchaseStatus.RECEIVED : PurchaseStatus.DRAFT,
        totalAmount,
        notes: input.notes?.trim() || null,
        createdById: actor.id,
        receivedById: input.status === 'RECEIVED' ? actor.id : null,
        receivedAt: input.status === 'RECEIVED' ? new Date() : null,
        items: { create: preparedItems },
      },
      include: {
        supplier: true,
        createdBy: { select: { email: true } },
        receivedBy: { select: { email: true } },
        items: { include: { product: { include: { unit: true } } } },
      },
    });

    if (input.status === 'RECEIVED') {
      await applyReceivedPurchaseToStock(tx, created.id, actor);
    }

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action:
        input.status === 'RECEIVED'
          ? 'INVENTORY_PURCHASE_RECEIVED'
          : 'INVENTORY_PURCHASE_DRAFT_CREATED',
      entityType: 'InventoryPurchase',
      entityId: created.id,
      metadata: { purchaseNumber: created.purchaseNumber, itemCount: created.items.length },
      ipAddress: params.ipAddress,
    });

    return mapPurchaseDto(created, includeCosts);
  });
}

export async function confirmPurchaseReceipt(params: {
  actor: AuthenticatedRequestUser;
  purchaseId: string;
  ipAddress?: string;
}): Promise<PurchaseDto> {
  const { actor, purchaseId } = params;
  const includeCosts = canViewCosts(actor);

  return runWithRbacContext(actor, async (tx) => {
    const existing = await tx.inventoryPurchase.findUnique({ where: { id: purchaseId } });
    if (!existing) {
      throw new HttpError(404, 'Purchase order not found.', 'PURCHASE_NOT_FOUND');
    }
    if (existing.status !== PurchaseStatus.DRAFT) {
      throw new HttpError(
        409,
        `Purchase is already marked ${existing.status.toLowerCase()}.`,
        'PURCHASE_ALREADY_PROCESSED'
      );
    }

    await tx.inventoryPurchase.update({
      where: { id: purchaseId },
      data: {
        status: PurchaseStatus.RECEIVED,
        receivedById: actor.id,
        receivedAt: new Date(),
      },
    });

    await applyReceivedPurchaseToStock(tx, purchaseId, actor);

    const refreshed = await tx.inventoryPurchase.findUniqueOrThrow({
      where: { id: purchaseId },
      include: {
        supplier: true,
        createdBy: { select: { email: true } },
        receivedBy: { select: { email: true } },
        items: { include: { product: { include: { unit: true } } } },
      },
    });

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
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
  fromDate?: string;
  toDate?: string;
}): Promise<InventoryReportPayload> {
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
        where: { isActive: true },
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
        where: dateFilter ? { purchaseDate: dateFilter } : undefined,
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
          supplier: `${p.supplier.name} (${p.supplier.company})`,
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
      where: dateFilter ? { createdAt: dateFilter } : undefined,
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
  });
}

export async function exportInventoryReportFile(params: {
  actor: AuthenticatedRequestUser;
  reportType: InventoryReportType;
  format: 'xlsx' | 'csv';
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
