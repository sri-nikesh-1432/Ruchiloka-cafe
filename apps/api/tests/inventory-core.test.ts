import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffStatus, UserRole } from '@prisma/client';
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

function makeTokenHash(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function mockStaffWithPerms(token: string, perms: string[], isSuperAdmin = false) {
  const hash = makeTokenHash(token);
  prismaMock.client.session.findUnique.mockImplementation(async ({ where }: { where: { tokenHash: string } }) => {
    if (where.tokenHash !== hash) return null;
    return {
      id: 'sess-staff',
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: 'user-staff-1',
        email: 'staff@example.com',
        name: 'Team Member',
        phone: null,
        role: isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
        isActive: true,
        avatarUrl: null,
        emailVerified: true,
        createdAt: new Date(),
      },
    };
  });
  prismaMock.client.staffMember.findUnique.mockResolvedValue({
    id: 'sm-1',
    userId: 'user-staff-1',
    roleId: 'role-1',
    fullName: 'Team Member',
    email: 'staff@example.com',
    status: StaffStatus.ACTIVE,
    role: {
      id: 'role-1',
      slug: isSuperAdmin ? 'owner' : 'inventory_staff',
      name: isSuperAdmin ? 'Owner' : 'Inventory Staff',
      isSuperAdmin,
      permissions: perms.map((key) => ({ permission: { key } })),
    },
    overrides: [],
  });
}

