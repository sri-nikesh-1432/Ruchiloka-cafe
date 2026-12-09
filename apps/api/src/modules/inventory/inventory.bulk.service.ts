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
  type InventoryImportDuplicateStrategy,
  type InventoryImportFieldKey,
  type WorkbookAnalysisDto,
} from '@ruchiloka/shared';
import {
  assertRecordBranchAccess,
  resolveAuthorizedBranchScope,
  resolveWriteBranchId,
} from '../../lib/branchScope';
import { sha256Hex } from '../../lib/crypto';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import { syncAlertsForProduct, toNum } from './inventory.helpers';
import {
  MAX_IMPORT_ROWS,
  analyzeWorkbook,
  parseLooseDate,
  parseLooseNumber,
  prepareImport,
  type PreparedImport,
} from './inventory.importer';

const MAX_BULK_ROWS = MAX_IMPORT_ROWS;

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
    category: 'Cleaning & Housekeeping',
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

function buildGeneratedSku(): string {
  return `PRD-${Date.now().toString(36).toUpperCase().slice(-5)}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export async function inspectBulkInventoryWorkbook(file: Express.Multer.File): Promise<WorkbookAnalysisDto> {
  return analyzeWorkbook(file.originalname, file.buffer);
}

export async function previewBulkInventoryUpload(params: {
  actor: AuthenticatedRequestUser;
  file: Express.Multer.File;
  uploadMode: BulkUploadMode;
  branchId?: string;
  columnMapping?: Record<string, string>;
  sheetName?: string;
  headerRowIndex?: number;
  duplicateStrategy?: InventoryImportDuplicateStrategy;
}): Promise<{
  upload: BulkUploadRecordDto;
  detectedHeaders: string[];
  duplicateWarning: string | null;
  warnings: string[];
  analysis: WorkbookAnalysisDto;
  mapping: Partial<Record<InventoryImportFieldKey, string>>;
  sheetName: string;
  headerRowIndex: number;
}> {
  const { actor, file, uploadMode, branchId, columnMapping, sheetName, headerRowIndex } = params;
  const writeBranchId = resolveWriteBranchId(actor, branchId);
  const prepared: PreparedImport = await prepareImport(file.originalname, file.buffer, {
    sheetName,
    headerRowIndex,
    columnMapping,
  });
  const { headers, records } = prepared;
  const mapping = prepared.mapping;
  const duplicateStrategy: InventoryImportDuplicateStrategy =
    params.duplicateStrategy ?? 'REVIEW';
  const fileHash = sha256Hex(file.buffer);

  const skuHeader = mapping.sku ? 'sku' : null;
  const nameHeader = mapping.name ? 'name' : null;
  const companyHeader = mapping.companyName ? 'companyName' : null;
  const categoryHeader = mapping.category ? 'category' : null;
  const subcategoryHeader = mapping.subcategory ? 'subcategory' : null;
  const unitHeader = mapping.unit ? 'unit' : null;
  const qtyHeader = 'quantity';
  const purchasePriceHeader = mapping.purchasePrice ? 'purchasePrice' : null;
  const sellingPriceHeader = mapping.sellingPrice ? 'sellingPrice' : null;
  const brandHeader = mapping.brandName ? 'brandName' : null;
  const minStockHeader = mapping.minimumStock ? 'minimumStock' : null;
  const restockTargetHeader = mapping.restockTarget ? 'restockTarget' : null;
  const expiryHeader = mapping.expiryDate ? 'expiryDate' : null;
  const barcodeHeader = mapping.barcode ? 'barcode' : null;

  return runWithRbacContext(
    actor,
    async (tx) => {
      const priorSameFile = await tx.inventoryUpload.findFirst({
        where: {
          branchId: writeBranchId,
          fileHash,
          uploadMode,
          status: BulkUploadStatus.CONFIRMED,
        },
        orderBy: { confirmedAt: 'desc' },
      });

      const allProducts = await tx.inventoryProduct.findMany({
        where: { branchId: writeBranchId },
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

    const productByBarcode = new Map<string, (typeof allProducts)[number]>();
    for (const product of allProducts) {
      if (product.barcode) productByBarcode.set(product.barcode.trim().toUpperCase(), product);
    }

    const normalizeName = (value: string) => normalizeMatchKey(value);
    const nameSimilarity = (a: string, b: string): number => {
      if (!a || !b) return 0;
      if (a === b) return 1;
      const pairs = (value: string) => {
        const out: string[] = [];
        for (let i = 0; i < value.length - 1; i++) out.push(value.slice(i, i + 2));
        return out;
      };
      const aPairs = pairs(a);
      const bPairs = pairs(b);
      if (aPairs.length === 0 || bPairs.length === 0) return 0;
      const counts = new Map<string, number>();
      for (const pair of aPairs) counts.set(pair, (counts.get(pair) ?? 0) + 1);
      let overlap = 0;
      for (const pair of bPairs) {
        const remaining = counts.get(pair) ?? 0;
        if (remaining > 0) {
          overlap++;
          counts.set(pair, remaining - 1);
        }
      }
      return (2 * overlap) / (aPairs.length + bPairs.length);
    };

    // Detect repeated products before matching so a repeated row is never counted twice.
    const duplicateGroups = new Map<string, number[]>();
    records.forEach((record, idx) => {
      const sku = skuHeader ? (record[skuHeader] ?? '').trim().toUpperCase() : '';
      const name = nameHeader ? (record[nameHeader] ?? '').trim() : '';
      const company = companyHeader ? (record[companyHeader] ?? '').trim() : '';
      const barcode = barcodeHeader ? (record[barcodeHeader] ?? '').trim().toUpperCase() : '';
      const key = sku
        ? `sku::${sku}`
        : name
          ? `name::${normalizeMatchKey(company)}::${normalizeMatchKey(name)}`
          : barcode
            ? `barcode::${barcode}`
            : '';
      if (!key) return;
      const list = duplicateGroups.get(key) ?? [];
      list.push(idx);
      duplicateGroups.set(key, list);
    });

    const duplicatePolicyWarnings: string[] = [];
    const effectiveStrategy: InventoryImportDuplicateStrategy =
      duplicateStrategy === 'COMBINE' && uploadMode === BulkUploadMode.REPLACEMENT
        ? 'REVIEW'
        : duplicateStrategy;
    if (duplicateStrategy === 'COMBINE' && uploadMode === BulkUploadMode.REPLACEMENT) {
      duplicatePolicyWarnings.push(
        'Duplicate rows cannot be combined in replacement mode because the correct closing quantity is ambiguous. Review or exclude them individually.'
      );
    }

    const duplicatePlan = new Map<
      number,
      { primary: boolean; duplicateOfRow: number | null; combinedQty: number | null }
    >();
    for (const [, indexes] of duplicateGroups) {
      if (indexes.length < 2) continue;
      const groupRowNumbers = indexes.map((i) => prepared.rowNumbers[i] ?? i + 2);
      const firstIdx = indexes[0];
      const lastIdx = indexes[indexes.length - 1];

      if (effectiveStrategy === 'COMBINE') {
        let sum = 0;
        let allValid = true;
        for (const i of indexes) {
          const qty = parseLooseNumber(records[i].quantity ?? '');
          if (qty === null || qty < 0) {
            allValid = false;
            break;
          }
          sum += qty;
        }
        indexes.forEach((i) =>
          duplicatePlan.set(i, {
            primary: i === firstIdx,
            duplicateOfRow: i === firstIdx ? null : groupRowNumbers[0],
            combinedQty:
              i === firstIdx && allValid
                ? fromMilliUnits(toMilliUnits(sum))
                : null,
          })
        );
      } else if (effectiveStrategy === 'FIRST') {
        indexes.forEach((i) =>
          duplicatePlan.set(i, {
            primary: i === firstIdx,
            duplicateOfRow: i === firstIdx ? null : groupRowNumbers[0],
            combinedQty: null,
          })
        );
      } else if (effectiveStrategy === 'LAST') {
        indexes.forEach((i) =>
          duplicatePlan.set(i, {
            primary: i === lastIdx,
            duplicateOfRow: i === lastIdx ? null : groupRowNumbers[groupRowNumbers.length - 1],
            combinedQty: null,
          })
        );
      }
    }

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
      proposedFieldChanges: Array<{ field: string; from: string | null; to: string }>;
      duplicateOfRow: number | null;
    }> = [];

    records.forEach((rawObj, idx) => {
      const rowNumber = prepared.rowNumbers[idx] ?? idx + 2;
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

      const parsedQty = parseLooseNumber(rawQtyStr);
      if (rawQtyStr === '' || parsedQty === null) {
        errors.push(`Quantity must be a valid non-negative number (row ${rowNumber})`);
      } else {
        const roundedQty = fromMilliUnits(toMilliUnits(parsedQty));
        if (roundedQty < 0) {
          errors.push('Quantity cannot be negative');
        } else {
          uploadedQty = roundedQty;
        }
      }

      const purchasePriceValue = purchasePriceHeader
        ? parseLooseNumber(rawObj[purchasePriceHeader] ?? '')
        : null;
      if (purchasePriceHeader && (rawObj[purchasePriceHeader] ?? '').trim() && (purchasePriceValue === null || purchasePriceValue < 0)) {
        errors.push('Purchase price could not be interpreted as a valid amount');
      }

      const sellingPriceValue = sellingPriceHeader
        ? parseLooseNumber(rawObj[sellingPriceHeader] ?? '')
        : null;
      if (sellingPriceHeader && (rawObj[sellingPriceHeader] ?? '').trim() && (sellingPriceValue === null || sellingPriceValue < 0)) {
        errors.push('Selling price could not be interpreted as a valid amount');
      }

      if (minStockHeader && rawObj[minStockHeader]) {
        const ms = parseLooseNumber(rawObj[minStockHeader]);
        if (ms === null || ms < 0) {
          errors.push('Invalid minimum quantity');
        }
      }

      if (restockTargetHeader && rawObj[restockTargetHeader]) {
        const rt = parseLooseNumber(rawObj[restockTargetHeader]);
        if (rt === null || rt < 0) {
          errors.push('Invalid restock target');
        }
      }

      if (expiryHeader && rawObj[expiryHeader]) {
        if (!parseLooseDate(rawObj[expiryHeader])) {
          errors.push('Expiry date is invalid (use YYYY-MM-DD or DD/MM/YYYY)');
        }
      }

      const duplicatePlanEntry = duplicatePlan.get(idx) ?? null;
      const isSkippedDuplicate =
        effectiveStrategy !== 'REVIEW' && duplicatePlanEntry ? !duplicatePlanEntry.primary : false;
      if (
        effectiveStrategy === 'COMBINE' &&
        duplicatePlanEntry?.primary &&
        duplicatePlanEntry.combinedQty !== null
      ) {
        uploadedQty = duplicatePlanEntry.combinedQty;
      }

      let matched: (typeof allProducts)[number] | undefined;
      let candidates: BulkUploadCandidateDto[] = [];
      let fuzzySuggested = false;
      let matchStatus: BulkUploadRowPreviewDto['matchStatus'] = 'INVALID';

      if (isSkippedDuplicate) {
        matchStatus = rawSku ? 'DUPLICATE_SKU' : 'DUPLICATE_ROW';
        errors.push(
          effectiveStrategy === 'COMBINE'
            ? `Duplicate row merged into row ${duplicatePlanEntry?.duplicateOfRow}`
            : `Duplicate row skipped in favour of row ${duplicatePlanEntry?.duplicateOfRow}`
        );
        duplicateSkuRows++;
      } else if (rawSku && seenSkus.has(rawSku)) {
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

        if (!matched && barcodeHeader) {
          const rawBarcode = (rawObj[barcodeHeader] ?? '').trim().toUpperCase();
          if (rawBarcode) matched = productByBarcode.get(rawBarcode);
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

        // Fuzzy name matches are suggestions only: the administrator must confirm them.
        if (!matched && candidates.length === 0 && rawName && !isSkuModeSheet) {
          const target = normalizeName(rawName);
          const suggestionsFound = allProducts
            .map((product) => ({
              product,
              score: nameSimilarity(target, normalizeName(product.name)),
            }))
            .filter((entry) => entry.score >= 0.74)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5);

          if (suggestionsFound.length > 0) {
            candidates = suggestionsFound.map(({ product }) => ({
              productId: product.id,
              productNumber: (product as { productNumber?: number }).productNumber ?? 0,
              name: product.name,
              companyName: product.companyName,
              unitAbbreviation: product.unit.abbreviation,
              currentQuantity: fromMilliUnits(toMilliUnits(toNum(product.currentQuantity))),
            }));
            fuzzySuggested = true;
          }
        }

        if (matched && uploadedQty !== null && !matched.unit.allowDecimal && !Number.isInteger(uploadedQty)) {
          errors.push(`Unit "${matched.unit.abbreviation}" only accepts whole numbers`);
        }

        if (errors.length > 0) {
          matchStatus = 'INVALID';
          invalidRows++;
        } else if (candidates.length > 1 || (candidates.length > 0 && fuzzySuggested)) {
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

      const proposedFieldChanges: Array<{ field: string; from: string | null; to: string }> = [];
      if (matched) {
        const addChange = (field: string, from: string | null, to: string) => {
          const trimmed = to.trim();
          if (!trimmed) return;
          if (normalizeMatchKey(from ?? '') === normalizeMatchKey(trimmed)) return;
          proposedFieldChanges.push({ field, from: from ?? null, to: trimmed });
        };
        const addAmountChange = (field: string, from: number, to: number | null) => {
          if (to === null) return;
          if (Number(from.toFixed(3)) === Number(to.toFixed(3))) return;
          proposedFieldChanges.push({ field, from: String(from), to: String(to) });
        };

        addChange('Company', matched.companyName, rawCompany);
        addChange('Brand', matched.brandName, brandHeader ? rawObj[brandHeader] ?? '' : '');
        addChange('Category', matched.category?.name ?? '', rawCategory);
        if (unitHeader) addChange('Unit', matched.unit.name, rawObj[unitHeader] ?? '');
        addAmountChange('Purchase price', toNum(matched.purchaseCost), purchasePriceValue);
        addAmountChange('Selling price', toNum(matched.sellingPrice), sellingPriceValue);
        if (minStockHeader && (rawObj[minStockHeader] ?? '').trim()) {
          addAmountChange('Minimum stock', toNum(matched.minimumStock), parseLooseNumber(rawObj[minStockHeader]));
        }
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
        proposedFieldChanges,
        duplicateOfRow: duplicatePlanEntry?.duplicateOfRow ?? null,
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
        branchId: writeBranchId,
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
      proposedFieldChanges: previewRowInputs[i]?.proposedFieldChanges ?? [],
      duplicateOfRow: previewRowInputs[i]?.duplicateOfRow ?? null,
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
      warnings: [...prepared.warnings, ...duplicatePolicyWarnings],
      analysis: prepared.analysis,
      mapping,
      sheetName: prepared.sheetName,
      headerRowIndex: prepared.headerRowIndex,
    };
  },
  writeBranchId
  );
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
    assertRecordBranchAccess(actor, upload.branchId, 'Upload preview batch');
    const targetBranchId = upload.branchId ?? resolveWriteBranchId(actor);

    if (upload.status !== BulkUploadStatus.PREVIEWED) {
      throw new HttpError(
        409,
        `Upload batch ${upload.uploadCode} has already been ${upload.status.toLowerCase()}.`,
        'UPLOAD_ALREADY_PROCESSED'
      );
    }

    const unresolvedAmbiguous = (upload.rows as any[]).filter((row) => {
      if (row.matchStatus !== 'AMBIGUOUS') return false;
      const resolution =
        params.resolutions?.[row.id] ?? params.resolutions?.[String(row.rowNumber)];
      return !resolution;
    });
    if (unresolvedAmbiguous.length > 0) {
      throw new HttpError(
        409,
        `${unresolvedAmbiguous.length} row(s) look like an existing product but need your confirmation before importing. Choose the correct product, create a new one, or skip the row.`,
        'UNRESOLVED_AMBIGUITY',
        { rowNumbers: unresolvedAmbiguous.map((row) => row.rowNumber) }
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

    // Prevent duplicate execution of an identical previously confirmed spreadsheet in this branch
    const priorDuplicate = await tx.inventoryUpload.findFirst({
      where: {
        id: { not: upload.id },
        branchId: upload.branchId,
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
        if (
          !liveProduct ||
          !liveProduct.isActive ||
          (liveProduct.branchId && liveProduct.branchId !== targetBranchId)
        ) {
          failedRows++;
          await tx.inventoryUploadRow.update({
            where: { id: row.id },
            data: { validationError: 'Target product missing, archived, or belongs to another branch' },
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
        const optionalSellingUpdate =
          normalized.sellingPrice && Number.isFinite(Number(normalized.sellingPrice))
            ? { sellingPrice: fromPaise(toPaise(normalized.sellingPrice)) }
            : {};
        // Only overwrite descriptive fields when the sheet actually supplied a value.
        const optionalCompanyUpdate = normalized.companyName?.trim()
          ? { companyName: normalized.companyName.trim() }
          : {};
        const optionalBrandUpdate = normalized.brandName?.trim()
          ? { brandName: normalized.brandName.trim() }
          : {};
        const resolvedMappedCategory = normalized.category
          ? categoryByNormalizedName.get(normalizeMatchKey(normalized.category))
          : undefined;
        const optionalCategoryUpdate = resolvedMappedCategory
          ? { categoryId: resolvedMappedCategory.id }
          : {};
        const resolvedMappedUnit = normalized.unit
          ? unitByNormalized.get(normalizeMatchKey(normalized.unit))
          : undefined;
        const optionalUnitUpdate = resolvedMappedUnit ? { unitId: resolvedMappedUnit.id } : {};

        const updatedProduct = await tx.inventoryProduct.update({
          where: { id: liveProduct.id },
          data: {
            currentQuantity: finalQty,
            ...optionalCostUpdate,
            ...optionalSellingUpdate,
            ...optionalMinUpdate,
            ...optionalRestockUpdate,
            ...optionalCompanyUpdate,
            ...optionalBrandUpdate,
            ...optionalCategoryUpdate,
            ...optionalUnitUpdate,
            version: { increment: 1 },
            lastStockUpdatedAt: new Date(),
            lastEditedById: actor.id,
          },
        });

        await tx.inventoryStockMovement.create({
          data: {
            branchId: liveProduct.branchId ?? targetBranchId,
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

        // A category from the sheet that does not exist yet is created once, after review.
        let importedCategory: (typeof allCategories)[number] | null = null;
        if (normalized.category?.trim() && !resolvedCatMatch) {
          const categoryName = normalized.category.trim().slice(0, 80);
          const categorySlug = normalizeMatchKey(categoryName).slice(0, 60);
          if (categorySlug) {
            try {
              const createdCategory = await tx.inventoryCategory.create({
                data: {
                  name: categoryName,
                  slug: categorySlug,
                  groupKind: 'CUSTOM',
                  displayOrder: 100,
                },
              });
              importedCategory = createdCategory as (typeof allCategories)[number];
              allCategories.push(importedCategory);
              categoryByNormalizedName.set(
                normalizeMatchKey(categoryName),
                importedCategory
              );
            } catch {
              importedCategory = null;
            }
          }
        }

        const effectiveCatMatch = resolvedCatMatch ?? importedCategory;

        const targetPrimaryCat =
          (effectiveCatMatch?.parentId
            ? allCategories.find((c) => c.id === effectiveCatMatch.parentId)
            : effectiveCatMatch) ??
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
        const defaultMinStock = settings?.defaultMinimumStock
          ? toNum(settings.defaultMinimumStock)
          : 5;
        const minStock = normalized.minimumStock
          ? fromMilliUnits(toMilliUnits(normalized.minimumStock))
          : fromMilliUnits(toMilliUnits(defaultMinStock));
        const restockTarget = normalized.restockTarget ? fromMilliUnits(toMilliUnits(normalized.restockTarget)) : null;

        const created = await tx.inventoryProduct.create({
          data: {
            branchId: targetBranchId,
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
              branchId: targetBranchId,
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

export async function listBulkUploadHistory(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<BulkUploadRecordDto[]> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);
  return runWithRbacContext(
    actor,
    async (tx) => {
      const uploads = await tx.inventoryUpload.findMany({
        where: branchScope.branchId ? { branchId: branchScope.branchId } : undefined,
        include: {
          uploadedBy: { select: { email: true } },
          approvedBy: { select: { email: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
      });

      return uploads.map((u: any) => ({
        id: u.id,
        branchId: u.branchId ?? null,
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
    },
    branchScope.branchId
  );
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
  assertRecordBranchAccess(params.actor, upload.branchId, 'Upload record');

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
