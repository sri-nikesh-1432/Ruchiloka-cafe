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
  normalizeMatchKey,
  resolveCriticalThreshold,
  toMilliUnits,
  toPaise,
  type BulkUploadCandidateDto,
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
  'Company Name',
  'Product Name',
  'Category',
  'Subcategory',
  'Quantity',
  'Unit',
  'Minimum Quantity',
  'Restock Target',
  'Purchase Price',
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
    { header: 'Company Name', key: 'company', width: 24 },
    { header: 'Product Name', key: 'name', width: 28 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Subcategory', key: 'subcategory', width: 22 },
    { header: 'Quantity', key: 'quantity', width: 12 },
    { header: 'Unit', key: 'unit', width: 12 },
    { header: 'Minimum Quantity', key: 'minStock', width: 18 },
    { header: 'Restock Target', key: 'restockTarget', width: 16 },
    { header: 'Purchase Price', key: 'purchasePrice', width: 16 },
  ];

  // Example starter rows matching real Ruchiloka inventory format
  sheet.addRow({
    company: 'Ruchiloka Artisanal Kitchen',
    name: 'Sitafal Delight',
    category: 'Food & Beverages',
    subcategory: 'Desserts',
    quantity: 10,
    unit: 'pieces',
    minStock: 5,
    restockTarget: 15,
    purchasePrice: 85.0,
  });
  sheet.addRow({
    company: 'Chikmagalur Estate Roasters',
    name: 'Coorg Arabica Filter Roast',
    category: 'Food & Beverages',
    subcategory: 'Beverages',
    quantity: 8.5,
    unit: 'kg',
    minStock: 4,
    restockTarget: 12,
    purchasePrice: 620.0,
  });
  sheet.addRow({
    company: 'EcoLeaf Disposables',
    name: 'Kraft Takeaway Boxes (500ml)',
    category: 'Non-Food',
    subcategory: 'Packaging & Disposables',
    quantity: 120,
    unit: 'pieces',
    minStock: 50,
    restockTarget: 200,
    purchasePrice: 6.5,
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

function buildGeneratedSku(): string {
  return `PRD-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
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
  const nameHeader = findColumnHeader(headers, columnMapping, 'name', ['productname', 'name', 'itemname', 'product', 'item']);
  const companyHeader = findColumnHeader(headers, columnMapping, 'companyName', ['companyname', 'company', 'brandname', 'brand', 'manufacturer', 'suppliercompany']);
  const categoryHeader = findColumnHeader(headers, columnMapping, 'category', ['category', 'group', 'department', 'primarycategory']);
  const subcategoryHeader = findColumnHeader(headers, columnMapping, 'subcategory', ['subcategory', 'type', 'section']);
  const unitHeader = findColumnHeader(headers, columnMapping, 'unit', ['unit', 'uom', 'unitname', 'measure']);
  const qtyHeader = findColumnHeader(headers, columnMapping, 'quantity', ['quantity', 'qty', 'stock', 'closingstock', 'receivedqty', 'count']);
  const purchasePriceHeader = findColumnHeader(headers, columnMapping, 'purchasePrice', ['purchaseprice', 'purchasecost', 'costprice', 'cost', 'price']);
  const sellingPriceHeader = findColumnHeader(headers, columnMapping, 'sellingPrice', ['sellingprice', 'mrp']);
  const brandHeader = findColumnHeader(headers, columnMapping, 'brandName', ['brandname', 'brand']);
  const minStockHeader = findColumnHeader(headers, columnMapping, 'minimumStock', ['minimumquantity', 'minimumstock', 'minstock', 'minqty', 'reorderlevel']);
  const restockTargetHeader = findColumnHeader(headers, columnMapping, 'restockTarget', ['restocktarget', 'targetstock', 'targetqty']);
  const expiryHeader = findColumnHeader(headers, columnMapping, 'expiryDate', ['expirydate', 'expiry', 'expdate']);

  if (!qtyHeader || (!skuHeader && !nameHeader)) {
    throw new HttpError(
      400,
      'Required columns missing. Ensure your spreadsheet includes "Product Name" (with "Company Name") and "Quantity", or "SKU" and "Quantity".',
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
      include: { unit: true, category: true, subcategoryRef: true },
    });
    const productBySku = new Map(allProducts.map((p) => [p.sku.toUpperCase(), p]));
    const productsByCompanyNameKey = new Map<string, typeof allProducts>();
    const productsByNameKey = new Map<string, typeof allProducts>();

    for (const p of allProducts) {
      const ck = `${normalizeMatchKey(p.companyName)}::${normalizeMatchKey(p.name)}`;
      const cList = productsByCompanyNameKey.get(ck) ?? [];
      cList.push(p);
      productsByCompanyNameKey.set(ck, cList);

      const nk = normalizeMatchKey(p.name);
      const nList = productsByNameKey.get(nk) ?? [];
      nList.push(p);
      productsByNameKey.set(nk, nList);
    }

    const isSkuModeSheet = Boolean(skuHeader && !companyHeader);
    const seenSkus = new Map<string, number>();
    const seenCompanyNames = new Map<string, number>();
    let matchedRows = 0;
    let unmatchedRows = 0;
    let newProductsCount = 0;
    let ambiguousRowsCount = 0;
    let invalidRows = 0;
    let duplicateSkuRows = 0;

    const previewRowInputs: Array<{
      rowNumber: number;
      rawSku: string | null;
      rawName: string | null;
      rawCompany: string | null;
      rawCategory: string | null;
      rawSubcategory: string | null;
      matchedProductId: string | null;
      matchedProductNumber: number | null;
      matchedProductName: string | null;
      matchedCompanyName: string | null;
      unitAbbreviation: string | null;
      existingQuantity: number | null;
      uploadedQuantity: number | null;
      proposedQuantity: number | null;
      deltaQuantity: number | null;
      proposedHealth: ReturnType<typeof computeStockHealth> | null;
      matchStatus: 'MATCHED' | 'NEW_PRODUCT' | 'AMBIGUOUS' | 'DUPLICATE_ROW' | 'UNMATCHED' | 'DUPLICATE_SKU' | 'INVALID';
      candidates: BulkUploadCandidateDto[];
      validationError: string | null;
      rawRowJson: Record<string, unknown>;
    }> = [];

    records.forEach((rawObj, idx) => {
      const rowNumber = idx + 2;
      const rawSku = skuHeader ? (rawObj[skuHeader] ?? '').trim().toUpperCase() : '';
      const rawName = nameHeader ? (rawObj[nameHeader] ?? '').trim() : '';
      const rawCompany = companyHeader ? (rawObj[companyHeader] ?? '').trim() : '';
      const rawCategory = categoryHeader ? (rawObj[categoryHeader] ?? '').trim() : '';
      const rawSubcategory = subcategoryHeader ? (rawObj[subcategoryHeader] ?? '').trim() : '';
      const rawQtyStr = (rawObj[qtyHeader] ?? '').trim();

      const errors: string[] = [];
      let uploadedQty: number | null = null;

      if (isSkuModeSheet) {
        if (!rawSku) errors.push('Missing SKU');
      } else if (!rawSku && !rawName) {
        errors.push('Missing Product Name (or SKU)');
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

      if (minStockHeader && rawObj[minStockHeader]) {
        const ms = Number(rawObj[minStockHeader]);
        if (!Number.isFinite(ms) || ms < 0) {
          errors.push('Invalid minimum quantity');
        }
      }

      if (restockTargetHeader && rawObj[restockTargetHeader]) {
        const rt = Number(rawObj[restockTargetHeader]);
        if (!Number.isFinite(rt) || rt < 0) {
          errors.push('Invalid restock target');
        }
      }

      if (expiryHeader && rawObj[expiryHeader]) {
        const d = new Date(rawObj[expiryHeader]);
        if (Number.isNaN(d.getTime())) {
          errors.push('Invalid expiry date format (use YYYY-MM-DD)');
        }
      }

      let matched: (typeof allProducts)[number] | undefined;
      let candidates: BulkUploadCandidateDto[] = [];
      let matchStatus: BulkUploadRowPreviewDto['matchStatus'] = 'INVALID';

      if (rawSku && seenSkus.has(rawSku)) {
        matchStatus = 'DUPLICATE_SKU';
        errors.push(`Duplicate SKU in sheet (first appeared at row ${seenSkus.get(rawSku)})`);
        duplicateSkuRows++;
      } else if (!rawSku && rawName) {
        const dedupeKey = `${normalizeMatchKey(rawCompany)}::${normalizeMatchKey(rawName)}`;
        if (seenCompanyNames.has(dedupeKey)) {
          matchStatus = 'DUPLICATE_ROW';
          errors.push(`Duplicate product row in sheet (first appeared at row ${seenCompanyNames.get(dedupeKey)})`);
          duplicateSkuRows++;
        } else {
          seenCompanyNames.set(dedupeKey, rowNumber);
        }
      } else if (rawSku) {
        seenSkus.set(rawSku, rowNumber);
      }

      if (matchStatus !== 'DUPLICATE_SKU' && matchStatus !== 'DUPLICATE_ROW') {
        if (rawSku) {
          matched = productBySku.get(rawSku);
        }

        if (!matched && !isSkuModeSheet && rawName) {
          if (rawCompany) {
            const pairHits =
              productsByCompanyNameKey.get(
                `${normalizeMatchKey(rawCompany)}::${normalizeMatchKey(rawName)}`
              ) ?? [];
            if (pairHits.length === 1) {
              matched = pairHits[0];
            } else if (pairHits.length > 1) {
              candidates = pairHits.map((c) => ({
                productId: c.id,
                productNumber: (c as { productNumber?: number }).productNumber ?? 0,
                name: c.name,
                companyName: c.companyName,
                unitAbbreviation: c.unit.abbreviation,
                currentQuantity: fromMilliUnits(toMilliUnits(toNum(c.currentQuantity))),
              }));
            }
          } else {
            const nameHits = productsByNameKey.get(normalizeMatchKey(rawName)) ?? [];
            if (nameHits.length === 1) {
              matched = nameHits[0];
            } else if (nameHits.length > 1) {
              candidates = nameHits.map((c) => ({
                productId: c.id,
                productNumber: (c as { productNumber?: number }).productNumber ?? 0,
                name: c.name,
                companyName: c.companyName,
                unitAbbreviation: c.unit.abbreviation,
                currentQuantity: fromMilliUnits(toMilliUnits(toNum(c.currentQuantity))),
              }));
            }
          }
        }

        if (matched && uploadedQty !== null && !matched.unit.allowDecimal && !Number.isInteger(uploadedQty)) {
          errors.push(`Unit "${matched.unit.abbreviation}" only accepts whole numbers`);
        }

        if (errors.length > 0) {
          matchStatus = 'INVALID';
          invalidRows++;
        } else if (candidates.length > 1) {
          matchStatus = 'AMBIGUOUS';
          ambiguousRowsCount++;
        } else if (matched) {
          matchStatus = 'MATCHED';
          matchedRows++;
        } else if (rawSku && !companyHeader) {
          // Preserve legacy SKU-only upload status for automated tests
          matchStatus = 'UNMATCHED';
          unmatchedRows++;
        } else {
          matchStatus = 'NEW_PRODUCT';
          newProductsCount++;
          unmatchedRows++;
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
      } else if (uploadedQty !== null && (matchStatus === 'NEW_PRODUCT' || matchStatus === 'UNMATCHED')) {
        proposedQty = uploadedQty;
        deltaQty = uploadedQty;
        const previewMin = minStockHeader && rawObj[minStockHeader] && Number.isFinite(Number(rawObj[minStockHeader]))
          ? Number(rawObj[minStockHeader])
          : 5;
        proposedHealth = computeStockHealth(uploadedQty, previewMin, resolveCriticalThreshold(previewMin));
      }

      previewRowInputs.push({
        rowNumber,
        rawSku: rawSku || null,
        rawName: rawName || null,
        rawCompany: rawCompany || null,
        rawCategory: rawCategory || null,
        rawSubcategory: rawSubcategory || null,
        matchedProductId: matched?.id ?? null,
        matchedProductNumber: matched ? ((matched as { productNumber?: number }).productNumber ?? null) : null,
        matchedProductName: matched?.name ?? null,
        matchedCompanyName: matched?.companyName ?? null,
        unitAbbreviation: matched?.unit.abbreviation ?? (unitHeader ? (rawObj[unitHeader] ?? '').trim() || null : null),
        existingQuantity: existingQty,
        uploadedQuantity: uploadedQty,
        proposedQuantity: proposedQty,
        deltaQuantity: deltaQty,
        proposedHealth,
        matchStatus,
        candidates,
        validationError: errors.length > 0 ? errors.join('; ') : null,
        rawRowJson: {
          ...rawObj,
          _normalized: {
            sku: rawSku || undefined,
            name: rawName || undefined,
            companyName: rawCompany || undefined,
            category: rawCategory || undefined,
            subcategory: rawSubcategory || undefined,
            unit: unitHeader ? (rawObj[unitHeader] ?? '').trim() || undefined : undefined,
            brandName: brandHeader ? (rawObj[brandHeader] ?? '').trim() || undefined : undefined,
            purchasePrice: purchasePriceHeader ? (rawObj[purchasePriceHeader] ?? '').trim() || undefined : undefined,
            sellingPrice: sellingPriceHeader ? (rawObj[sellingPriceHeader] ?? '').trim() || undefined : undefined,
            minimumStock: minStockHeader ? (rawObj[minStockHeader] ?? '').trim() || undefined : undefined,
            restockTarget: restockTargetHeader ? (rawObj[restockTargetHeader] ?? '').trim() || undefined : undefined,
            expiryDate: expiryHeader ? (rawObj[expiryHeader] ?? '').trim() || undefined : undefined,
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
            rawCompany: r.rawCompany,
            rawCategory: r.rawCategory,
            rawSubcategory: r.rawSubcategory,
            matchedProductId: r.matchedProductId,
            existingQuantity: r.existingQuantity,
            uploadedQuantity: r.uploadedQuantity,
            proposedQuantity: r.proposedQuantity,
            deltaQuantity: r.deltaQuantity,
            matchStatus: r.matchStatus,
            candidateIdsJson: r.candidates.length > 0 ? (r.candidates as unknown as object) : undefined,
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

    const mappedRows: BulkUploadRowPreviewDto[] = uploadRecord.rows.map((r: any, i: number) => ({
      id: r.id,
      rowNumber: r.rowNumber,
      rawSku: r.rawSku,
      rawName: r.rawName,
      rawCompany: r.rawCompany ?? previewRowInputs[i]?.rawCompany ?? null,
      rawCategory: r.rawCategory ?? previewRowInputs[i]?.rawCategory ?? null,
      rawSubcategory: r.rawSubcategory ?? previewRowInputs[i]?.rawSubcategory ?? null,
      matchedProductId: r.matchedProductId,
      matchedProductNumber: r.matchedProduct?.productNumber ?? previewRowInputs[i]?.matchedProductNumber ?? null,
      matchedProductName: r.matchedProduct?.name ?? null,
      matchedCompanyName: r.matchedProduct?.companyName ?? previewRowInputs[i]?.matchedCompanyName ?? null,
      unitAbbreviation: r.matchedProduct?.unit.abbreviation ?? previewRowInputs[i]?.unitAbbreviation ?? null,
      existingQuantity: r.existingQuantity !== null ? toNum(r.existingQuantity) : null,
      uploadedQuantity: r.uploadedQuantity !== null ? toNum(r.uploadedQuantity) : null,
      proposedQuantity: r.proposedQuantity !== null ? toNum(r.proposedQuantity) : null,
      deltaQuantity: r.deltaQuantity !== null ? toNum(r.deltaQuantity) : null,
      proposedHealth: previewRowInputs[i]?.proposedHealth ?? null,
      matchStatus: r.matchStatus as BulkUploadRowPreviewDto['matchStatus'],
      candidates: (Array.isArray(r.candidateIdsJson) ? r.candidateIdsJson : previewRowInputs[i]?.candidates ?? []) as BulkUploadCandidateDto[],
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
        newProductsCount,
        ambiguousRowsCount,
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
  defaultSubcategoryId?: string;
  defaultUnitId?: string;
  resolutions?: Record<string, { action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP'; productId?: string }>;
  ipAddress?: string;
}): Promise<BulkUploadRecordDto> {
  const { actor, uploadId, createMissingProducts } = params;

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

    const willCreateAny = upload.rows.some((r: any) => {
      const res = params.resolutions?.[r.id] ?? params.resolutions?.[String(r.rowNumber)];
      if (res?.action === 'CREATE_NEW') return true;
      return createMissingProducts && (r.matchStatus === 'NEW_PRODUCT' || r.matchStatus === 'UNMATCHED');
    });

    if (willCreateAny && !actor.staff?.isSuperAdmin && !hasPermission(actor.staff?.permissions, 'inventory.create')) {
      throw new HttpError(
        403,
        'You lack inventory.create permission required to auto-create new products from spreadsheets.',
        'MISSING_PERMISSION'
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

    const [settings, allCategories, allUnits, fallbackCategory, fallbackUnit] = await Promise.all([
      tx.inventorySetting.findUnique({ where: { key: 'default' } }),
      tx.inventoryCategory.findMany({ where: { isActive: true } }),
      tx.inventoryUnit.findMany(),
      (params.defaultCategoryId
        ? tx.inventoryCategory.findUnique({ where: { id: params.defaultCategoryId } })
        : tx.inventoryCategory.findFirst({ where: { parentId: null }, orderBy: { displayOrder: 'asc' } })),
      (params.defaultUnitId
        ? tx.inventoryUnit.findUnique({ where: { id: params.defaultUnitId } })
        : tx.inventoryUnit.findUnique({ where: { code: 'pieces' } })),
    ]);

    const expiryWarningDays = settings?.expiryWarningDays ?? 14;
    const categoryByNormalizedName = new Map(
      allCategories.map((c) => [normalizeMatchKey(c.name), c])
    );
    const unitByNormalized = new Map<string, (typeof allUnits)[number]>();
    for (const u of allUnits) {
      unitByNormalized.set(normalizeMatchKey(u.code), u);
      unitByNormalized.set(normalizeMatchKey(u.name), u);
      unitByNormalized.set(normalizeMatchKey(u.abbreviation), u);
    }

    let successfulRows = 0;
    let failedRows = 0;
    let increases = 0;
    let decreases = 0;

    for (const row of upload.rows as any[]) {
      if (row.matchStatus === 'INVALID' || row.matchStatus === 'DUPLICATE_SKU' || row.matchStatus === 'DUPLICATE_ROW') {
        failedRows++;
        continue;
      }

      const resolution = params.resolutions?.[row.id] ?? params.resolutions?.[String(row.rowNumber)];
      if (resolution?.action === 'SKIP') {
        failedRows++;
        continue;
      }

      const uploadedQty = row.uploadedQuantity !== null ? toNum(row.uploadedQuantity) : null;
      if (uploadedQty === null || uploadedQty < 0) {
        failedRows++;
        continue;
      }

      const targetProductId =
        resolution?.action === 'USE_EXISTING' && resolution.productId
          ? resolution.productId
          : row.matchedProductId;

      if (
        (row.matchStatus === 'MATCHED' || (resolution?.action === 'USE_EXISTING' && resolution.productId)) &&
        targetProductId
      ) {
        const liveProduct = await tx.inventoryProduct.findUnique({
          where: { id: targetProductId },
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

        const normalized = ((row.rawRowJson as Record<string, unknown>)?._normalized ?? {}) as Record<
          string,
          string | undefined
        >;
        const optionalCostUpdate =
          normalized.purchasePrice && Number.isFinite(Number(normalized.purchasePrice))
            ? { purchaseCost: fromPaise(toPaise(normalized.purchasePrice)), lastPurchasePrice: fromPaise(toPaise(normalized.purchasePrice)) }
            : {};
        const optionalMinUpdate =
          normalized.minimumStock && Number.isFinite(Number(normalized.minimumStock))
            ? { minimumStock: fromMilliUnits(toMilliUnits(normalized.minimumStock)) }
            : {};
        const optionalRestockUpdate =
          normalized.restockTarget && Number.isFinite(Number(normalized.restockTarget))
            ? { restockTarget: fromMilliUnits(toMilliUnits(normalized.restockTarget)) }
            : {};

        const updatedProduct = await tx.inventoryProduct.update({
          where: { id: liveProduct.id },
          data: {
            currentQuantity: finalQty,
            ...optionalCostUpdate,
            ...optionalMinUpdate,
            ...optionalRestockUpdate,
            version: { increment: 1 },
            lastStockUpdatedAt: new Date(),
            lastEditedById: actor.id,
          },
        });

        await tx.inventoryStockMovement.create({
          data: {
            productId: liveProduct.id,
            productNameSnapshot: liveProduct.name,
            companyNameSnapshot: liveProduct.companyName,
            productNumberSnapshot: (liveProduct as { productNumber?: number }).productNumber ?? 0,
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
            matchedProductId: liveProduct.id,
            matchStatus: 'MATCHED',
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
        (row.matchStatus === 'NEW_PRODUCT' ||
          row.matchStatus === 'UNMATCHED' ||
          resolution?.action === 'CREATE_NEW') &&
        (createMissingProducts || resolution?.action === 'CREATE_NEW') &&
        row.rawName &&
        fallbackCategory &&
        fallbackUnit
      ) {
        const normalized = ((row.rawRowJson as Record<string, unknown>)?._normalized ?? {}) as Record<
          string,
          string | undefined
        >;
        const rawCompanyName =
          normalized.companyName?.trim() || row.rawCompany?.trim() || 'Ruchiloka House';
        const resolvedCatMatch = normalized.category
          ? categoryByNormalizedName.get(normalizeMatchKey(normalized.category))
          : null;
        const resolvedSubMatch = normalized.subcategory
          ? categoryByNormalizedName.get(normalizeMatchKey(normalized.subcategory))
          : null;
        const resolvedUnitMatch = normalized.unit
          ? unitByNormalized.get(normalizeMatchKey(normalized.unit))
          : null;

        const targetPrimaryCat =
          (resolvedCatMatch?.parentId
            ? allCategories.find((c) => c.id === resolvedCatMatch.parentId)
            : resolvedCatMatch) ??
          (resolvedSubMatch?.parentId
            ? allCategories.find((c) => c.id === resolvedSubMatch.parentId)
            : null) ??
          fallbackCategory;

        const targetSubCatId =
          resolvedSubMatch?.id ??
          (resolvedCatMatch?.parentId ? resolvedCatMatch.id : null) ??
          params.defaultSubcategoryId ??
          null;
        const targetSubCatName =
          resolvedSubMatch?.name ??
          (resolvedCatMatch?.parentId ? resolvedCatMatch.name : normalized.subcategory?.trim() || null);
        const targetUnit = resolvedUnitMatch ?? fallbackUnit;

        const purchaseCost = normalized.purchasePrice ? fromPaise(toPaise(normalized.purchasePrice)) : 0;
        const sellingPrice = normalized.sellingPrice ? fromPaise(toPaise(normalized.sellingPrice)) : 0;
        const minStock = normalized.minimumStock ? fromMilliUnits(toMilliUnits(normalized.minimumStock)) : 5;
        const restockTarget = normalized.restockTarget ? fromMilliUnits(toMilliUnits(normalized.restockTarget)) : null;

        const created = await tx.inventoryProduct.create({
          data: {
            name: row.rawName,
            sku: row.rawSku || buildGeneratedSku(),
            imageUrl: null,
            categoryId: targetPrimaryCat.id,
            subcategoryId: targetSubCatId,
            subcategory: targetSubCatName,
            unitId: targetUnit.id,
            companyName: rawCompanyName,
            brandName: normalized.brandName?.trim() || rawCompanyName,
            purchaseCost,
            lastPurchasePrice: purchaseCost,
            averagePurchaseCost: purchaseCost,
            sellingPrice,
            openingQuantity: uploadedQty,
            currentQuantity: uploadedQty,
            minimumStock: minStock,
            criticalStock: resolveCriticalThreshold(minStock),
            restockTarget,
            lastStockUpdatedAt: new Date(),
            createdById: actor.id,
            lastEditedById: actor.id,
          },
        });

        if (uploadedQty > 0) {
          await tx.inventoryStockMovement.create({
            data: {
              productId: created.id,
              productNameSnapshot: created.name,
              companyNameSnapshot: created.companyName,
              productNumberSnapshot: (created as { productNumber?: number }).productNumber ?? 0,
              movementType: StockMovementType.OPENING_STOCK,
              previousQuantity: 0,
              quantityChange: uploadedQty,
              finalQuantity: uploadedQty,
              unitCostAtTime: purchaseCost,
              reason: `New product added via bulk upload (${upload.uploadCode})`,
              uploadId: upload.id,
              employeeId: actor.id,
              employeeEmail: actor.email,
            },
          });
          increases++;
        }

        await syncAlertsForProduct(tx, created, targetUnit.abbreviation, expiryWarningDays);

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
      newProductsCount: finalUpload.rows.filter((r) => r.matchStatus === 'NEW_PRODUCT').length,
      ambiguousRowsCount: finalUpload.rows.filter((r) => r.matchStatus === 'AMBIGUOUS').length,
      invalidRows: finalUpload.rows.filter((r) => r.matchStatus === 'INVALID').length,
      duplicateSkuRows: finalUpload.rows.filter((r) => r.matchStatus === 'DUPLICATE_SKU' || r.matchStatus === 'DUPLICATE_ROW').length,
      successfulRows: finalUpload.successfulRows,
      failedRows: finalUpload.failedRows,
      stockIncreasesCount: finalUpload.stockIncreasesCount,
      stockDecreasesCount: finalUpload.stockDecreasesCount,
      uploadedByEmail: finalUpload.uploadedBy.email,
      approvedByEmail: finalUpload.approvedBy?.email ?? null,
      confirmedAt: finalUpload.confirmedAt?.toISOString() ?? null,
      errorSummary: finalUpload.errorSummary,
      createdAt: finalUpload.createdAt.toISOString(),
      rows: finalUpload.rows.map((r: any) => ({
        id: r.id,
        rowNumber: r.rowNumber,
        rawSku: r.rawSku,
        rawName: r.rawName,
        rawCompany: r.rawCompany ?? null,
        rawCategory: r.rawCategory ?? null,
        rawSubcategory: r.rawSubcategory ?? null,
        matchedProductId: r.matchedProductId,
        matchedProductNumber: r.matchedProduct?.productNumber ?? null,
        matchedProductName: r.matchedProduct?.name ?? null,
        matchedCompanyName: r.matchedProduct?.companyName ?? null,
        unitAbbreviation: r.matchedProduct?.unit.abbreviation ?? null,
        existingQuantity: r.existingQuantity !== null ? toNum(r.existingQuantity) : null,
        uploadedQuantity: r.uploadedQuantity !== null ? toNum(r.uploadedQuantity) : null,
        proposedQuantity: r.proposedQuantity !== null ? toNum(r.proposedQuantity) : null,
        deltaQuantity: r.deltaQuantity !== null ? toNum(r.deltaQuantity) : null,
        proposedHealth: null,
        matchStatus: r.matchStatus as BulkUploadRowPreviewDto['matchStatus'],
        candidates: (Array.isArray(r.candidateIdsJson) ? r.candidateIdsJson : []) as BulkUploadCandidateDto[],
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

    return uploads.map((u: any) => ({
      id: u.id,
      uploadCode: u.uploadCode,
      fileName: u.fileName,
      uploadMode: u.uploadMode,
      status: u.status,
      totalRows: u.totalRows,
      matchedRows: u.matchedRows,
      unmatchedRows: u.unmatchedRows,
      newProductsCount: u.newProductsCount ?? 0,
      ambiguousRowsCount: u.ambiguousRowsCount ?? 0,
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
    { header: 'Company Name', key: 'rawCompany', width: 22 },
    { header: 'Product Name', key: 'rawName', width: 26 },
    { header: 'Product #', key: 'matchedNumber', width: 12 },
    { header: 'Matched Product', key: 'matchedName', width: 26 },
    { header: 'SKU (If Any)', key: 'sku', width: 16 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Previous Qty', key: 'existingQty', width: 14 },
    { header: 'Uploaded Qty', key: 'uploadedQty', width: 14 },
    { header: 'Final Qty', key: 'proposedQty', width: 14 },
    { header: 'Delta', key: 'deltaQty', width: 12 },
    { header: 'Applied', key: 'applied', width: 10 },
    { header: 'Notes / Validation Errors', key: 'error', width: 38 },
  ];

  for (const r of upload.rows as any[]) {
    sheet.addRow({
      rowNumber: r.rowNumber,
      rawCompany: r.rawCompany ?? r.matchedProduct?.companyName ?? '',
      rawName: r.rawName ?? '',
      matchedNumber: r.matchedProduct?.productNumber ?? '',
      matchedName: r.matchedProduct?.name ?? '',
      sku: r.rawSku ?? '',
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
