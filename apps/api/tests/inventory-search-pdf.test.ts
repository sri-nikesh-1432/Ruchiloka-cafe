import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffStatus, UserRole } from '@prisma/client';
import {
  KUKATPALLY_BRANCH_ID,
  MIYAPUR_BRANCH_ID,
  PRIMARY_CATEGORY_TREE,
} from '@ruchiloka/shared';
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

function makeProductRow(id: string, name: string, branchId = KUKATPALLY_BRANCH_ID, num = 1) {
  return {
    id,
    branchId,
    branch: {
      id: branchId,
      slug: branchId === MIYAPUR_BRANCH_ID ? 'miyapur' : 'kukatpally',
      name: branchId === MIYAPUR_BRANCH_ID ? 'Ruchiloka Café — Miyapur' : 'Ruchiloka Café — Kukatpally',
    },
    productNumber: num,
    name,
    sku: `SKU-${num}`,
    barcode: null,
    description: null,
    categoryId: 'cat-food',
    category: {
      id: 'cat-food',
      name: 'Food & Beverages',
      slug: 'food-beverages',
      groupKind: 'FOOD_BEVERAGES',
    },
    subcategoryId: null,
    subcategoryRef: null,
    subcategory: 'Dairy',
    restockTarget: 20,
    productType: 'Dairy',
    isActive: true,
    companyName: 'Ruchiloka Dairy',
    brandName: 'Ruchiloka Dairy',
    variant: null,
    manufacturerRef: null,
    purchaseCost: 60,
    lastPurchasePrice: 60,
    averagePurchaseCost: 60,
    sellingPrice: 0,
    taxRatePercent: 0,
    openingQuantity: 10,
    currentQuantity: 10,
    minimumStock: 5,
    criticalStock: 2,
    maximumStock: null,
    reorderQuantity: 10,
    unitId: 'u-litres',
    unit: { id: 'u-litres', code: 'litres', name: 'Litres', abbreviation: 'L', allowDecimal: true },
    primarySupplierId: null,
    primarySupplier: null,
    storageLocation: 'Chiller 1',
    trackBatchExpiry: false,
    batches: [],
    version: 1,
    lastStockUpdatedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function mockStaff(token: string, perms: string[], isSuperAdmin = false, branchId = KUKATPALLY_BRANCH_ID) {
  prismaMock.client.session.findUnique.mockResolvedValue({
    id: `sess-${token}`,
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 3600_000),
    user: {
      id: '11111111-0000-4000-8000-000000000001',
      email: 'staff@ruchiloka.in',
      name: 'Staff Tester',
      phone: null,
      role: isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
      isActive: true,
      emailVerified: true,
    },
  });
  prismaMock.client.staffMember.findUnique.mockResolvedValue({
    id: 'staff-1',
    userId: '11111111-0000-4000-8000-000000000001',
    branchId: isSuperAdmin ? null : branchId,
    branch: isSuperAdmin
      ? null
      : { id: branchId, slug: 'kukatpally', name: 'Ruchiloka Café — Kukatpally' },
    status: StaffStatus.ACTIVE,
    role: {
      id: 'role-1',
      slug: isSuperAdmin ? 'owner' : 'manager',
      name: isSuperAdmin ? 'Owner' : 'Manager',
      isSuperAdmin,
      permissions: perms.map((key) => ({ permission: { key } })),
    },
    overrides: [],
  });
}

const DAIRY_PRODUCTS = [
  makeProductRow('p-1', 'Milk', KUKATPALLY_BRANCH_ID, 1),
  makeProductRow('p-2', 'Cow Milk', KUKATPALLY_BRANCH_ID, 2),
  makeProductRow('p-3', 'Milkshake', KUKATPALLY_BRANCH_ID, 3),
  makeProductRow('p-4', 'Milk Powder', KUKATPALLY_BRANCH_ID, 4),
  makeProductRow('p-5', 'Almond Milk', KUKATPALLY_BRANCH_ID, 5),
];

describe('Phase 2: Cleaning Terminology, Exact Name Search, Starts-With, A-Z & PDF Export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('uses "Cleaning & Housekeeping" everywhere in canonical category tree (never "Non-Food")', () => {
    const cleaningCat = PRIMARY_CATEGORY_TREE.find((c) => c.groupKind === 'NON_FOOD');
    expect(cleaningCat?.name).toBe('Cleaning & Housekeeping');
  });

  it('returns ONLY exact product "Milk" by default (excludes Cow Milk, Milkshake, Milk Powder, Almond Milk)', async () => {
    const app = createApp();
    mockStaff('mgr-token', ['inventory.view']);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce(DAIRY_PRODUCTS);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products?search=%20Milk%20',
      cookies: ['ruchiloka_session=mgr-token'],
    });

    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.items[0].name).toBe('Milk');
  });

  it('supports optional "starts_with" search mode for prefix matching ("Mi" -> Milk, Milkshake, Milk Powder)', async () => {
    const app = createApp();
    mockStaff('mgr-token', ['inventory.view']);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce(DAIRY_PRODUCTS);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products?search=Mi&searchMode=starts_with',
      cookies: ['ruchiloka_session=mgr-token'],
    });

    expect(res.status).toBe(200);
    const names = res.body.data.items.map((p: { name: string }) => p.name);
    expect(names).toEqual(['Milk', 'Milkshake', 'Milk Powder']);
  });

  it('supports A-Z single-letter filter cleanly', async () => {
    const app = createApp();
    mockStaff('mgr-token', ['inventory.view']);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce(DAIRY_PRODUCTS);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products?startsWithLetter=A',
      cookies: ['ruchiloka_session=mgr-token'],
    });

    expect(res.status).toBe(200);
    expect(res.body.data.items.map((p: { name: string }) => p.name)).toEqual(['Almond Milk']);
  });

  it('exports valid formatted PDF buffer scoped cleanly to authorized branch (including empty filter state)', async () => {
    const app = createApp();
    mockStaff('mgr-token', ['inventory.view'], false, KUKATPALLY_BRANCH_ID);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([DAIRY_PRODUCTS[0]]);
    prismaMock.client.branch.findUnique.mockResolvedValueOnce({
      id: KUKATPALLY_BRANCH_ID,
      name: 'Ruchiloka Café — Kukatpally',
      locationLabel: 'Vivekananda Nagar, Kukatpally',
      address: 'Plot 174',
    });

    const pdfRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products/pdf',
      cookies: ['ruchiloka_session=mgr-token'],
    });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.rawBody.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Empty-state PDF should also return a valid PDF
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([]);
    prismaMock.client.branch.findUnique.mockResolvedValueOnce({
      id: KUKATPALLY_BRANCH_ID,
      name: 'Ruchiloka Café — Kukatpally',
      locationLabel: 'Vivekananda Nagar, Kukatpally',
      address: 'Plot 174',
    });
    const emptyPdfRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products/pdf?search=NoSuchProduct',
      cookies: ['ruchiloka_session=mgr-token'],
    });
    expect(emptyPdfRes.status).toBe(200);
    expect(emptyPdfRes.rawBody.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Cross-branch PDF attempt must reject with 403
    const forbiddenPdf = await invokeApp(app, {
      method: 'GET',
      path: `/api/v1/admin/inventory/products/pdf?branchId=${MIYAPUR_BRANCH_ID}`,
      cookies: ['ruchiloka_session=mgr-token'],
    });
    expect(forbiddenPdf.status).toBe(403);
  });
});
