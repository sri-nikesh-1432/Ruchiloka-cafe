import crypto from 'node:crypto';
import type ExcelJS from 'exceljs';
import {
  BulkUploadMode,
  BulkUploadStatus,
  Prisma,
  StockMovementType,
} from '@prisma/client';
import {
  computeStockHealth,
  fromMilliUnits,
  fromPaise,
  hasPermission,
  toMilliUnits,
  toPaise,
  type BulkUploadRecordDto,
  type BulkUploadRowPreviewDto,
} from '@ruchiloka/shared';
import { sha256Hex } from '../../lib/crypto';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import { syncAlertsForProduct, toNum } from './inventory.helpers';

const MAX_BULK_ROWS = 2500;

async function getExcelJS() {
  const mod = await import('exceljs');
  return mod.default ?? mod;
}

export const BULK_TEMPLATE_COLUMNS = [
  'SKU',
  'Product Name',
  'Company Name',
  'Brand Name',
  'Category',
  'Purchase Price',
  'Selling Price',
  'Quantity',
  'Unit',
  'Minimum Stock',
  'Supplier',
  'Batch Number',
  'Expiry Date',
] as const;

export async function generateBulkTemplateBuffer(format: 'xlsx' | 'csv'): Promise<{
  buffer: Buffer;
  filename: string;
  mimeType: string;
}> {
  const Excel = await getExcelJS();
  const workbook = new Excel.Workbook();
  const sheet = workbook.addWorksheet('Inventory Stock Sheet');

  sheet.columns = [
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Product Name', key: 'name', width: 28 },
    { header: 'Company Name', key: 'company', width: 24 },
    { header: 'Brand Name', key: 'brand', width: 20 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Purchase Price', key: 'purchasePrice', width: 15 },
    { header: 'Selling Price', key: 'sellingPrice', width: 15 },
    { header: 'Quantity', key: 'quantity', width: 12 },
    { header: 'Unit', key: 'unit', width: 12 },
    { header: 'Minimum Stock', key: 'minStock', width: 15 },
    { header: 'Supplier', key: 'supplier', width: 24 },
    { header: 'Batch Number', key: 'batchNumber', width: 16 },
    { header: 'Expiry Date', key: 'expiryDate', width: 15 },
  ];

  // Example starter rows matching real Ruchiloka inventory format
  sheet.addRow({
    sku: 'RLK-DES-001',
    name: 'Sitafal Delight',
    company: 'Ruchiloka Artisanal Kitchen',
    brand: 'Ruchiloka Housemade',
    category: 'Desserts & Delights',
    purchasePrice: 85.0,
    sellingPrice: 165.0,
    quantity: 10,
    unit: 'pieces',
    minStock: 5,
    supplier: 'Deccan Fine Kitchen Supplies',
    batchNumber: 'BATCH-DEC-01',
    expiryDate: '2026-12-15',
  });
  sheet.addRow({
    sku: 'RLK-COF-001',
    name: 'Coorg Arabica Filter Roast',
    company: 'Chikmagalur Estate Roasters',
    brand: 'Malnad Gold 80:20',
    category: 'Coffee, Tea & Beverages',
    purchasePrice: 620.0,
    sellingPrice: 0.0,
    quantity: 8.5,
    unit: 'kg',
    minStock: 4,
    supplier: 'Deccan Fine Kitchen Supplies',
    batchNumber: '',
    expiryDate: '',
  });

  if (format === 'csv') {
    const csvBuffer = await workbook.csv.writeBuffer();
    return {
      buffer: Buffer.from(csvBuffer),
      filename: 'ruchiloka-inventory-template.csv',
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  sheet.getRow(1).font = { bold: true, color: { argb: 'FF24160E' } };
  sheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1E6D2' },
  };
  const xlsxBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(xlsxBuffer),
    filename: 'ruchiloka-inventory-template.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractCellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) return String(val.result).trim();
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
  }
  return String(val).trim();
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(current.trim());
      rows.push(row);
      row = [];
      current = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(current.trim());
      rows.push(row);
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell !== ''));
}

