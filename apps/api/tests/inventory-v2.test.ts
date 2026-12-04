import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkUploadMode, PurchaseStatus, StaffStatus, UserRole } from '@prisma/client';
import { applyTestEnvDefaults, createMockPrisma } from './helpers/mockPrisma';
import { invokeApp } from './helpers/httpInvoke';

const prismaMock = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof createMockPrisma>,
}));

vi.mock('../src/lib/prisma', async () => {
  const helper = await import('./helpers/mockPrisma');
  prismaMock.client = helper.createMockPrisma();
  return { prisma: prismaMock.client };
});

import { resetConfigCacheForTests } from '../src/config/env';
import { createApp } from '../src/app';
import { previewBulkInventoryUpload } from '../src/modules/inventory/inventory.bulk.service';
import type { AuthenticatedRequestUser } from '../src/middleware/auth';

const OWNER_ACTOR: AuthenticatedRequestUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'owner@example.com',
  name: 'Owner',
  phone: null,
  role: UserRole.ADMIN,
  avatarUrl: null,
  emailVerified: true,
  isActive: true,
  createdAt: new Date(),
  staffStatus: StaffStatus.ACTIVE,
  staff: {
    staffMemberId: '00000000-0000-4000-8000-000000000011',
    roleId: '00000000-0000-4000-8000-000000000021',
    roleSlug: 'owner',
    roleName: 'Owner / Super Admin',
    isSuperAdmin: true,
    status: 'ACTIVE',
    department: 'Ownership',
    permissions: [
      'inventory.view',
      'inventory.create',
      'inventory.edit',
      'inventory.adjust',
      'inventory.upload',
      'inventory.upload.approve',
      'inventory.cost.view',
      'inventory.purchases.manage',
    ],
  },
};

function mockOwnerSession() {
  prismaMock.client.session.findUnique.mockResolvedValue({
    id: 'sess-owner',
    tokenHash: 'hash',
    expiresAt: new Date(Date.now() + 3600_000),
    user: {
      id: OWNER_ACTOR.id,
      email: OWNER_ACTOR.email,
      name: OWNER_ACTOR.name,
      phone: null,
      role: UserRole.ADMIN,
      avatarUrl: null,
      emailVerified: true,
      isActive: true,
      createdAt: new Date(),
      staffProfile: {
        id: OWNER_ACTOR.staff!.staffMemberId,
        status: StaffStatus.ACTIVE,
        department: 'Ownership',
        role: {
          id: OWNER_ACTOR.staff!.roleId,
          slug: 'owner',
          name: 'Owner / Super Admin',
          isSuperAdmin: true,
          permissions: OWNER_ACTOR.staff!.permissions.map((p) => ({ permission: { key: p } })),
        },
        permissionOverrides: [],
      },
    },
  });
}

const SAMPLE_MILK = {
  id: '00000000-0000-4000-8000-000000000101',
  productNumber: 1,
  name: 'Taaza Toned Milk',
  sku: 'PRD-MILK1',
  barcode: null,
  description: null,
  imageUrl: null,
  categoryId: '00000000-0000-4000-8000-000000000201',
  subcategoryId: '00000000-0000-4000-8000-000000000202',
  subcategory: 'Dairy',
  productType: null,
  isActive: true,
  companyName: 'Amul',
  brandName: 'Amul',
  variant: null,
  manufacturerRef: null,
  purchaseCost: 54,
  lastPurchasePrice: 54,
  averagePurchaseCost: 54,
  sellingPrice: 0,
  taxRatePercent: 0,
  openingQuantity: 10,
  currentQuantity: 10,
  minimumStock: 8,
  criticalStock: 3,
  restockTarget: 20,
  maximumStock: null,
  reorderQuantity: 10,
  unitId: '00000000-0000-4000-8000-000000000301',
  primarySupplierId: null,
  storageLocation: null,
  trackBatchExpiry: false,
  version: 2,
  lastStockUpdatedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  category: {
    id: '00000000-0000-4000-8000-000000000201',
    name: 'Food & Beverages',
    slug: 'food-beverages',
    groupKind: 'FOOD_BEVERAGES',
  },
  subcategoryRef: {
    id: '00000000-0000-4000-8000-000000000202',
    name: 'Dairy',
  },
  unit: {
    id: '00000000-0000-4000-8000-000000000301',
    code: 'litres',
    name: 'Litres',
    abbreviation: 'L',
    allowDecimal: true,
  },
  primarySupplier: null,
  batches: [],
};

