import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  BulkUploadConfirmSchema,
  BulkUploadModeSchema,
  CreateAdjustmentReasonSchema,
  CreateInventoryCategorySchema,
  CreateInventoryProductSchema,
  CreateInventoryUnitSchema,
  CreatePurchaseSchema,
  CreateSupplierSchema,
  InventoryImportDuplicateStrategySchema,
  ManualStockAdjustmentSchema,
  ReceivePurchaseStockSchema,
  ReviewAlertSchema,
  UpdateInventoryCategorySchema,
  UpdateInventoryProductSchema,
  UpdateInventorySettingsSchema,
  UpdatePurchaseStatusSchema,
  UpdateSupplierSchema,
} from '@ruchiloka/shared';
import { asyncHandler, HttpError } from '../../lib/errors';
import { requirePermission, requireStaffAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import {
  confirmBulkInventoryUpload,
  exportBulkUploadReportBuffer,
  generateBulkTemplateBuffer,
  inspectBulkInventoryWorkbook,
  listBulkUploadHistory,
  previewBulkInventoryUpload,
} from './inventory.bulk.service';
import {
  adjustProductStock,
  archiveOrRestoreProduct,
  createAdjustmentReason,
  createInventoryCategory,
  createInventoryProduct,
  createInventoryUnit,
  getInventoryOverview,
  getInventoryProductDetail,
  getInventorySettingsRecord,
  listAdjustmentReasons,
  listInventoryCategoriesAndUnits,
  listInventoryProducts,
  listStockAlerts,
  listStockMovements,
  markStockAlertReviewed,
  updateInventoryCategory,
  updateInventoryProductMetadata,
  updateInventorySettingsRecord,
} from './inventory.service';
import { generateInventoryCatalogPdf } from './inventory.pdf';
import {
  confirmPurchaseReceipt,
  createInventoryPurchase,
  createInventorySupplier,
  exportInventoryReportFile,
  exportPurchaseListFile,
  generateInventoryReportData,
  getPurchaseListSuggestions,
  listInventoryPurchases,
  listInventorySuppliers,
  receivePurchaseStock,
  updateInventorySupplier,
  updatePurchaseStatus,
  type InventoryReportType,
} from './inventory.supply.service';

export const inventoryRouter = Router();

inventoryRouter.use(requireStaffAuth);

const bulkSpreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// ---------------------------------------------------------------------------
// Overview & Reference Catalog
// ---------------------------------------------------------------------------
inventoryRouter.get(
  '/overview',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await getInventoryOverview(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

inventoryRouter.get(
  '/meta',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const includeArchived = req.query.includeArchived === 'true';
    const data = await listInventoryCategoriesAndUnits(req.currentUser!, includeArchived);
    res.json({ success: true, data });
  })
);

inventoryRouter.post(
  '/categories',
  requirePermission('inventory.create'),
  validateBody(CreateInventoryCategorySchema),
  asyncHandler(async (req, res) => {
    const created = await createInventoryCategory({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

inventoryRouter.patch(
  '/categories/:id',
  requirePermission('inventory.edit'),
  validateBody(UpdateInventoryCategorySchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid category ID.', 'INVALID_ID');
    }
    const updated = await updateInventoryCategory({
      actor: req.currentUser!,
      categoryId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.get(
  '/reasons',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const data = await listAdjustmentReasons(req.currentUser!);
    res.json({ success: true, data });
  })
);

inventoryRouter.post(
  '/reasons',
  requirePermission('settings.manage'),
  validateBody(CreateAdjustmentReasonSchema),
  asyncHandler(async (req, res) => {
    const created = await createAdjustmentReason({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

inventoryRouter.post(
  '/units',
  requirePermission('inventory.create'),
  validateBody(CreateInventoryUnitSchema),
  asyncHandler(async (req, res) => {
    const created = await createInventoryUnit({ actor: req.currentUser!, input: req.body });
    res.status(201).json({ success: true, data: created });
  })
);

// ---------------------------------------------------------------------------
// Products CRUD
// ---------------------------------------------------------------------------
inventoryRouter.get(
  '/products',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const data = await listInventoryProducts(req.currentUser!, {
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 25,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      searchMode: req.query.searchMode === 'starts_with' ? 'starts_with' : 'exact',
      startsWithLetter:
        typeof req.query.startsWithLetter === 'string' ? req.query.startsWithLetter : undefined,
      categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
      subcategoryId: typeof req.query.subcategoryId === 'string' ? req.query.subcategoryId : undefined,
      groupKind: typeof req.query.groupKind === 'string' ? req.query.groupKind : undefined,
      supplierId: typeof req.query.supplierId === 'string' ? req.query.supplierId : undefined,
      health: typeof req.query.health === 'string' ? req.query.health : undefined,
      active:
        req.query.active === 'all' || req.query.active === 'archived'
          ? req.query.active
          : 'active',
      sort: typeof req.query.sort === 'string' ? req.query.sort : 'number',
    });
    res.json({ success: true, data });
  })
);

inventoryRouter.get(
  '/products/pdf',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const pdf = await generateInventoryCatalogPdf(req.currentUser!, {
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      searchMode: req.query.searchMode === 'starts_with' ? 'starts_with' : 'exact',
      startsWithLetter:
        typeof req.query.startsWithLetter === 'string' ? req.query.startsWithLetter : undefined,
      categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
      groupKind: typeof req.query.groupKind === 'string' ? req.query.groupKind : undefined,
      health: typeof req.query.health === 'string' ? req.query.health : undefined,
      active:
        req.query.active === 'all' || req.query.active === 'archived'
          ? req.query.active
          : 'active',
      sort: typeof req.query.sort === 'string' ? req.query.sort : 'name',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  })
);

inventoryRouter.post(
  '/products',
  requirePermission('inventory.create'),
  validateBody(CreateInventoryProductSchema),
  asyncHandler(async (req, res) => {
    const created = await createInventoryProduct({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

inventoryRouter.get(
  '/products/:id',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid product ID.', 'INVALID_ID');
    }
    const data = await getInventoryProductDetail(req.currentUser!, id);
    res.json({ success: true, data });
  })
);

inventoryRouter.patch(
  '/products/:id',
  requirePermission('inventory.edit'),
  validateBody(UpdateInventoryProductSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid product ID.', 'INVALID_ID');
    }
    const updated = await updateInventoryProductMetadata({
      actor: req.currentUser!,
      productId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.post(
  '/products/:id/archive',
  requirePermission('inventory.archive'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid product ID.', 'INVALID_ID');
    }
    const isActive = Boolean(req.body?.isActive);
    const updated = await archiveOrRestoreProduct({
      actor: req.currentUser!,
      productId: id,
      isActive,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

// ---------------------------------------------------------------------------
// Manual Stock Adjustments (+ / - / Set Exact Quantity)
// ---------------------------------------------------------------------------
inventoryRouter.post(
  '/products/:id/adjust',
  requirePermission('inventory.adjust'),
  validateBody(ManualStockAdjustmentSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid product ID.', 'INVALID_ID');
    }
    const result = await adjustProductStock({
      actor: req.currentUser!,
      productId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  })
);

// ---------------------------------------------------------------------------
// Bulk Excel / CSV Uploads
// ---------------------------------------------------------------------------
inventoryRouter.get(
  '/uploads/template',
  requirePermission('inventory.upload'),
  asyncHandler(async (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await generateBulkTemplateBuffer(format);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  })
);

inventoryRouter.get(
  '/uploads',
  requirePermission('inventory.upload'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const list = await listBulkUploadHistory(req.currentUser!, branchId);
    res.json({ success: true, data: list });
  })
);

inventoryRouter.post(
  '/uploads/inspect',
  requirePermission('inventory.upload'),
  bulkSpreadsheetUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, 'Please select an Excel (.xlsx, .xls) or .csv spreadsheet file.', 'MISSING_FILE');
    }
    const analysis = await inspectBulkInventoryWorkbook(req.file);
    res.json({ success: true, data: analysis });
  })
);

inventoryRouter.post(
  '/uploads/preview',
  requirePermission('inventory.upload'),
  bulkSpreadsheetUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new HttpError(400, 'Please select an Excel (.xlsx, .xls) or .csv spreadsheet file.', 'MISSING_FILE');
    }
    const modeParsed = BulkUploadModeSchema.safeParse(req.body?.uploadMode);
    if (!modeParsed.success) {
      throw new HttpError(400, 'Upload mode must be REPLACEMENT or ADDITION.', 'INVALID_UPLOAD_MODE');
    }

    const duplicateStrategyParsed = InventoryImportDuplicateStrategySchema.safeParse(
      req.body?.duplicateStrategy ?? 'REVIEW'
    );
    if (!duplicateStrategyParsed.success) {
      throw new HttpError(400, 'Duplicate strategy is not recognised.', 'INVALID_DUPLICATE_STRATEGY');
    }

    const headerRowIndexRaw = req.body?.headerRowIndex;
    const headerRowIndex =
      headerRowIndexRaw === undefined || headerRowIndexRaw === ''
        ? undefined
        : Number(headerRowIndexRaw);
    if (headerRowIndex !== undefined && (!Number.isInteger(headerRowIndex) || headerRowIndex < 1)) {
      throw new HttpError(400, 'Header row must be a positive row number.', 'INVALID_HEADER_ROW');
    }

    const sheetName =
      typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()
        ? req.body.sheetName.trim()
        : undefined;

    let columnMapping: Record<string, string> | undefined;
    if (typeof req.body?.columnMapping === 'string' && req.body.columnMapping.trim()) {
      try {
        columnMapping = JSON.parse(req.body.columnMapping);
      } catch {
        throw new HttpError(400, 'Invalid columnMapping JSON payload.', 'INVALID_COLUMN_MAPPING');
      }
    }

    const preview = await previewBulkInventoryUpload({
      actor: req.currentUser!,
      file: req.file,
      uploadMode: modeParsed.data,
      branchId: typeof req.body.branchId === 'string' ? req.body.branchId : undefined,
      columnMapping,
      sheetName,
      headerRowIndex,
      duplicateStrategy: duplicateStrategyParsed.data,
    });
    res.status(201).json({ success: true, data: preview });
  })
);

inventoryRouter.post(
  '/uploads/confirm',
  requirePermission('inventory.upload.approve'),
  validateBody(BulkUploadConfirmSchema),
  asyncHandler(async (req, res) => {
    const confirmed = await confirmBulkInventoryUpload({
      actor: req.currentUser!,
      uploadId: req.body.uploadId,
      createMissingProducts: req.body.createMissingProducts,
      defaultCategoryId: req.body.defaultCategoryId,
      defaultSubcategoryId: req.body.defaultSubcategoryId,
      defaultUnitId: req.body.defaultUnitId,
      resolutions: req.body.resolutions,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: confirmed });
  })
);

inventoryRouter.get(
  '/uploads/:id/report',
  requirePermission('inventory.upload'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid upload ID.', 'INVALID_ID');
    }
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await exportBulkUploadReportBuffer({
      actor: req.currentUser!,
      uploadId: id,
      format,
    });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  })
);

// ---------------------------------------------------------------------------
// Stock Alerts & Movement Ledger
// ---------------------------------------------------------------------------
inventoryRouter.get(
  '/alerts',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const data = await listStockAlerts(req.currentUser!, {
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      alertType: typeof req.query.alertType === 'string' ? req.query.alertType : undefined,
    });
    res.json({ success: true, data });
  })
);

inventoryRouter.post(
  '/alerts/:id/review',
  requirePermission('inventory.alerts.review'),
  validateBody(ReviewAlertSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid alert ID.', 'INVALID_ID');
    }
    const updated = await markStockAlertReviewed({
      actor: req.currentUser!,
      alertId: id,
      reviewNote: req.body.reviewNote,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.get(
  '/movements',
  requirePermission('inventory.history.view'),
  asyncHandler(async (req, res) => {
    const data = await listStockMovements(req.currentUser!, {
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      pageSize: req.query.pageSize ? Number(req.query.pageSize) : 30,
      productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
      categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
      groupKind: typeof req.query.groupKind === 'string' ? req.query.groupKind : undefined,
      reason: typeof req.query.reason === 'string' ? req.query.reason : undefined,
      movementType: typeof req.query.movementType === 'string' ? req.query.movementType : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    });
    res.json({ success: true, data });
  })
);

// ---------------------------------------------------------------------------
// Suppliers, Smart Purchase List & Receiving
// ---------------------------------------------------------------------------
inventoryRouter.get(
  '/purchase-list/suggestions',
  requirePermission('inventory.purchases.manage'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await getPurchaseListSuggestions(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

inventoryRouter.get(
  '/purchase-list/export',
  requirePermission('inventory.purchases.manage'),
  asyncHandler(async (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const file = await exportPurchaseListFile({ actor: req.currentUser!, format, branchId });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  })
);

inventoryRouter.get(
  '/suppliers',
  requirePermission('inventory.suppliers.view'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await listInventorySuppliers(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

inventoryRouter.post(
  '/suppliers',
  requirePermission('inventory.suppliers.manage'),
  validateBody(CreateSupplierSchema),
  asyncHandler(async (req, res) => {
    const created = await createInventorySupplier({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

inventoryRouter.patch(
  '/suppliers/:id',
  requirePermission('inventory.suppliers.manage'),
  validateBody(UpdateSupplierSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid supplier ID.', 'INVALID_ID');
    }
    const updated = await updateInventorySupplier({
      actor: req.currentUser!,
      supplierId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.get(
  '/purchases',
  requirePermission('inventory.purchases.manage'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await listInventoryPurchases(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

inventoryRouter.post(
  '/purchases',
  requirePermission('inventory.purchases.manage'),
  validateBody(CreatePurchaseSchema),
  asyncHandler(async (req, res) => {
    const created = await createInventoryPurchase({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

inventoryRouter.patch(
  '/purchases/:id/status',
  requirePermission('inventory.purchases.manage'),
  validateBody(UpdatePurchaseStatusSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid purchase ID.', 'INVALID_ID');
    }
    const updated = await updatePurchaseStatus({
      actor: req.currentUser!,
      purchaseId: id,
      status: req.body.status,
      notes: req.body.notes,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.post(
  '/purchases/:id/receive-stock',
  requirePermission('inventory.purchases.manage'),
  validateBody(ReceivePurchaseStockSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid purchase ID.', 'INVALID_ID');
    }
    const updated = await receivePurchaseStock({
      actor: req.currentUser!,
      purchaseId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);

inventoryRouter.post(
  '/purchases/:id/receive',
  requirePermission('inventory.purchases.manage'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid purchase ID.', 'INVALID_ID');
    }
    const received = await confirmPurchaseReceipt({
      actor: req.currentUser!,
      purchaseId: id,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: received });
  })
);

// ---------------------------------------------------------------------------
// Reports & Inventory Settings
// ---------------------------------------------------------------------------
const VALID_REPORT_TYPES = new Set<InventoryReportType>([
  'current_inventory',
  'stock_valuation',
  'low_stock',
  'out_of_stock',
  'movement_history',
  'daily_changes',
  'monthly_changes',
  'purchase_history',
  'expiry_report',
  'adjustments',
  'upload_history',
]);

inventoryRouter.get(
  '/reports',
  requirePermission('inventory.reports.view'),
  asyncHandler(async (req, res) => {
    const reportType = (
      typeof req.query.type === 'string' && VALID_REPORT_TYPES.has(req.query.type as InventoryReportType)
        ? req.query.type
        : 'current_inventory'
    ) as InventoryReportType;
    const data = await generateInventoryReportData({
      actor: req.currentUser!,
      reportType,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    });
    res.json({ success: true, data });
  })
);

inventoryRouter.get(
  '/reports/export',
  requirePermission('inventory.reports.view'),
  asyncHandler(async (req, res) => {
    const reportType = (
      typeof req.query.type === 'string' && VALID_REPORT_TYPES.has(req.query.type as InventoryReportType)
        ? req.query.type
        : 'current_inventory'
    ) as InventoryReportType;
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';

    const file = await exportInventoryReportFile({
      actor: req.currentUser!,
      reportType,
      format,
      branchId: typeof req.query.branchId === 'string' ? req.query.branchId : undefined,
      fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
      toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
    });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  })
);

inventoryRouter.get(
  '/settings',
  requirePermission('settings.view'),
  asyncHandler(async (req, res) => {
    const data = await getInventorySettingsRecord(req.currentUser!);
    res.json({ success: true, data });
  })
);

inventoryRouter.patch(
  '/settings',
  requirePermission('settings.manage'),
  validateBody(UpdateInventorySettingsSchema),
  asyncHandler(async (req, res) => {
    const data = await updateInventorySettingsRecord({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  })
);