async function parseSpreadsheetBuffer(
  fileName: string,
  buffer: Buffer
): Promise<{ headers: string[]; records: Array<Record<string, string>> }> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'xls') {
    throw new HttpError(
      400,
      'Legacy binary .xls format is rejected for security. Please save your sheet as .xlsx or .csv and re-upload.',
      'UNSUPPORTED_XLS_BINARY'
    );
  }
  if (!['xlsx', 'csv'].includes(ext)) {
    throw new HttpError(
      400,
      'Only .xlsx Excel workbooks and .csv spreadsheets are supported.',
      'INVALID_BULK_FILE_TYPE'
    );
  }

  let headers: string[] = [];
  const records: Array<Record<string, string>> = [];

  if (ext === 'csv') {
    const matrix = parseCsvLines(buffer.toString('utf8'));
    if (matrix.length < 2) {
      throw new HttpError(400, 'CSV file must contain a header row and at least one data row.', 'EMPTY_SHEET');
    }
    headers = matrix[0];
    for (let r = 1; r < matrix.length; r++) {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = matrix[r][idx] ?? '';
      });
      if (Object.values(obj).some((v) => v !== '')) {
        records.push(obj);
      }
    }
  } else {
    const Excel = await getExcelJS();
    const workbook = new Excel.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new HttpError(
        400,
        'Unable to read Excel file. The .xlsx file may be corrupted or password-protected.',
        'MALFORMED_EXCEL_FILE'
      );
    }

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 2) {
      throw new HttpError(400, 'Excel sheet must contain a header row and at least one data row.', 'EMPTY_SHEET');
    }

    const headerRow = sheet.getRow(1);
    const colCount = Math.max(headerRow.cellCount, sheet.columnCount);
    const colIndices: number[] = [];

    for (let c = 1; c <= colCount; c++) {
      const text = extractCellText(headerRow.getCell(c).value);
      if (text) {
        headers.push(text);
        colIndices.push(c);
      }
    }

    if (headers.length === 0) {
      throw new HttpError(400, 'No valid column headers detected in row 1.', 'MISSING_HEADERS');
    }

    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const obj: Record<string, string> = {};
      let nonEmpty = false;
      headers.forEach((h, idx) => {
        const val = extractCellText(row.getCell(colIndices[idx]).value);
        obj[h] = val;
        if (val !== '') nonEmpty = true;
      });
      if (nonEmpty) {
        records.push(obj);
      }
    }
  }

  if (records.length === 0) {
    throw new HttpError(400, 'Uploaded spreadsheet contains zero data rows.', 'EMPTY_SHEET');
  }
  if (records.length > MAX_BULK_ROWS) {
    throw new HttpError(
      400,
      `Upload exceeds maximum limit of ${MAX_BULK_ROWS} rows per batch.`,
      'TOO_MANY_ROWS'
    );
  }

  return { headers, records };
}

function findColumnHeader(
  headers: string[],
  customMap: Record<string, string> | undefined,
  canonicalKey: string,
  aliases: string[]
): string | null {
  if (customMap && customMap[canonicalKey] && headers.includes(customMap[canonicalKey])) {
    return customMap[canonicalKey];
  }
  const normalizedHeaders = new Map(headers.map((h) => [normalizeHeader(h), h]));
  for (const alias of aliases) {
    const match = normalizedHeaders.get(normalizeHeader(alias));
    if (match) return match;
  }
  return null;
}

