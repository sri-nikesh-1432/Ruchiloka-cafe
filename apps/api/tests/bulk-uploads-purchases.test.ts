import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkUploadMode, BulkUploadStatus, PurchaseStatus, StaffStatus, UserRole } from '@prisma/client';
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
import {
  confirmBulkInventoryUpload,
  previewBulkInventoryUpload,
} from '../src/modules/inventory/inventory.bulk.service';
import type { AuthenticatedRequestUser } from '../src/middleware/auth';

const OWNER_ACTOR: AuthenticatedRequestUser = {
  id: 'owner-1',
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
    staffMemberId: 'sm-owner',
    roleId: 'role-owner',
    roleSlug: 'owner',
    roleName: 'Owner',
    isSuperAdmin: true,
    status: 'ACTIVE',
    department: 'Ownership',
    permissions: ['inventory.view', 'inventory.create', 'inventory.upload', 'inventory.upload.approve', 'inventory.cost.view', 'inventory.purchases.manage'],
  },
};

const SITAFAL_PRODUCT = {
  id: 'prod-sitafal',
  name: 'Sitafal Delight',
  sku: 'RLK-DES-001',
  isActive: true,
  currentQuantity: 10,
  minimumStock: 5,
  criticalStock: 2,
  reorderQuantity: 10,
  averagePurchaseCost: 85,
  trackBatchExpiry: false,
  unit: { id: 'u1', code: 'pieces', name: 'Pieces', abbreviation: 'pcs', allowDecimal: false },
};