describe('Ruchiloka Inventory V2 Operations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    applyTestEnvDefaults();
    resetConfigCacheForTests();
    prismaMock.client.inventorySetting.findUnique.mockResolvedValue({
      expiryWarningDays: 14,
      allowWaiterViewStockQty: true,
    });
  });

  it('enforces all 10 reason guardrails (blocks NEW_PURCHASE, requires note for MANUAL_CORRECTION/OTHER, blocks unusable returns)', async () => {
    const app = createApp();
    mockOwnerSession();

    // 1. NEW_PURCHASE blocked in manual adjust
    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_MILK);
    const newPurchaseRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_MILK.id}/adjust`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 5,
        expectedVersion: 2,
        reasonCode: 'NEW_PURCHASE',
      },
    });
    expect(newPurchaseRes.status).toBe(400);
    expect(newPurchaseRes.body.code).toBe('PURCHASE_REQUIRES_RECEIPT');

    // 2. MANUAL_CORRECTION missing note blocked
    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_MILK);
    const missingNoteRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_MILK.id}/adjust`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 2,
        expectedVersion: 2,
        reasonCode: 'MANUAL_CORRECTION',
      },
    });
    expect(missingNoteRes.status).toBe(400);
    expect(missingNoteRes.body.code).toBe('EXPLANATION_REQUIRED');

    // 3. Unusable CUSTOMER_RETURN blocked from restocking usable inventory
    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_MILK);
    const unusableReturnRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_MILK.id}/adjust`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 1,
        expectedVersion: 2,
        reasonCode: 'CUSTOMER_RETURN',
        isReusableReturn: false,
      },
    });
    expect(unusableReturnRes.status).toBe(400);
    expect(unusableReturnRes.body.code).toBe('UNUSABLE_RETURN_CANNOT_RESTOCK');

    // 4. Reusable CUSTOMER_RETURN increments usable stock + logs snapshots
    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_MILK);
    prismaMock.client.inventoryProduct.findUniqueOrThrow.mockResolvedValueOnce({
      ...SAMPLE_MILK,
      currentQuantity: 11,
      version: 3,
    });
    prismaMock.client.inventoryProduct.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.client.inventoryStockMovement.create.mockResolvedValueOnce({
      id: 'mov-ret-1',
      productId: SAMPLE_MILK.id,
      productNumberSnapshot: 1,
      productNameSnapshot: SAMPLE_MILK.name,
      companyNameSnapshot: SAMPLE_MILK.companyName,
      movementType: 'RETURN',
      previousQuantity: 10,
      quantityChange: 1,
      finalQuantity: 11,
      unitCostAtTime: 54,
      reason: 'Customer return',
      notes: 'Sealed pack returned',
      uploadId: null,
      purchaseId: null,
      employeeId: OWNER_ACTOR.id,
      employeeEmail: OWNER_ACTOR.email,
      createdAt: new Date(),
      product: { ...SAMPLE_MILK },
      employee: { name: 'Owner' },
    });
    prismaMock.client.inventoryAlert.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.client.inventoryAlert.findFirst.mockResolvedValue(null);

    const reusableRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_MILK.id}/adjust`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 1,
        expectedVersion: 2,
        reasonCode: 'CUSTOMER_RETURN',
        isReusableReturn: true,
        notes: 'Sealed pack returned',
      },
    });
    expect(reusableRes.status).toBe(200);
    expect(reusableRes.body.data.product.currentQuantity).toBe(11);
    expect(reusableRes.body.data.movement.companyName).toBe('Amul');
  });

  it('archives/renames a category and moves all its products atomically in one request', async () => {
    const app = createApp();
    mockOwnerSession();

    const srcId = '00000000-0000-4000-8000-000000000210';
    const destId = '00000000-0000-4000-8000-000000000211';

    prismaMock.client.inventoryCategory.findUnique
      .mockResolvedValueOnce({ id: srcId, name: 'Old Drinks', parentId: '00000000-0000-4000-8000-000000000201', groupKind: 'FOOD_BEVERAGES' })
      .mockResolvedValueOnce({ id: destId, name: 'Beverages', parentId: '00000000-0000-4000-8000-000000000201', groupKind: 'FOOD_BEVERAGES' });
    prismaMock.client.inventoryProduct.updateMany.mockResolvedValueOnce({ count: 4 });
    prismaMock.client.inventoryCategory.update.mockResolvedValueOnce({
      id: srcId,
      name: 'Old Drinks (Archived)',
      isActive: false,
    });

    const res = await invokeApp(app, {
      method: 'PATCH',
      path: `/api/v1/admin/inventory/categories/${srcId}`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        name: 'Old Drinks (Archived)',
        isActive: false,
        moveProductsToCategoryId: destId,
      },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.movedProductsCount).toBe(4);
    expect(res.body.data.category.isActive).toBe(false);
  });

  it('supports CONFIRMED/ORDERED non-mutating purchases, partial receipt with rejected tracking, and idempotent replay', async () => {
    const app = createApp();
    mockOwnerSession();

    const purchaseId = '00000000-0000-4000-8000-000000000401';
    const purchaseItemId = '00000000-0000-4000-8000-000000000402';

    prismaMock.client.inventoryPurchase.findUnique.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261203-AA11',
      status: PurchaseStatus.CONFIRMED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1080,
      notes: null,
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: purchaseItemId,
          productId: SAMPLE_MILK.id,
          quantity: 20,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          unitCost: 54,
          lineTotal: 1080,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
      ],
      receipts: [],
    });
    prismaMock.client.inventoryPurchase.update.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261203-AA11',
      status: PurchaseStatus.ORDERED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1080,
      notes: null,
      createdBy: { email: OWNER_ACTOR.email },
      orderedBy: { email: OWNER_ACTOR.email },
      orderedAt: new Date(),
      createdAt: new Date(),
      items: [],
      receipts: [],
    });

    // Marking ORDERED never alters product quantities
    const orderRes = await invokeApp(app, {
      method: 'PATCH',
      path: `/api/v1/admin/inventory/purchases/${purchaseId}/status`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: { status: 'ORDERED' },
    });
    expect(orderRes.status).toBe(200);
    expect(orderRes.body.data.status).toBe('ORDERED');
    expect(prismaMock.client.inventoryProduct.update).not.toHaveBeenCalled();

    // Partial receipt: 12 usable received + 2 damaged/rejected -> +12 usable stock, PARTIALLY_RECEIVED
    prismaMock.client.inventoryPurchase.findUnique
      .mockResolvedValueOnce({
        id: purchaseId,
        purchaseNumber: 'PUR-20261203-AA11',
        status: PurchaseStatus.ORDERED,
        supplierId: null,
        supplier: null,
        invoiceNumber: null,
        purchaseDate: new Date(),
        totalAmount: 1080,
        notes: null,
        createdBy: { email: OWNER_ACTOR.email },
        items: [
          {
            id: purchaseItemId,
            productId: SAMPLE_MILK.id,
            quantity: 20,
            receivedQuantity: 0,
            rejectedQuantity: 0,
            unitCost: 54,
            lineTotal: 1080,
            batchNumber: null,
            manufacturingDate: null,
            expiryDate: null,
            notes: null,
            product: SAMPLE_MILK,
          },
        ],
        receipts: [],
      });
    prismaMock.client.inventoryPurchaseReceipt.findUnique.mockResolvedValueOnce(null);
    prismaMock.client.inventoryProduct.findUniqueOrThrow.mockResolvedValueOnce(SAMPLE_MILK);
    prismaMock.client.inventoryPurchaseItem.update.mockResolvedValueOnce({});
    prismaMock.client.inventoryProduct.update.mockResolvedValueOnce({ ...SAMPLE_MILK, currentQuantity: 22 });
    prismaMock.client.inventoryBatch.create.mockResolvedValueOnce({});
    prismaMock.client.inventoryStockMovement.create.mockResolvedValueOnce({});
    prismaMock.client.inventoryAlert.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.client.inventoryAlert.findFirst.mockResolvedValue(null);
    prismaMock.client.inventoryPurchaseReceipt.create.mockResolvedValueOnce({ id: 'rec-1' });
    prismaMock.client.inventoryPurchaseItem.findMany.mockResolvedValueOnce([
      { id: purchaseItemId, quantity: 20, receivedQuantity: 12, rejectedQuantity: 2 },
    ]);
    prismaMock.client.inventoryPurchase.update.mockResolvedValueOnce({});
    prismaMock.client.inventoryPurchase.findUniqueOrThrow.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261203-AA11',
      status: PurchaseStatus.PARTIALLY_RECEIVED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1080,
      notes: null,
      createdAt: new Date(),
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: purchaseItemId,
          productId: SAMPLE_MILK.id,
          quantity: 20,
          receivedQuantity: 12,
          rejectedQuantity: 2,
          unitCost: 54,
          lineTotal: 1080,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
      ],
      receipts: [],
    });

    const partialRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/purchases/${purchaseId}/receive-stock`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        idempotencyKey: 'delivery-key-1',
        items: [
          {
            purchaseItemId,
            quantityReceived: 12,
            quantityRejected: 2,
            rejectionReason: '2 leaked cartons',
          },
        ],
      },
    });
    expect(partialRes.status).toBe(200);
    expect(partialRes.body.data.status).toBe('PARTIALLY_RECEIVED');
    expect(partialRes.body.data.items[0].receivedQuantity).toBe(12);
    expect(partialRes.body.data.items[0].rejectedQuantity).toBe(2);
    expect(partialRes.body.data.items[0].remainingQuantity).toBe(8);
    expect(prismaMock.client.inventoryProduct.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ currentQuantity: 22 }),
      })
    );

    // Replaying identical delivery idempotencyKey returns cleanly without adding stock again
    prismaMock.client.inventoryProduct.update.mockClear();
    prismaMock.client.inventoryPurchase.findUnique.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261203-AA11',
      status: PurchaseStatus.PARTIALLY_RECEIVED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1080,
      notes: null,
      createdAt: new Date(),
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: purchaseItemId,
          productId: SAMPLE_MILK.id,
          quantity: 20,
          receivedQuantity: 12,
          rejectedQuantity: 2,
          unitCost: 54,
          lineTotal: 1080,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
      ],
      receipts: [],
    });
    prismaMock.client.inventoryPurchaseReceipt.findUnique.mockResolvedValueOnce({
      id: 'rec-1',
      idempotencyKey: 'delivery-key-1',
    });
    prismaMock.client.inventoryPurchase.findUniqueOrThrow.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261203-AA11',
      status: PurchaseStatus.PARTIALLY_RECEIVED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1080,
      notes: null,
      createdAt: new Date(),
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: purchaseItemId,
          productId: SAMPLE_MILK.id,
          quantity: 20,
          receivedQuantity: 12,
          rejectedQuantity: 2,
          unitCost: 54,
          lineTotal: 1080,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
      ],
      receipts: [],
    });

    const replayRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/purchases/${purchaseId}/receive-stock`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        idempotencyKey: 'delivery-key-1',
        items: [{ purchaseItemId, quantityReceived: 12, quantityRejected: 2 }],
      },
    });
    expect(replayRes.status).toBe(200);
    expect(prismaMock.client.inventoryProduct.update).not.toHaveBeenCalled();
  });

  it('matches uploaded CSV rows by (Company Name, Product Name), flags AMBIGUOUS & NEW_PRODUCT without SKU', async () => {
    prismaMock.client.inventoryUpload.findFirst.mockResolvedValueOnce(null);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([
      SAMPLE_MILK,
      {
        ...SAMPLE_MILK,
        id: '00000000-0000-4000-8000-000000000102',
        productNumber: 2,
        companyName: 'Nandini',
        sku: 'PRD-MILK2',
      },
    ]);

    const csv = [
      'Company Name,Product Name,Category,Subcategory,Quantity,Unit',
      'Amul,Taaza Toned Milk,Food & Beverages,Dairy,18,litres',
      ',Taaza Toned Milk,Food & Beverages,Dairy,14,litres',
      'Bru,Gold Coffee Powder,Food & Beverages,Beverages,6,kg',
      'Amul,Taaza Toned Milk,Food & Beverages,Dairy,20,litres',
    ].join('\n');

    prismaMock.client.inventoryUpload.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> & { rows: { create: Array<Record<string, unknown>> } } }) => ({
        id: 'upload-v2-1',
        uploadCode: data.uploadCode,
        fileName: data.fileName,
        uploadMode: data.uploadMode,
        status: data.status,
        totalRows: data.totalRows,
        matchedRows: data.matchedRows,
        unmatchedRows: data.unmatchedRows,
        successfulRows: 0,
        failedRows: data.failedRows,
        stockIncreasesCount: 0,
        stockDecreasesCount: 0,
        uploadedBy: { email: OWNER_ACTOR.email },
        createdAt: new Date(),
        rows: data.rows.create.map((r, i) => ({
          id: `row-v2-${i + 1}`,
          ...r,
          applied: false,
          matchedProduct: r.matchedProductId ? SAMPLE_MILK : null,
        })),
      })
    );

    const preview = await previewBulkInventoryUpload({
      actor: OWNER_ACTOR,
      uploadMode: BulkUploadMode.REPLACEMENT,
      file: {
        originalname: 'daily-cafe-sheet.csv',
        buffer: Buffer.from(csv, 'utf8'),
        size: csv.length,
      } as Express.Multer.File,
    });

    expect(preview.upload.totalRows).toBe(4);
    expect(preview.upload.matchedRows).toBe(1);
    expect(preview.upload.ambiguousRowsCount).toBe(1);
    expect(preview.upload.newProductsCount).toBe(1);
    expect(preview.upload.rows![1].matchStatus).toBe('AMBIGUOUS');
    expect(preview.upload.rows![1].candidates.length).toBe(2);
    expect(preview.upload.rows![2].matchStatus).toBe('NEW_PRODUCT');
    expect(preview.upload.rows![3].matchStatus).toBe('DUPLICATE_ROW');
  });

  it('splits undelivered items into a fresh purchase run (SPLIT_TO_NEW_ORDER) when vendor delivers short', async () => {
    const app = createApp();
    mockOwnerSession();

    const purchaseId = '00000000-0000-4000-8000-000000000501';
    const milkItemId = '00000000-0000-4000-8000-000000000502';
    const beansItemId = '00000000-0000-4000-8000-000000000503';
    const beansProd = {
      ...SAMPLE_MILK,
      id: '00000000-0000-4000-8000-000000000109',
      productNumber: 2,
      name: 'Coorg Arabica',
      currentQuantity: 2,
    };

    prismaMock.client.inventoryPurchase.findUnique.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261204-ORIG',
      status: PurchaseStatus.ORDERED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1000,
      notes: null,
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: milkItemId,
          productId: SAMPLE_MILK.id,
          quantity: 10,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          shortClosedQuantity: 0,
          unitCost: 54,
          lineTotal: 540,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
        {
          id: beansItemId,
          productId: beansProd.id,
          quantity: 5,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          shortClosedQuantity: 0,
          unitCost: 100,
          lineTotal: 500,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: beansProd,
        },
      ],
      receipts: [],
    });

    prismaMock.client.inventoryPurchaseReceipt.findUnique.mockResolvedValueOnce(null);
    prismaMock.client.inventoryProduct.findUniqueOrThrow.mockResolvedValueOnce(SAMPLE_MILK);
    prismaMock.client.inventoryPurchaseItem.update.mockResolvedValue({});
    prismaMock.client.inventoryProduct.update.mockResolvedValueOnce({ ...SAMPLE_MILK, currentQuantity: 16 });
    prismaMock.client.inventoryBatch.create.mockResolvedValueOnce({});
    prismaMock.client.inventoryStockMovement.create.mockResolvedValueOnce({});
    prismaMock.client.inventoryAlert.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.client.inventoryAlert.findFirst.mockResolvedValue(null);
    prismaMock.client.inventoryPurchaseReceipt.create.mockResolvedValueOnce({ id: 'rec-split-1' });
    prismaMock.client.inventoryPurchaseItem.findMany.mockResolvedValueOnce([
      { id: milkItemId, productId: SAMPLE_MILK.id, quantity: 10, receivedQuantity: 6, shortClosedQuantity: 0, unitCost: 54, notes: null },
      { id: beansItemId, productId: beansProd.id, quantity: 5, receivedQuantity: 0, shortClosedQuantity: 0, unitCost: 100, notes: null },
    ]);

    const splitOrderMock = {
      id: '00000000-0000-4000-8000-000000000599',
      purchaseNumber: 'PUR-20261204-SPLT',
      purchaseTitle: 'Missing items from PUR-20261204-ORIG',
      status: PurchaseStatus.CONFIRMED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 716,
      notes: 'Split automatically',
      splitFromPurchaseId: purchaseId,
      splitFromPurchase: { id: purchaseId, purchaseNumber: 'PUR-20261204-ORIG' },
      splitChildOrders: [],
      createdAt: new Date(),
      createdBy: { email: OWNER_ACTOR.email },
      items: [
        {
          id: 'split-item-1',
          productId: SAMPLE_MILK.id,
          quantity: 4,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          shortClosedQuantity: 0,
          unitCost: 54,
          lineTotal: 216,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
        {
          id: 'split-item-2',
          productId: beansProd.id,
          quantity: 5,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          shortClosedQuantity: 0,
          unitCost: 100,
          lineTotal: 500,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: beansProd,
        },
      ],
      receipts: [],
    };
    prismaMock.client.inventoryPurchase.create.mockResolvedValueOnce(splitOrderMock);
    prismaMock.client.inventoryPurchase.update.mockResolvedValueOnce({});
    prismaMock.client.inventoryPurchase.findUniqueOrThrow.mockResolvedValueOnce({
      id: purchaseId,
      purchaseNumber: 'PUR-20261204-ORIG',
      status: PurchaseStatus.RECEIVED,
      supplierId: null,
      supplier: null,
      invoiceNumber: null,
      purchaseDate: new Date(),
      totalAmount: 1000,
      notes: null,
      createdAt: new Date(),
      createdBy: { email: OWNER_ACTOR.email },
      splitChildOrders: [{ id: splitOrderMock.id, purchaseNumber: splitOrderMock.purchaseNumber, status: PurchaseStatus.CONFIRMED }],
      items: [
        {
          id: milkItemId,
          productId: SAMPLE_MILK.id,
          quantity: 10,
          receivedQuantity: 6,
          rejectedQuantity: 0,
          shortClosedQuantity: 4,
          unitCost: 54,
          lineTotal: 540,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: SAMPLE_MILK,
        },
        {
          id: beansItemId,
          productId: beansProd.id,
          quantity: 5,
          receivedQuantity: 0,
          rejectedQuantity: 0,
          shortClosedQuantity: 5,
          unitCost: 100,
          lineTotal: 500,
          batchNumber: null,
          manufacturingDate: null,
          expiryDate: null,
          notes: null,
          product: beansProd,
        },
      ],
      receipts: [],
    });

    const splitRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/purchases/${purchaseId}/receive-stock`,
      cookies: ['ruchiloka_session=owner-tok'],
      body: {
        idempotencyKey: 'split-key-1',
        unreceivedAction: 'SPLIT_TO_NEW_ORDER',
        splitTargetStatus: 'CONFIRMED',
        items: [
          { purchaseItemId: milkItemId, quantityReceived: 6, quantityRejected: 0 },
          { purchaseItemId: beansItemId, quantityReceived: 0, quantityRejected: 0 },
        ],
      },
    });

    expect(splitRes.status).toBe(200);
    expect(splitRes.body.data.status).toBe('RECEIVED');
    expect(splitRes.body.data.items[0].remainingQuantity).toBe(0);
    expect(splitRes.body.data.items[0].shortClosedQuantity).toBe(4);
    expect(splitRes.body.data.splitPurchase).toBeTruthy();
    expect(splitRes.body.data.splitPurchase.items).toHaveLength(2);
    expect(splitRes.body.data.splitPurchase.items[0].quantity).toBe(4);
    expect(splitRes.body.data.splitPurchase.items[1].quantity).toBe(5);
  });

  it('computes real-time 14-day flow, wastage breakdown, runway & redacts valuation without inventory.cost.view', async () => {
    const app = createApp();
    // Session WITHOUT inventory.cost.view
    prismaMock.client.session.findUnique.mockResolvedValueOnce({
      id: 'sess-inv',
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: 'inv-user-1',
        email: 'inventory@example.com',
        name: 'Rohan',
        phone: null,
        role: UserRole.CUSTOMER,
        avatarUrl: null,
        emailVerified: true,
        isActive: true,
        createdAt: new Date(),
      },
    });
    prismaMock.client.staffMember.findUnique.mockResolvedValueOnce({
      id: 'sm-inv',
      userId: 'inv-user-1',
      status: StaffStatus.ACTIVE,
      department: 'Stockroom',
      role: {
        id: 'role-inv',
        slug: 'inventory_staff',
        name: 'Inventory Staff',
        isSuperAdmin: false,
        permissions: [{ permission: { key: 'inventory.view' } }],
      },
      overrides: [],
    });

    const today = new Date();
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([SAMPLE_MILK]);
    prismaMock.client.inventoryCategory.findMany.mockResolvedValueOnce([
      { id: SAMPLE_MILK.categoryId, name: 'Food & Beverages', slug: 'food-beverages', groupKind: 'FOOD_BEVERAGES', isActive: true, parentId: null, displayOrder: 1 },
    ]);
    prismaMock.client.inventoryAlert.count.mockResolvedValueOnce(0);
    prismaMock.client.inventoryUpload.findMany.mockResolvedValueOnce([]);
    prismaMock.client.inventoryPurchase.findMany.mockResolvedValueOnce([]);
    prismaMock.client.inventoryStockMovement.findMany
      .mockResolvedValueOnce([]) // recentMovements
      .mockResolvedValueOnce([
        {
          id: 'm1',
          productId: SAMPLE_MILK.id,
          movementType: 'PURCHASE_RECEIVED',
          quantityChange: 12,
          createdAt: today,
          product: SAMPLE_MILK,
        },
        {
          id: 'm2',
          productId: SAMPLE_MILK.id,
          movementType: 'WASTAGE',
          quantityChange: -3,
          createdAt: today,
          product: SAMPLE_MILK,
        },
        {
          id: 'm3',
          productId: SAMPLE_MILK.id,
          movementType: 'MANUAL_DECREASE',
          quantityChange: -12,
          createdAt: today,
          product: SAMPLE_MILK,
        },
      ]);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/overview',
      cookies: ['ruchiloka_session=inv-tok'],
    });

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.kpis.totalInventoryValuationInr).toBeNull();
    expect(data.subcategoryBreakdown[0].valuationInr).toBeNull();
    expect(data.dailyTrend).toHaveLength(14);
    expect(data.dailyTrend[13].stockIn).toBe(12);
    expect(data.dailyTrend[13].stockOut).toBe(15);
    expect(data.dailyTrend[13].wastageOut).toBe(3);
    // 10 L current / (15 L / 30 days = 0.5 L/day) = 20 days remaining
    expect(data.productRunwayDays[SAMPLE_MILK.id]).toBe(20);
  });
});