const SAMPLE_SITAFAL = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  branchId: '00000000-0000-4000-8000-000000000101',
  branch: { id: '00000000-0000-4000-8000-000000000101', slug: 'kukatpally', name: 'Ruchiloka Café — Kukatpally' },
  name: 'Sitafal Delight',
  sku: 'RLK-DES-001',
  barcode: null,
  description: 'Artisanal custard apple delight',
  imageUrl: '/images/gallery/custard-apple-delight.jpg',
  categoryId: 'cat-1',
  category: { id: 'cat-1', slug: 'desserts-delights', name: 'Desserts & Delights' },
  unitId: 'unit-1',
  unit: { id: 'unit-1', code: 'pieces', name: 'Pieces', abbreviation: 'pcs', allowDecimal: false },
  primarySupplierId: null,
  primarySupplier: null,
  batches: [],
  subcategory: null,
  productType: 'Signature Dessert',
  isActive: true,
  companyName: 'Ruchiloka Artisanal Kitchen',
  brandName: 'Ruchiloka Housemade',
  variant: null,
  manufacturerRef: null,
  purchaseCost: 85.0,
  sellingPrice: 165.0,
  lastPurchasePrice: 85.0,
  averagePurchaseCost: 85.0,
  taxRatePercent: 5.0,
  openingQuantity: 10,
  currentQuantity: 10,
  minimumStock: 5,
  criticalStock: 2,
  maximumStock: null,
  reorderQuantity: 12,
  storageLocation: 'Chiller A1',
  trackBatchExpiry: false,
  version: 3,
  lastStockUpdatedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('Inventory Management, Manual Concurrency Control, Cost Redaction & Bulk Uploads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('redacts purchase cost fields when user lacks inventory.cost.view', async () => {
    const app = createApp();
    mockStaffWithPerms('inv-token', ['inventory.view', 'inventory.adjust'], false);

    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([SAMPLE_SITAFAL]);
    prismaMock.client.inventoryProduct.count.mockResolvedValueOnce(1);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products',
      cookies: ['ruchiloka_session=inv-token'],
    });

    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].name).toBe('Sitafal Delight');
    expect(res.body.data.items[0].sellingPrice).toBe(165);
    expect(res.body.data.items[0].purchaseCost).toBeNull();
    expect(res.body.data.items[0].averagePurchaseCost).toBeNull();
    expect(res.body.data.items[0].inventoryValuation).toBeNull();
  });

  it('performs atomic manual +1 adjustment and rejects stale optimistic version lock (409)', async () => {
    const app = createApp();
    mockStaffWithPerms('inv-token', ['inventory.view', 'inventory.adjust'], false);

    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_SITAFAL);
    prismaMock.client.inventoryProduct.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.client.inventoryStockMovement.create.mockResolvedValueOnce({
      id: 'mov-1',
      productId: SAMPLE_SITAFAL.id,
      movementType: 'MANUAL_INCREASE',
      previousQuantity: 10,
      quantityChange: 1,
      finalQuantity: 11,
      unitCostAtTime: 85,
      reason: 'Stock received',
      notes: 'Evening restock',
      uploadId: null,
      purchaseId: null,
      employeeId: 'user-staff-1',
      employeeEmail: 'staff@example.com',
      createdAt: new Date(),
      product: SAMPLE_SITAFAL,
      employee: { name: 'Team Member' },
    });
    prismaMock.client.inventoryProduct.findUniqueOrThrow.mockResolvedValueOnce({
      ...SAMPLE_SITAFAL,
      currentQuantity: 11,
      version: 4,
    });
    prismaMock.client.inventoryAlert.updateMany.mockResolvedValue({ count: 0 });

    const okRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_SITAFAL.id}/adjust`,
      cookies: ['ruchiloka_session=inv-token'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 1,
        expectedVersion: 3,
        reasonCode: 'STOCK_RECEIVED',
        notes: 'Evening restock',
      },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.product.currentQuantity).toBe(11);
    expect(okRes.body.data.movement.previousQuantity).toBe(10);
    expect(okRes.body.data.movement.quantityChange).toBe(1);
    expect(okRes.body.data.movement.finalQuantity).toBe(11);

    // Concurrent stale version conflict returns 409
    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce({
      ...SAMPLE_SITAFAL,
      currentQuantity: 11,
      version: 4,
    });
    prismaMock.client.inventoryProduct.updateMany.mockResolvedValueOnce({ count: 0 });

    const conflictRes = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_SITAFAL.id}/adjust`,
      cookies: ['ruchiloka_session=inv-token'],
      body: {
        mode: 'DECREMENT',
        quantityValue: 2,
        expectedVersion: 3,
        reasonCode: 'MANUAL_CORRECTION',
      },
    });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.code).toBe('CONCURRENT_MODIFICATION');
  });

  it('blocks negative resulting stock during manual decrement or exact replacement', async () => {
    const app = createApp();
    mockStaffWithPerms('inv-token', ['inventory.view', 'inventory.adjust'], false);

    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce(SAMPLE_SITAFAL);
    const res = await invokeApp(app, {
      method: 'POST',
      path: `/api/v1/admin/inventory/products/${SAMPLE_SITAFAL.id}/adjust`,
      cookies: ['ruchiloka_session=inv-token'],
      body: {
        mode: 'DECREMENT',
        quantityValue: 15,
        expectedVersion: 3,
        reasonCode: 'DAMAGED_PRODUCTS',
      },
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('NEGATIVE_STOCK_FORBIDDEN');
  });

  it('rejects duplicate SKU product creation with 409', async () => {
    const app = createApp();
    mockStaffWithPerms('owner-token', ['inventory.view', 'inventory.create'], true);

    prismaMock.client.inventoryProduct.findFirst.mockResolvedValueOnce(SAMPLE_SITAFAL);
    const res = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/inventory/products',
      cookies: ['ruchiloka_session=owner-token'],
      body: {
        name: 'Another Sitafal',
        sku: 'RLK-DES-001',
        categoryId: '11111111-1111-4111-8111-111111111111',
        companyName: 'Ruchiloka',
        brandName: 'Ruchiloka',
        purchaseCost: 50,
        sellingPrice: 120,
        openingQuantity: 5,
        unitId: '22222222-2222-4222-8222-222222222222',
      },
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_SKU');
  });

  it('blocks stock valuation report for staff without inventory.cost.view', async () => {
    const app = createApp();
    mockStaffWithPerms('rep-token', ['inventory.reports.view'], false);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/reports?type=stock_valuation',
      cookies: ['ruchiloka_session=rep-token'],
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('MISSING_PERMISSION');
  });
});