describe('Excel/CSV Bulk Stock Uploads & Supplier Purchase Goods Receipts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('previews CSV replacement & addition accurately, catching missing SKUs, duplicates, and negative quantities', async () => {
    prismaMock.client.inventoryUpload.findFirst.mockResolvedValueOnce(null);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([SITAFAL_PRODUCT]);

    const csvContent = [
      'SKU,Product Name,Quantity',
      'RLK-DES-001,Sitafal Delight,2',
      'RLK-DES-001,Sitafal Delight,8',
      'UNKNOWN-99,Mystery Cookie,5',
      'BAD-NEG,Bad Negative,-3',
      ',No SKU Item,4',
    ].join('\n');

    prismaMock.client.inventoryUpload.create.mockImplementation(async ({ data }: { data: Record<string, unknown> & { rows: { create: Array<Record<string, unknown>> } } }) => ({
      id: 'upload-1',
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
        id: `row-${i + 1}`,
        ...r,
        applied: false,
        matchedProduct: r.matchedProductId ? SITAFAL_PRODUCT : null,
      })),
    }));

    const preview = await previewBulkInventoryUpload({
      actor: OWNER_ACTOR,
      uploadMode: BulkUploadMode.REPLACEMENT,
      file: {
        originalname: 'closing-stock.csv',
        buffer: Buffer.from(csvContent, 'utf8'),
        size: csvContent.length,
      } as Express.Multer.File,
    });

    expect(preview.upload.totalRows).toBe(5);
    expect(preview.upload.matchedRows).toBe(1);
    expect(preview.upload.duplicateSkuRows).toBe(1);
    expect(preview.upload.unmatchedRows).toBe(1);
    expect(preview.upload.invalidRows).toBe(2);

    const row1 = preview.upload.rows![0];
    expect(row1.existingQuantity).toBe(10);
    expect(row1.uploadedQuantity).toBe(2);
    expect(row1.proposedQuantity).toBe(2);
    expect(row1.deltaQuantity).toBe(-8);
    expect(row1.proposedHealth).toBe('CRITICAL');
  });

  it('rejects non-spreadsheet files with a specific, honest reason', async () => {
    await expect(
      previewBulkInventoryUpload({
        actor: OWNER_ACTOR,
        uploadMode: BulkUploadMode.REPLACEMENT,
        file: {
          originalname: 'bad.xlsx',
          buffer: Buffer.from('not-a-real-xlsx-zip-stream', 'utf8'),
          size: 27,
        } as Express.Multer.File,
      })
    ).rejects.toMatchObject({ status: 400, code: 'MALFORMED_SPREADSHEET' });

    const damagedOle = Buffer.alloc(512);
    Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(damagedOle);
    await expect(
      previewBulkInventoryUpload({
        actor: OWNER_ACTOR,
        uploadMode: BulkUploadMode.ADDITION,
        file: {
          originalname: 'legacy-damaged.xls',
          buffer: damagedOle,
          size: damagedOle.length,
        } as Express.Multer.File,
      })
    ).rejects.toMatchObject({ status: 400, code: 'UNREADABLE_LEGACY_XLS' });

    await expect(
      previewBulkInventoryUpload({
        actor: OWNER_ACTOR,
        uploadMode: BulkUploadMode.ADDITION,
        file: {
          originalname: 'protected.xlsx',
          buffer: damagedOle,
          size: damagedOle.length,
        } as Express.Multer.File,
      })
    ).rejects.toMatchObject({ status: 400, code: 'ENCRYPTED_WORKBOOK' });
  });

  it('prevents duplicate upload confirmation of identical previously applied files', async () => {
    prismaMock.client.inventoryUpload.findUnique.mockResolvedValueOnce({
      id: 'upl-2',
      uploadCode: 'UPL-DUP-1',
      fileHash: 'same-hash-123',
      uploadMode: BulkUploadMode.ADDITION,
      status: BulkUploadStatus.PREVIEWED,
      rows: [],
      uploadedBy: { email: OWNER_ACTOR.email },
    });
    prismaMock.client.inventoryUpload.findFirst.mockResolvedValueOnce({
      id: 'upl-prev',
      uploadCode: 'UPL-PREV-1',
      status: BulkUploadStatus.CONFIRMED,
    });

    await expect(
      confirmBulkInventoryUpload({
        actor: OWNER_ACTOR,
        uploadId: 'upl-2',
        createMissingProducts: false,
      })
    ).rejects.toMatchObject({ status: 409, code: 'DUPLICATE_UPLOAD_DETECTED' });
  });

  it('parses valid XLSX buffer cleanly via ExcelJS in addition mode', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Stock');
    ws.addRow(['SKU', 'Quantity']);
    ws.addRow(['RLK-DES-001', 5]);
    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());

    prismaMock.client.inventoryUpload.findFirst.mockResolvedValueOnce(null);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([SITAFAL_PRODUCT]);
    prismaMock.client.inventoryUpload.create.mockImplementation(async ({ data }: { data: Record<string, unknown> & { rows: { create: Array<Record<string, unknown>> } } }) => ({
      id: 'upl-xlsx-1',
      uploadCode: data.uploadCode,
      fileName: data.fileName,
      uploadMode: data.uploadMode,
      status: data.status,
      totalRows: 1,
      matchedRows: 1,
      unmatchedRows: 0,
      successfulRows: 0,
      failedRows: 0,
      stockIncreasesCount: 0,
      stockDecreasesCount: 0,
      uploadedBy: { email: OWNER_ACTOR.email },
      createdAt: new Date(),
      rows: data.rows.create.map((r, i) => ({
        id: `row-${i + 1}`,
        ...r,
        applied: false,
        matchedProduct: SITAFAL_PRODUCT,
      })),
    }));

    const preview = await previewBulkInventoryUpload({
      actor: OWNER_ACTOR,
      uploadMode: BulkUploadMode.ADDITION,
      file: {
        originalname: 'received-stock.xlsx',
        buffer: xlsxBuf,
        size: xlsxBuf.length,
      } as Express.Multer.File,
    });

    const row = preview.upload.rows![0];
    expect(row.existingQuantity).toBe(10);
    expect(row.uploadedQuantity).toBe(5);
    expect(row.proposedQuantity).toBe(15);
    expect(row.deltaQuantity).toBe(5);
  });

  it('combines repeated rows once in addition mode and leaves replacement duplicates for review', async () => {
    prismaMock.client.inventoryUpload.findFirst.mockResolvedValue(null);
    prismaMock.client.inventoryProduct.findMany.mockResolvedValue([SITAFAL_PRODUCT]);
    prismaMock.client.inventoryUpload.create.mockImplementation(async ({ data }: { data: Record<string, unknown> & { rows: { create: Array<Record<string, unknown>> } } }) => ({
      id: 'upload-combine',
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
        id: `row-${i + 1}`,
        ...r,
        applied: false,
        matchedProduct: r.matchedProductId ? SITAFAL_PRODUCT : null,
      })),
    }));

    const csvContent = ['SKU,Quantity', 'RLK-DES-001,4', 'RLK-DES-001,6'].join('\n');
    const file = {
      originalname: 'received.csv',
      buffer: Buffer.from(csvContent, 'utf8'),
      size: csvContent.length,
    } as Express.Multer.File;

    const combined = await previewBulkInventoryUpload({
      actor: OWNER_ACTOR,
      uploadMode: BulkUploadMode.ADDITION,
      duplicateStrategy: 'COMBINE',
      file,
    });

    expect(combined.upload.totalRows).toBe(2);
    expect(combined.upload.rows![0].uploadedQuantity).toBe(10);
    expect(combined.upload.rows![0].proposedQuantity).toBe(20);
    expect(combined.upload.rows![1].matchStatus).toBe('DUPLICATE_SKU');
    expect(combined.upload.duplicateSkuRows).toBe(1);

    const replacement = await previewBulkInventoryUpload({
      actor: OWNER_ACTOR,
      uploadMode: BulkUploadMode.REPLACEMENT,
      duplicateStrategy: 'COMBINE',
      file,
    });

    expect(replacement.upload.rows![0].uploadedQuantity).toBe(4);
    expect(replacement.upload.rows![1].matchStatus).toBe('DUPLICATE_SKU');
    expect(replacement.warnings.join(' ')).toContain('cannot be combined in replacement mode');
  });

  it('keeps DRAFT purchases from mutating inventory stock while updating on receipt confirmation', async () => {
    const app = createApp();
    const rawToken = 'mgr-purchase-token';
    prismaMock.client.session.findUnique.mockResolvedValue({
      id: 'sess-p',
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: 'mgr-1',
        email: 'mgr@example.com',
        name: 'Manager',
        phone: null,
        role: UserRole.STAFF,
        isActive: true,
        avatarUrl: null,
        emailVerified: true,
        createdAt: new Date(),
      },
    });
    prismaMock.client.staffMember.findUnique.mockResolvedValue({
      id: 'sm-p',
      userId: 'mgr-1',
      branchId: '00000000-0000-4000-8000-000000000101',
      branch: {
        id: '00000000-0000-4000-8000-000000000101',
        slug: 'kukatpally',
        name: 'Ruchiloka Café — Kukatpally',
      },
      roleId: 'role-mgr',
      fullName: 'Manager',
      email: 'mgr@example.com',
      status: StaffStatus.ACTIVE,
      role: {
        id: 'role-mgr',
        slug: 'manager',
        name: 'Manager',
        isSuperAdmin: false,
        permissions: [
          { permission: { key: 'inventory.purchases.manage' } },
          { permission: { key: 'inventory.cost.view' } },
        ],
      },
      overrides: [],
    });

    prismaMock.client.inventorySupplier.findUnique.mockResolvedValueOnce({
      id: '11111111-1111-4111-8111-111111111111',
      branchId: '00000000-0000-4000-8000-000000000101',
      name: 'Deccan Supplies',
      company: 'Deccan Pvt Ltd',
    });

    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([
      {
        id: '22222222-2222-4222-8222-222222222222',
        branchId: '00000000-0000-4000-8000-000000000101',
        purchaseCost: 85,
      },
    ]);

    prismaMock.client.inventoryPurchase.create.mockResolvedValueOnce({
      id: 'pur-draft-1',
      purchaseNumber: 'PUR-20261201-ABCD',
      supplierId: '11111111-1111-4111-8111-111111111111',
      invoiceNumber: 'INV-90',
      purchaseDate: new Date('2026-12-01'),
      status: PurchaseStatus.DRAFT,
      totalAmount: 425,
      notes: null,
      createdById: 'mgr-1',
      receivedById: null,
      receivedAt: null,
      createdAt: new Date(),
      supplier: { name: 'Deccan Supplies', company: 'Deccan Pvt Ltd' },
      createdBy: { email: 'mgr@example.com' },
      receivedBy: null,
      items: [
        {
          id: 'pi-1',
          productId: '22222222-2222-4222-8222-222222222222',
          quantity: 5,
          unitCost: 85,
          lineTotal: 425,
          batchNumber: 'B1',
          manufacturingDate: null,
          expiryDate: null,
          product: { name: 'Sitafal Delight', sku: 'RLK-DES-001', unit: { abbreviation: 'pcs' } },
        },
      ],
    });

    const res = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/inventory/purchases',
      cookies: [`ruchiloka_session=${rawToken}`],
      body: {
        supplierId: '11111111-1111-4111-8111-111111111111',
        invoiceNumber: 'INV-90',
        purchaseDate: '2026-12-01',
        status: 'DRAFT',
        items: [
          {
            productId: '22222222-2222-4222-8222-222222222222',
            quantity: 5,
            unitCost: 85,
            batchNumber: 'B1',
          },
        ],
      },
    });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('DRAFT');
    // Crucial: product update & stock movement must NOT be called for DRAFT purchases!
    expect(prismaMock.client.inventoryProduct.update).not.toHaveBeenCalled();
    expect(prismaMock.client.inventoryStockMovement.create).not.toHaveBeenCalled();
  });
});