export async function previewBulkInventoryUpload(params: {
  actor: AuthenticatedRequestUser;
  file: Express.Multer.File;
  uploadMode: BulkUploadMode;
  columnMapping?: Record<string, string>;
}): Promise<{
  upload: BulkUploadRecordDto;
  detectedHeaders: string[];
  duplicateWarning: string | null;
}> {
  const { actor, file, uploadMode, columnMapping } = params;
  const { headers, records } = await parseSpreadsheetBuffer(file.originalname, file.buffer);
  const fileHash = sha256Hex(file.buffer);

  const skuHeader = findColumnHeader(headers, columnMapping, 'sku', ['sku', 'itemcode', 'productsku', 'code']);
  const nameHeader = findColumnHeader(headers, columnMapping, 'name', ['productname', 'name', 'itemname', 'product']);
  const qtyHeader = findColumnHeader(headers, columnMapping, 'quantity', ['quantity', 'qty', 'stock', 'closingstock', 'receivedqty']);
  const purchasePriceHeader = findColumnHeader(headers, columnMapping, 'purchasePrice', ['purchaseprice', 'purchasecost', 'costprice', 'cost']);
  const sellingPriceHeader = findColumnHeader(headers, columnMapping, 'sellingPrice', ['sellingprice', 'price', 'mrp']);
  const companyHeader = findColumnHeader(headers, columnMapping, 'companyName', ['companyname', 'company', 'manufacturer']);
  const brandHeader = findColumnHeader(headers, columnMapping, 'brandName', ['brandname', 'brand']);
  const minStockHeader = findColumnHeader(headers, columnMapping, 'minimumStock', ['minimumstock', 'minstock', 'reorderlevel']);
  const expiryHeader = findColumnHeader(headers, columnMapping, 'expiryDate', ['expirydate', 'expiry', 'expdate']);

  if (!skuHeader || !qtyHeader) {
    throw new HttpError(
      400,
      'Required columns missing. Ensure your spreadsheet maps both "SKU" and "Quantity" columns.',
      'REQUIRED_COLUMNS_MISSING',
      { detectedHeaders: headers }
    );
  }

  return runWithRbacContext(actor, async (tx) => {
    const priorSameFile = await tx.inventoryUpload.findFirst({
      where: {
        fileHash,
        uploadMode,
        status: BulkUploadStatus.CONFIRMED,
      },
      orderBy: { confirmedAt: 'desc' },
    });

    const allProducts = await tx.inventoryProduct.findMany({
      include: { unit: true },
    });
    const productBySku = new Map(allProducts.map((p) => [p.sku.toUpperCase(), p]));

    const seenSkus = new Map<string, number>();
    let matchedRows = 0;
    let unmatchedRows = 0;
    let invalidRows = 0;
    let duplicateSkuRows = 0;

    const previewRowInputs: Array<{
      rowNumber: number;
      rawSku: string | null;
      rawName: string | null;
      matchedProductId: string | null;
      existingQuantity: number | null;
      uploadedQuantity: number | null;
      proposedQuantity: number | null;
      deltaQuantity: number | null;
      matchStatus: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE_SKU' | 'INVALID';
      validationError: string | null;
      rawRowJson: Record<string, unknown>;
      proposedHealth: ReturnType<typeof computeStockHealth> | null;
      matchedProductName: string | null;
      unitAbbreviation: string | null;
    }> = [];

    records.forEach((rawObj, idx) => {
      const rowNumber = idx + 2;
      const rawSku = (rawObj[skuHeader] ?? '').trim().toUpperCase();
      const rawName = nameHeader ? (rawObj[nameHeader] ?? '').trim() : '';
      const rawQtyStr = (rawObj[qtyHeader] ?? '').trim();

      const errors: string[] = [];
      let uploadedQty: number | null = null;

      if (!rawSku) {
        errors.push('Missing SKU');
      }

      if (rawQtyStr === '' || !Number.isFinite(Number(rawQtyStr))) {
        errors.push('Quantity must be a valid number');
      } else {
        const parsedQty = fromMilliUnits(toMilliUnits(Number(rawQtyStr)));
        if (parsedQty < 0) {
          errors.push('Quantity cannot be negative');
        } else {
          uploadedQty = parsedQty;
        }
      }

      if (purchasePriceHeader && rawObj[purchasePriceHeader]) {
        const pp = Number(rawObj[purchasePriceHeader]);
        if (!Number.isFinite(pp) || pp < 0) {
          errors.push('Invalid purchase price');
        }
      }

      if (sellingPriceHeader && rawObj[sellingPriceHeader]) {
        const sp = Number(rawObj[sellingPriceHeader]);
        if (!Number.isFinite(sp) || sp < 0) {
          errors.push('Invalid selling price');
        }
      }

      if (expiryHeader && rawObj[expiryHeader]) {
        const d = new Date(rawObj[expiryHeader]);
        if (Number.isNaN(d.getTime())) {
          errors.push('Invalid expiry date format (use YYYY-MM-DD)');
        }
      }

      const matched = rawSku ? productBySku.get(rawSku) : undefined;
      if (matched && uploadedQty !== null && !matched.unit.allowDecimal && !Number.isInteger(uploadedQty)) {
        errors.push(`Unit "${matched.unit.abbreviation}" only accepts whole numbers`);
      }

      let matchStatus: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE_SKU' | 'INVALID' = 'INVALID';
      if (rawSku && seenSkus.has(rawSku)) {
        matchStatus = 'DUPLICATE_SKU';
        errors.push(`Duplicate SKU in sheet (first appeared at row ${seenSkus.get(rawSku)})`);
        duplicateSkuRows++;
      } else {
        if (rawSku) seenSkus.set(rawSku, rowNumber);
        if (errors.length > 0) {
          matchStatus = 'INVALID';
          invalidRows++;
        } else if (!matched) {
          matchStatus = 'UNMATCHED';
          unmatchedRows++;
        } else {
          matchStatus = 'MATCHED';
          matchedRows++;
        }
      }

      let existingQty: number | null = null;
      let proposedQty: number | null = null;
      let deltaQty: number | null = null;
      let proposedHealth: ReturnType<typeof computeStockHealth> | null = null;

      if (matched && uploadedQty !== null && matchStatus === 'MATCHED') {
        existingQty = fromMilliUnits(toMilliUnits(toNum(matched.currentQuantity)));
        const existingMilli = toMilliUnits(existingQty);
        const uploadedMilli = toMilliUnits(uploadedQty);
        const proposedMilli =
          uploadMode === BulkUploadMode.REPLACEMENT ? uploadedMilli : existingMilli + uploadedMilli;
        proposedQty = fromMilliUnits(proposedMilli);
        deltaQty = fromMilliUnits(proposedMilli - existingMilli);
        proposedHealth = computeStockHealth(
          proposedQty,
          toNum(matched.minimumStock),
          toNum(matched.criticalStock)
        );
      }

      previewRowInputs.push({
        rowNumber,
        rawSku: rawSku || null,
        rawName: rawName || null,
        matchedProductId: matched?.id ?? null,
        matchedProductName: matched?.name ?? null,
        unitAbbreviation: matched?.unit.abbreviation ?? null,
        existingQuantity: existingQty,
        uploadedQuantity: uploadedQty,
        proposedQuantity: proposedQty,
        deltaQuantity: deltaQty,
        proposedHealth,
        matchStatus,
        validationError: errors.length > 0 ? errors.join('; ') : null,
        rawRowJson: {
          ...rawObj,
          _normalized: {
            sku: rawSku,
            name: rawName,
            companyName: companyHeader ? rawObj[companyHeader] : undefined,
            brandName: brandHeader ? rawObj[brandHeader] : undefined,
            purchasePrice: purchasePriceHeader ? rawObj[purchasePriceHeader] : undefined,
            sellingPrice: sellingPriceHeader ? rawObj[sellingPriceHeader] : undefined,
            minimumStock: minStockHeader ? rawObj[minStockHeader] : undefined,
            expiryDate: expiryHeader ? rawObj[expiryHeader] : undefined,
          },
        },
      });
    });

    const uploadCode = `UPL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const uploadRecord = await tx.inventoryUpload.create({
      data: {
        uploadCode,
        fileName: file.originalname,
        fileHash,
        fileSizeBytes: file.size,
        uploadMode,
        status: BulkUploadStatus.PREVIEWED,
        totalRows: previewRowInputs.length,
        matchedRows,
        unmatchedRows,
        successfulRows: 0,
        failedRows: invalidRows + duplicateSkuRows,
        uploadedById: actor.id,
        rows: {
          create: previewRowInputs.map((r) => ({
            rowNumber: r.rowNumber,
            rawSku: r.rawSku,
            rawName: r.rawName,
            matchedProductId: r.matchedProductId,
            existingQuantity: r.existingQuantity,
            uploadedQuantity: r.uploadedQuantity,
            proposedQuantity: r.proposedQuantity,
            deltaQuantity: r.deltaQuantity,
            matchStatus: r.matchStatus,
            validationError: r.validationError,
            rawRowJson: r.rawRowJson as unknown as object,
          })),
        },
      },
      include: {
        rows: {
          orderBy: { rowNumber: 'asc' },
          include: {
            matchedProduct: { include: { unit: true } },
          },
        },
        uploadedBy: { select: { email: true } },
      },
    });

    const mappedRows: BulkUploadRowPreviewDto[] = uploadRecord.rows.map((r, i) => ({
      id: r.id,
      rowNumber: r.rowNumber,
      rawSku: r.rawSku,
      rawName: r.rawName,
      matchedProductId: r.matchedProductId,
      matchedProductName: r.matchedProduct?.name ?? null,
      unitAbbreviation: r.matchedProduct?.unit.abbreviation ?? null,
      existingQuantity: r.existingQuantity !== null ? toNum(r.existingQuantity) : null,
      uploadedQuantity: r.uploadedQuantity !== null ? toNum(r.uploadedQuantity) : null,
      proposedQuantity: r.proposedQuantity !== null ? toNum(r.proposedQuantity) : null,
      deltaQuantity: r.deltaQuantity !== null ? toNum(r.deltaQuantity) : null,
      proposedHealth: previewRowInputs[i]?.proposedHealth ?? null,
      matchStatus: r.matchStatus as BulkUploadRowPreviewDto['matchStatus'],
      validationError: r.validationError,
      applied: r.applied,
      rawRow: r.rawRowJson as Record<string, unknown>,
    }));

    const duplicateWarning = priorSameFile
      ? `This exact spreadsheet (${priorSameFile.fileName}, batch ${priorSameFile.uploadCode}) was already confirmed on ${priorSameFile.confirmedAt?.toISOString().slice(0, 10)}. Duplicate confirmation will be blocked.`
      : null;

    return {
      upload: {
        id: uploadRecord.id,
        uploadCode: uploadRecord.uploadCode,
        fileName: uploadRecord.fileName,
        uploadMode: uploadRecord.uploadMode,
        status: uploadRecord.status,
        totalRows: uploadRecord.totalRows,
        matchedRows: uploadRecord.matchedRows,
        unmatchedRows: uploadRecord.unmatchedRows,
        invalidRows,
        duplicateSkuRows,
        successfulRows: uploadRecord.successfulRows,
        failedRows: uploadRecord.failedRows,
        stockIncreasesCount: uploadRecord.stockIncreasesCount,
        stockDecreasesCount: uploadRecord.stockDecreasesCount,
        uploadedByEmail: uploadRecord.uploadedBy.email,
        approvedByEmail: null,
        confirmedAt: null,
        errorSummary: duplicateWarning,
        createdAt: uploadRecord.createdAt.toISOString(),
        rows: mappedRows,
      },
      detectedHeaders: headers,
      duplicateWarning,
    };
  });
}

export async function confirmBulkInventoryUpload(params: {
  actor: AuthenticatedRequestUser;
  uploadId: string;
  createMissingProducts: boolean;
  defaultCategoryId?: string;
  defaultUnitId?: string;
  ipAddress?: string;
}): Promise<BulkUploadRecordDto> {
  const { actor, uploadId, createMissingProducts } = params;

  if (createMissingProducts && !actor.staff?.isSuperAdmin && !hasPermission(actor.staff?.permissions, 'inventory.create')) {
    throw new HttpError(
      403,
      'You lack inventory.create permission required to auto-create unmatched products.',
      'MISSING_PERMISSION'
    );
  }

  return runWithRbacContext(actor, async (tx) => {
    const upload = await tx.inventoryUpload.findUnique({
      where: { id: uploadId },
      include: {
        rows: { orderBy: { rowNumber: 'asc' } },
        uploadedBy: { select: { email: true } },
      },
    });

    if (!upload) {
      throw new HttpError(404, 'Upload preview batch not found.', 'UPLOAD_NOT_FOUND');
    }

    if (upload.status !== BulkUploadStatus.PREVIEWED) {
      throw new HttpError(
        409,
        `Upload batch ${upload.uploadCode} has already been ${upload.status.toLowerCase()}.`,
        'UPLOAD_ALREADY_PROCESSED'
      );
    }

    // Prevent duplicate execution of an identical previously confirmed spreadsheet
    const priorDuplicate = await tx.inventoryUpload.findFirst({
      where: {
        id: { not: upload.id },
        fileHash: upload.fileHash,
        uploadMode: upload.uploadMode,
        status: BulkUploadStatus.CONFIRMED,
      },
    });
    if (priorDuplicate) {
      throw new HttpError(
        409,
        `Duplicate upload prevented: this identical file was already applied under batch ${priorDuplicate.uploadCode}.`,
        'DUPLICATE_UPLOAD_DETECTED'
      );
    }

    // Lock status atomically so two clicks never process simultaneously
    const lockRes = await tx.inventoryUpload.updateMany({
      where: { id: upload.id, status: BulkUploadStatus.PREVIEWED },
      data: { status: BulkUploadStatus.CONFIRMED, approvedById: actor.id, confirmedAt: new Date() },
    });
    if (lockRes.count === 0) {
      throw new HttpError(409, 'This upload batch is already being processed.', 'UPLOAD_CONFLICT');
    }

    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    const expiryWarningDays = settings?.expiryWarningDays ?? 14;

    const fallbackCategory =
      (params.defaultCategoryId
        ? await tx.inventoryCategory.findUnique({ where: { id: params.defaultCategoryId } })
        : null) ?? (await tx.inventoryCategory.findFirst({ orderBy: { displayOrder: 'asc' } }));

    const fallbackUnit =
      (params.defaultUnitId
        ? await tx.inventoryUnit.findUnique({ where: { id: params.defaultUnitId } })
        : null) ?? (await tx.inventoryUnit.findUnique({ where: { code: 'pieces' } }));

    let successfulRows = 0;
    let failedRows = 0;
    let increases = 0;
    let decreases = 0;

    for (const row of upload.rows) {
      if (row.matchStatus === 'INVALID' || row.matchStatus === 'DUPLICATE_SKU') {
        failedRows++;
        continue;
      }

      const uploadedQty = row.uploadedQuantity !== null ? toNum(row.uploadedQuantity) : null;
      if (uploadedQty === null || uploadedQty < 0) {
        failedRows++;
        continue;
      }

      if (row.matchStatus === 'MATCHED' && row.matchedProductId) {
        const liveProduct = await tx.inventoryProduct.findUnique({
          where: { id: row.matchedProductId },
          include: { unit: true },
        });
        if (!liveProduct || !liveProduct.isActive) {
          failedRows++;
          await tx.inventoryUploadRow.update({
            where: { id: row.id },
            data: { validationError: 'Target product archived or missing at commit time' },
          });
          continue;
        }

        const prevMilli = toMilliUnits(toNum(liveProduct.currentQuantity));
        const uploadedMilli = toMilliUnits(uploadedQty);
        const nextMilli =
          upload.uploadMode === BulkUploadMode.REPLACEMENT
            ? uploadedMilli
            : prevMilli + uploadedMilli;
        const deltaMilli = nextMilli - prevMilli;

        const prevQty = fromMilliUnits(prevMilli);
        const finalQty = fromMilliUnits(nextMilli);
        const deltaQty = fromMilliUnits(deltaMilli);

        const updatedProduct = await tx.inventoryProduct.update({
          where: { id: liveProduct.id },
          data: {
            currentQuantity: finalQty,
            version: { increment: 1 },
            lastStockUpdatedAt: new Date(),
            lastEditedById: actor.id,
          },
        });

        await tx.inventoryStockMovement.create({
          data: {
            productId: liveProduct.id,
            movementType:
              upload.uploadMode === BulkUploadMode.REPLACEMENT
                ? StockMovementType.EXCEL_REPLACEMENT
                : StockMovementType.EXCEL_ADDITION,
            previousQuantity: prevQty,
            quantityChange: deltaQty,
            finalQuantity: finalQty,
            unitCostAtTime: toNum(liveProduct.averagePurchaseCost),
            reason:
              upload.uploadMode === BulkUploadMode.REPLACEMENT
                ? `Bulk daily closing replacement (${upload.uploadCode})`
                : `Bulk newly received addition (${upload.uploadCode})`,
            uploadId: upload.id,
            employeeId: actor.id,
            employeeEmail: actor.email,
          },
        });

        await syncAlertsForProduct(tx, updatedProduct, liveProduct.unit.abbreviation, expiryWarningDays);

        await tx.inventoryUploadRow.update({
          where: { id: row.id },
          data: {
            existingQuantity: prevQty,
            proposedQuantity: finalQty,
            deltaQuantity: deltaQty,
            applied: true,
          },
        });

        successfulRows++;
        if (deltaMilli > 0) increases++;
        else if (deltaMilli < 0) decreases++;
      } else if (
        row.matchStatus === 'UNMATCHED' &&
        createMissingProducts &&
        row.rawSku &&
        row.rawName &&
        fallbackCategory &&
        fallbackUnit
      ) {
        const normalized = ((row.rawRowJson as Record<string, unknown>)?._normalized ?? {}) as Record<
          string,
          string | undefined
        >;
        const purchaseCost = normalized.purchasePrice ? fromPaise(toPaise(normalized.purchasePrice)) : 0;
        const sellingPrice = normalized.sellingPrice ? fromPaise(toPaise(normalized.sellingPrice)) : 0;
        const minStock = normalized.minimumStock ? fromMilliUnits(toMilliUnits(normalized.minimumStock)) : 5;

        const created = await tx.inventoryProduct.create({
          data: {
            name: row.rawName,
            sku: row.rawSku,
            categoryId: fallbackCategory.id,
            unitId: fallbackUnit.id,
            companyName: normalized.companyName?.trim() || 'Ruchiloka Supplier',
            brandName: normalized.brandName?.trim() || 'Ruchiloka Standard',
            purchaseCost,
            lastPurchasePrice: purchaseCost,
            averagePurchaseCost: purchaseCost,
            sellingPrice,
            openingQuantity: uploadedQty,
            currentQuantity: uploadedQty,
            minimumStock: minStock,
            criticalStock: Math.min(2, minStock),
            lastStockUpdatedAt: new Date(),
            createdById: actor.id,
            lastEditedById: actor.id,
          },
        });

        if (uploadedQty > 0) {
          await tx.inventoryStockMovement.create({
            data: {
              productId: created.id,
              movementType: StockMovementType.OPENING_STOCK,
              previousQuantity: 0,
              quantityChange: uploadedQty,
              finalQuantity: uploadedQty,
              unitCostAtTime: purchaseCost,
              reason: `New SKU created via bulk upload (${upload.uploadCode})`,
              uploadId: upload.id,
              employeeId: actor.id,
              employeeEmail: actor.email,
            },
          });
          increases++;
        }

        await syncAlertsForProduct(tx, created, fallbackUnit.abbreviation, expiryWarningDays);

        await tx.inventoryUploadRow.update({
          where: { id: row.id },
          data: {
            matchedProductId: created.id,
            existingQuantity: 0,
            proposedQuantity: uploadedQty,
            deltaQuantity: uploadedQty,
            matchStatus: 'MATCHED',
            applied: true,
          },
        });
        successfulRows++;
      } else {
        failedRows++;
      }
    }

    const finalUpload = await tx.inventoryUpload.update({
      where: { id: upload.id },
      data: {
        successfulRows,
        failedRows,
        stockIncreasesCount: increases,
        stockDecreasesCount: decreases,
      },
      include: {
        uploadedBy: { select: { email: true } },
        approvedBy: { select: { email: true } },
        rows: {
          orderBy: { rowNumber: 'asc' },
          include: { matchedProduct: { include: { unit: true } } },
        },
      },
    });

    await recordAuditLog({
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'INVENTORY_BULK_UPLOAD_CONFIRMED',
      entityType: 'InventoryUpload',
      entityId: finalUpload.id,
      metadata: {
        uploadCode: finalUpload.uploadCode,
        mode: finalUpload.uploadMode,
        successfulRows,
        failedRows,
        increases,
        decreases,
      },
      ipAddress: params.ipAddress,
    });

    return {
      id: finalUpload.id,
      uploadCode: finalUpload.uploadCode,
      fileName: finalUpload.fileName,
      uploadMode: finalUpload.uploadMode,
      status: finalUpload.status,
      totalRows: finalUpload.totalRows,
      matchedRows: finalUpload.matchedRows,
      unmatchedRows: finalUpload.unmatchedRows,
      invalidRows: finalUpload.rows.filter((r) => r.matchStatus === 'INVALID').length,
      duplicateSkuRows: finalUpload.rows.filter((r) => r.matchStatus === 'DUPLICATE_SKU').length,
      successfulRows: finalUpload.successfulRows,
      failedRows: finalUpload.failedRows,
      stockIncreasesCount: finalUpload.stockIncreasesCount,
      stockDecreasesCount: finalUpload.stockDecreasesCount,
      uploadedByEmail: finalUpload.uploadedBy.email,
      approvedByEmail: finalUpload.approvedBy?.email ?? null,
      confirmedAt: finalUpload.confirmedAt?.toISOString() ?? null,
      errorSummary: finalUpload.errorSummary,
      createdAt: finalUpload.createdAt.toISOString(),
      rows: finalUpload.rows.map((r) => ({
        id: r.id,
        rowNumber: r.rowNumber,
        rawSku: r.rawSku,
        rawName: r.rawName,
        matchedProductId: r.matchedProductId,
        matchedProductName: r.matchedProduct?.name ?? null,
        unitAbbreviation: r.matchedProduct?.unit.abbreviation ?? null,
        existingQuantity: r.existingQuantity !== null ? toNum(r.existingQuantity) : null,
        uploadedQuantity: r.uploadedQuantity !== null ? toNum(r.uploadedQuantity) : null,
        proposedQuantity: r.proposedQuantity !== null ? toNum(r.proposedQuantity) : null,
        deltaQuantity: r.deltaQuantity !== null ? toNum(r.deltaQuantity) : null,
        proposedHealth: null,
        matchStatus: r.matchStatus as BulkUploadRowPreviewDto['matchStatus'],
        validationError: r.validationError,
        applied: r.applied,
        rawRow: r.rawRowJson as Record<string, unknown>,
      })),
    };
  });
}

export async function listBulkUploadHistory(actor: AuthenticatedRequestUser): Promise<BulkUploadRecordDto[]> {
  return runWithRbacContext(actor, async (tx) => {
    const uploads = await tx.inventoryUpload.findMany({
      include: {
        uploadedBy: { select: { email: true } },
        approvedBy: { select: { email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });

    return uploads.map((u) => ({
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
  });
}

export async function exportBulkUploadReportBuffer(params: {
  actor: AuthenticatedRequestUser;
  uploadId: string;
  format: 'xlsx' | 'csv';
}): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const upload = await runWithRbacContext(params.actor, async (tx) => {
    return tx.inventoryUpload.findUnique({
      where: { id: params.uploadId },
      include: {
        rows: {
          orderBy: { rowNumber: 'asc' },
          include: { matchedProduct: { select: { name: true } } },
        },
      },
    });
  });

  if (!upload) {
    throw new HttpError(404, 'Upload record not found.', 'UPLOAD_NOT_FOUND');
  }

  const Excel = await getExcelJS();
  const workbook = new Excel.Workbook();
  const sheet = workbook.addWorksheet('Upload Report');
  sheet.columns = [
    { header: 'Row #', key: 'rowNumber', width: 8 },
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Uploaded Name', key: 'rawName', width: 24 },
    { header: 'Matched Product', key: 'matchedName', width: 26 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Previous Qty', key: 'existingQty', width: 14 },
    { header: 'Uploaded Qty', key: 'uploadedQty', width: 14 },
    { header: 'Final Qty', key: 'proposedQty', width: 14 },
    { header: 'Delta', key: 'deltaQty', width: 12 },
    { header: 'Applied', key: 'applied', width: 10 },
    { header: 'Notes / Validation Errors', key: 'error', width: 38 },
  ];

  for (const r of upload.rows) {
    sheet.addRow({
      rowNumber: r.rowNumber,
      sku: r.rawSku ?? '',
      rawName: r.rawName ?? '',
      matchedName: r.matchedProduct?.name ?? '',
      status: r.matchStatus,
      existingQty: r.existingQuantity !== null ? toNum(r.existingQuantity) : '',
      uploadedQty: r.uploadedQuantity !== null ? toNum(r.uploadedQuantity) : '',
      proposedQty: r.proposedQuantity !== null ? toNum(r.proposedQuantity) : '',
      deltaQty: r.deltaQuantity !== null ? toNum(r.deltaQuantity) : '',
      applied: r.applied ? 'YES' : 'NO',
      error: r.validationError ?? '',
    });
  }

  if (params.format === 'csv') {
    const csvBuf = await workbook.csv.writeBuffer();
    return {
      buffer: Buffer.from(csvBuf),
      filename: `${upload.uploadCode}-report.csv`,
      mimeType: 'text/csv; charset=utf-8',
    };
  }

  sheet.getRow(1).font = { bold: true };
  const xlsxBuf = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(xlsxBuf),
    filename: `${upload.uploadCode}-report.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}
