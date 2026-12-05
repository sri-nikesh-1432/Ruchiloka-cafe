import * as XLSX from 'xlsx';
import {
  type ImportColumnSuggestionDto,
  type ImportSheetPreviewDto,
  type InventoryImportConfidence,
  type InventoryImportFieldKey,
  type WorkbookAnalysisDto,
} from '@ruchiloka/shared';
import { HttpError } from '../../lib/errors';

export const MAX_IMPORT_ROWS = 2500;
export const MAX_IMPORT_COLUMNS = 100;
export const MAX_IMPORT_SHEETS = 20;
const HEADER_SCAN_ROW_LIMIT = 20;

export type SpreadsheetMatrix = string[][];

interface ReadWorkbookResult {
  format: 'xlsx' | 'xls' | 'csv';
  fileName: string;
  sheets: Array<{ name: string; matrix: SpreadsheetMatrix }>;
  warnings: string[];
}

interface FieldDefinition {
  key: InventoryImportFieldKey;
  label: string;
  synonyms: string[];
  /** Common real-world labels that are genuinely ambiguous and need a human look. */
  ambiguous?: string[];
}

export const IMPORT_FIELD_DEFINITIONS: FieldDefinition[] = [
  {
    key: 'name',
    label: 'Product Name',
    synonyms: [
      'productname',
      'itemname',
      'product',
      'item',
      'items',
      'particulars',
      'article',
      'name',
      'stockitem',
      'material',
      'goods',
    ],
    ambiguous: ['description', 'itemdescription', 'productdescription'],
  },
  {
    key: 'sku',
    label: 'SKU / Product Code',
    synonyms: [
      'sku',
      'skucode',
      'itemcode',
      'productcode',
      'itemno',
      'productid',
      'articlecode',
      'partno',
      'partnumber',
      'code',
    ],
    ambiguous: ['code', 'id', 'productid'],
  },
  {
    key: 'barcode',
    label: 'Barcode',
    synonyms: ['barcode', 'barcodeno', 'barcodevalue', 'ean', 'eancode', 'upc', 'gtin'],
  },
  {
    key: 'companyName',
    label: 'Company',
    synonyms: [
      'company',
      'companyname',
      'manufacturer',
      'manufacturername',
      'mfr',
      'make',
      'producer',
      'vendorcompany',
      'marka',
    ],
  },
  {
    key: 'brandName',
    label: 'Brand',
    synonyms: ['brand', 'brandname', 'label', 'brandlabel'],
  },
  {
    key: 'category',
    label: 'Category',
    synonyms: [
      'category',
      'categoryname',
      'cat',
      'group',
      'department',
      'productgroup',
      'productcategory',
    ],
    ambiguous: ['group', 'department', 'type'],
  },
  {
    key: 'subcategory',
    label: 'Subcategory',
    synonyms: ['subcategory', 'subcategoryname', 'subgroup', 'subsection', 'subtype'],
  },
  {
    key: 'quantity',
    label: 'Stock Quantity',
    synonyms: [
      'quantity',
      'qty',
      'stock',
      'stockqty',
      'stockquantity',
      'closingstock',
      'closingbalance',
      'balance',
      'available',
      'availableqty',
      'onhand',
      'onhandqty',
      'instock',
      'currentstock',
      'count',
      'physicalstock',
      'received',
      'receivedqty',
      'receivedquantity',
      'purchaseqty',
      'openingbalance',
      'openingstock',
    ],
    ambiguous: ['stock', 'balance', 'available', 'received', 'count', 'openingbalance', 'openingstock'],
  },
  {
    key: 'unit',
    label: 'Unit',
    synonyms: ['unit', 'uom', 'unitname', 'measure', 'measurement', 'packsize', 'packing'],
    ambiguous: ['size', 'packsize'],
  },
  {
    key: 'purchasePrice',
    label: 'Purchase Price',
    synonyms: [
      'purchaseprice',
      'purchasecost',
      'costprice',
      'cost',
      'buyprice',
      'rateperunit',
      'landingcost',
      'unitprice',
      'rate',
      'price',
    ],
    ambiguous: ['rate', 'price', 'cost'],
  },
  {
    key: 'sellingPrice',
    label: 'Selling Price / MRP',
    synonyms: ['sellingprice', 'saleprice', 'mrp', 'retailprice', 'sellingrate', 'sp'],
    ambiguous: ['sp'],
  },
  {
    key: 'minimumStock',
    label: 'Minimum Stock',
    synonyms: [
      'minimumstock',
      'minstock',
      'minqty',
      'minimumquantity',
      'reorderlevel',
      'reorderpoint',
      'minlevel',
      'threshold',
    ],
  },
  {
    key: 'restockTarget',
    label: 'Restock Target',
    synonyms: ['restocktarget', 'targetstock', 'targetqty', 'targetquantity', 'maximumstock'],
  },
  {
    key: 'supplier',
    label: 'Supplier',
    synonyms: ['supplier', 'suppliername', 'vendor', 'party', 'dealer', 'distributor'],
  },
  {
    key: 'batch',
    label: 'Batch / Lot',
    synonyms: ['batch', 'batchno', 'batchnumber', 'lot', 'lotno', 'lotnumber'],
  },
  {
    key: 'expiryDate',
    label: 'Expiry Date',
    synonyms: ['expiry', 'expirydate', 'expdt', 'expdate', 'bestbefore', 'validtill', 'expireson'],
  },
  {
    key: 'description',
    label: 'Description',
    synonyms: ['description', 'productdetails', 'details', 'remarks', 'notes', 'comments'],
  },
];

const IGNORABLE_HEADERS = new Set([
  'srno',
  'sno',
  'slno',
  'serialno',
  'serialnumber',
  'no',
  'hsn',
  'hsncode',
  'gst',
  'gstin',
  'gstrate',
  'tax',
  'taxrate',
  'discount',
  'amount',
  'total',
  'totalamount',
  'imagename',
  'image',
  'photo',
  'picture',
]);

export function normalizeHeaderLabel(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function bigrams(value: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < value.length - 1; i++) out.push(value.slice(i, i + 2));
  return out;
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const aPairs = bigrams(a);
  const bPairs = bigrams(b);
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
}

function confidenceForSynonym(def: FieldDefinition, synonym: string): InventoryImportConfidence {
  return def.ambiguous?.includes(synonym) ? 'MEDIUM' : 'HIGH';
}

interface FieldMatch {
  field: InventoryImportFieldKey;
  confidence: InventoryImportConfidence;
  reason: string;
  score: number;
}

function matchHeaderToField(rawHeader: string): FieldMatch | null {
  const normalized = normalizeHeaderLabel(rawHeader);
  if (!normalized) return null;

  if (IGNORABLE_HEADERS.has(normalized)) {
    return { field: 'ignore', confidence: 'HIGH', reason: 'Non-inventory column', score: 100 };
  }

  let best: FieldMatch | null = null;

  for (const def of IMPORT_FIELD_DEFINITIONS) {
    for (const synonym of def.synonyms) {
      if (normalized === synonym) {
        const confidence = confidenceForSynonym(def, synonym);
        const score = confidence === 'HIGH' ? 100 : 80;
        if (!best || score > best.score) {
          best = {
            field: def.key,
            confidence,
            reason: confidence === 'HIGH' ? 'Recognised column name' : 'Common but ambiguous column name',
            score,
          };
        }
        continue;
      }

      const fuzzy = similarity(normalized, synonym);
      if (fuzzy >= 0.86) {
        const score = 70;
        if (!best || score > best.score) {
          best = {
            field: def.key,
            confidence: 'MEDIUM',
            reason: `Close to “${synonym}”`,
            score,
          };
        }
      } else if (fuzzy >= 0.7) {
        const score = 55;
        if (!best || score > best.score) {
          best = {
            field: def.key,
            confidence: 'LOW',
            reason: `Possibly “${synonym}”`,
            score,
          };
        }
      }

      const tokens = rawHeader
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 3);
      const synonymTokenMatch =
        tokens.some((token) => token === synonym || (synonym.length >= 5 && synonym.includes(token) && token.length >= 4));
      if (synonymTokenMatch) {
        const score = 60;
        if (!best || score > best.score) {
          best = {
            field: def.key,
            confidence: 'MEDIUM',
            reason: `Column mentions “${synonym}”`,
            score,
          };
        }
      }
    }
  }

  return best;
}

export function suggestColumnMappings(headers: string[]): ImportColumnSuggestionDto[] {
  const suggestions: ImportColumnSuggestionDto[] = [];
  const claimed = new Map<InventoryImportFieldKey, number>();

  headers.forEach((header, columnIndex) => {
    if (!header.trim()) {
      suggestions.push({
        columnIndex,
        header,
        field: 'ignore',
        confidence: 'HIGH',
        reason: 'Empty column',
      });
      return;
    }

    const match = matchHeaderToField(header);
    if (!match) {
      suggestions.push({
        columnIndex,
        header,
        field: 'ignore',
        confidence: 'LOW',
        reason: 'Not recognised — choose a field or ignore',
      });
      return;
    }

    if (match.field !== 'ignore') {
      const existing = claimed.get(match.field);
      if (existing !== undefined) {
        suggestions.push({
          columnIndex,
          header,
          field: 'ignore',
          confidence: 'LOW',
          reason: `Column ${existing + 1} already mapped to this field`,
        });
        return;
      }
      claimed.set(match.field, columnIndex);
    }

    suggestions.push({
      columnIndex,
      header,
      field: match.field,
      confidence: match.confidence,
      reason: match.reason,
    });
  });

  return suggestions;
}

function isNumericCell(value: string): boolean {
  return /^[₹$€£]?\s*-?\d[\d,.\s]*$/.test(value.trim());
}

interface HeaderDetectionResult {
  headerRowIndex: number;
  headers: string[];
  matchedLabels: number;
  confidence: InventoryImportConfidence;
  warnings: string[];
}

export function detectHeaderRow(matrix: SpreadsheetMatrix): HeaderDetectionResult {
  const warnings: string[] = [];
  const limit = Math.min(matrix.length, HEADER_SCAN_ROW_LIMIT);
  let best: { index: number; score: number; matched: number; headers: string[] } | null = null;

  for (let rowIndex = 0; rowIndex < limit; rowIndex++) {
    const row = matrix[rowIndex] ?? [];
    const cells = row.map((cell) => cell.trim());
    const nonEmpty = cells.filter((cell) => cell !== '');
    if (nonEmpty.length < 2) continue;

    const matched = nonEmpty.filter((cell) => {
      const match = matchHeaderToField(cell);
      return match && match.field !== 'ignore' && match.confidence !== 'LOW';
    }).length;
    const textRatio = nonEmpty.filter((cell) => !isNumericCell(cell)).length / nonEmpty.length;
    const score = matched * 5 + nonEmpty.length + textRatio * nonEmpty.length - rowIndex * 0.6;

    if (!best || score > best.score) {
      best = { index: rowIndex, score, matched, headers: cells };
    }
  }

  if (!best) {
    return {
      headerRowIndex: 1,
      headers: [],
      matchedLabels: 0,
      confidence: 'LOW',
      warnings: ['No readable header row was found in the first rows of this sheet.'],
    };
  }

  if (best.matched === 0) {
    warnings.push(
      'No familiar column names were detected. Choose the header row and map the columns manually.'
    );
  }

  return {
    headerRowIndex: best.index + 1,
    headers: best.headers,
    matchedLabels: best.matched,
    confidence: best.matched >= 2 ? 'HIGH' : best.matched === 1 ? 'MEDIUM' : 'LOW',
    warnings,
  };
}

/**
 * Decodes spreadsheet text from buffers produced by common desktop tools:
 * UTF-8 (with or without BOM), UTF-16LE/BE with BOM (Excel “Unicode Text”)
 * and anything else as UTF-8.
 */
function decodeSpreadsheetText(buffer: Buffer): string {
  if (buffer.length >= 2) {
    if (buffer[0] === 0xff && buffer[1] === 0xfe) {
      return buffer.subarray(2).toString('utf16le');
    }
    if (buffer[0] === 0xfe && buffer[1] === 0xff) {
      const swapped = Buffer.from(buffer.subarray(2));
      swapped.swap16();
      return swapped.toString('utf16le');
    }
  }
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  return buffer.toString('utf8');
}

function cellValueToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value).trim();
}

/**
 * Converts a SheetJS worksheet into a plain text matrix, capped so a workbook
 * with formatting painted across thousands of empty rows cannot exhaust memory.
 */
function matrixFromWorksheet(sheet: XLSX.WorkSheet): SpreadsheetMatrix {
  if (!sheet['!ref']) return [];

  let range: XLSX.Range;
  try {
    range = XLSX.utils.decode_range(sheet['!ref']);
  } catch {
    return [];
  }

  const cappedRange: XLSX.Range = {
    s: range.s,
    e: {
      r: Math.min(range.e.r, range.s.r + MAX_IMPORT_ROWS + HEADER_SCAN_ROW_LIMIT - 1),
      c: Math.min(range.e.c, range.s.c + MAX_IMPORT_COLUMNS - 1),
    },
  };

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: true,
    range: XLSX.utils.encode_range(cappedRange),
  });

  const matrix = rows.map((row) => {
    const cells: string[] = [];
    const width = Array.isArray(row) ? row.length : 0;
    for (let c = 0; c < width; c += 1) cells.push(cellValueToText(row[c]));
    return cells;
  });

  return trimTrailingEmptyCells(matrix);
}

function isZipSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)
  );
}

function isOleSignature(buffer: Buffer): boolean {
  const signature = buffer.subarray(0, 8).toString('hex');
  return signature === 'd0cf11e0a1b11ae1';
}

function looksLikeHtmlTable(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 4096).toString('utf8').toLowerCase();
  return head.includes('<table') || (head.includes('<html') && head.includes('<tr'));
}

/** Some very old .xls files are raw BIFF streams rather than OLE containers. */
function looksLikeBiffStream(buffer: Buffer): boolean {
  return (
    buffer.length >= 2 &&
    buffer[0] === 0x09 &&
    [0x00, 0x02, 0x04, 0x08].includes(buffer[1])
  );
}

/**
 * Turns a parser failure into an accurate, plain-language error instead of a
 * blanket “corrupted Excel” message.
 */
function unreadableSpreadsheetError(
  fileName: string,
  buffer: Buffer,
  cause: unknown
): HttpError {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  console.error(`[inventory-importer] Could not read ${ext || 'unknown'} file “${fileName}”`, cause);

  if (isOleSignature(buffer)) {
    if (ext === 'xlsx' || ext === 'xlsm') {
      return new HttpError(
        400,
        'This workbook is password-protected or encrypted. Open it, remove the password, then upload the saved copy — or export it as CSV.',
        'ENCRYPTED_WORKBOOK'
      );
    }
    return new HttpError(
      400,
      'This legacy .xls file could not be read. It may be damaged or password-protected. Re-save it as .xlsx or .csv from Excel and upload that instead.',
      'UNREADABLE_LEGACY_XLS'
    );
  }

  if (isZipSignature(buffer)) {
    return new HttpError(
      400,
      'This Excel file has a valid file structure but its contents could not be read. Re-save it from Excel as .xlsx, or export it as .csv, and upload the new file.',
      'XLSX_STRUCTURE_UNREADABLE'
    );
  }

  return new HttpError(
    400,
    'This file does not contain a readable spreadsheet table. It may be damaged, or saved as HTML/XML or another non-spreadsheet format. Save it as .xlsx or .csv and upload it again.',
    'MALFORMED_SPREADSHEET'
  );
}

function detectCsvDelimiter(text: string): string {
  const candidates = [',', ';', '\t', '|'];
  const sample = text.slice(0, 4000);
  let best = ',';
  let bestScore = -1;
  for (const delimiter of candidates) {
    let score = 0;
    let inQuotes = false;
    for (let i = 0; i < sample.length; i++) {
      const ch = sample[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delimiter) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

export function parseCsvMatrix(text: string, delimiter: string): SpreadsheetMatrix {
  const rows: SpreadsheetMatrix = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, '');

  const pushRow = () => {
    row.push(current);
    rows.push(row);
    row = [];
    current = '';
  };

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
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(current);
      current = '';
    } else if (ch === '\r' && next === '\n') {
      pushRow();
      i++;
    } else if (ch === '\n' || ch === '\r') {
      pushRow();
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) pushRow();

  return rows.map((cells) => cells.map((cell) => cell.trim()));
}

function trimTrailingEmptyCells(matrix: SpreadsheetMatrix): SpreadsheetMatrix {
  return matrix.map((row) => {
    let last = row.length - 1;
    while (last >= 0 && row[last].trim() === '') last--;
    return row.slice(0, last + 1);
  });
}

export async function readSpreadsheet(fileName: string, buffer: Buffer): Promise<ReadWorkbookResult> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const warnings: string[] = [];

  if (!['xlsx', 'xls', 'xlsm', 'csv', 'txt', 'tsv'].includes(ext)) {
    throw new HttpError(
      400,
      'Upload an Excel workbook (.xlsx or .xls) or a .csv file.',
      'INVALID_BULK_FILE_TYPE'
    );
  }

  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
    const text = decodeSpreadsheetText(buffer);
    if (!text.trim()) {
      throw new HttpError(400, 'The uploaded CSV file is empty.', 'EMPTY_SHEET');
    }
    const delimiter = ext === 'tsv' ? '\t' : detectCsvDelimiter(text);
    const matrix = trimTrailingEmptyCells(parseCsvMatrix(text, delimiter)).filter((row) =>
      row.some((cell) => cell.trim() !== '')
    );
    if (matrix.length === 0) {
      throw new HttpError(400, 'The uploaded CSV file contains no readable rows.', 'EMPTY_SHEET');
    }
    if (delimiter !== ',') {
      warnings.push(`Detected “${delimiter === '\t' ? 'tab' : delimiter}” separated values.`);
    }
    return {
      format: 'csv',
      fileName,
      sheets: [{ name: 'CSV Data', matrix }],
      warnings,
    };
  }

  const hasKnownSignature =
    isZipSignature(buffer) ||
    isOleSignature(buffer) ||
    looksLikeHtmlTable(buffer) ||
    looksLikeBiffStream(buffer);
  if (!hasKnownSignature) {
    throw unreadableSpreadsheetError(
      fileName,
      buffer,
      new Error('Unrecognised spreadsheet signature')
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      cellDates: true,
      cellNF: false,
      cellFormula: false,
      sheetStubs: false,
    });
  } catch (error) {
    throw unreadableSpreadsheetError(fileName, buffer, error);
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new HttpError(400, 'This workbook contains no worksheets.', 'EMPTY_SHEET');
  }

  if (ext === 'xlsm') {
    warnings.push('Macro content was ignored. Only cell values from this workbook are read.');
  }

  const sheetNames = workbook.SheetNames.slice(0, MAX_IMPORT_SHEETS);
  if (workbook.SheetNames.length > MAX_IMPORT_SHEETS) {
    warnings.push(`Only the first ${MAX_IMPORT_SHEETS} sheets were read.`);
  }

  const sheets = sheetNames.map((name) => ({
    name,
    matrix: matrixFromWorksheet(workbook.Sheets[name]),
  }));

  let hasTruncatedSheet = false;
  for (const sheet of sheets) {
    const ref = workbook.Sheets[sheet.name]['!ref'];
    if (ref) {
      try {
        const range = XLSX.utils.decode_range(ref);
        if (range.e.c - range.s.c + 1 > MAX_IMPORT_COLUMNS || range.e.r - range.s.r + 1 > MAX_IMPORT_ROWS + HEADER_SCAN_ROW_LIMIT) {
          hasTruncatedSheet = true;
        }
      } catch {
        // Ignore malformed range metadata; the capped matrix is still usable.
      }
    }
    if (sheet.matrix.length === 0) {
      warnings.push(`Sheet “${sheet.name}” is empty and was skipped.`);
    }
  }
  if (hasTruncatedSheet) {
    warnings.push(
      `Only the first ${MAX_IMPORT_ROWS} product rows and ${MAX_IMPORT_COLUMNS} columns were read from this workbook.`
    );
  }

  if (sheets.every((sheet) => sheet.matrix.length === 0)) {
    throw new HttpError(400, 'The workbook contains no readable rows.', 'EMPTY_SHEET');
  }

  return { format: ext === 'xls' ? 'xls' : 'xlsx', fileName, sheets, warnings };
}

/**
 * Scores how much a sheet looks like a product stock list. A cover sheet with
 * one text cell scores low; a sheet with product name + quantity + price wins.
 */
function sheetRelevance(matrix: SpreadsheetMatrix): number {
  const detection = detectHeaderRow(matrix);
  if (!detection.headers.length) return -1;

  const fields = new Set(
    suggestColumnMappings(detection.headers)
      .filter((suggestion) => suggestion.field !== 'ignore')
      .map((suggestion) => suggestion.field)
  );

  let score = detection.matchedLabels * 2;
  if (fields.has('name')) score += 5;
  if (fields.has('sku')) score += 3;
  if (fields.has('barcode')) score += 1;
  if (fields.has('quantity')) score += 5;
  if (fields.has('purchasePrice') || fields.has('sellingPrice')) score += 2;
  if (fields.has('companyName') || fields.has('brandName')) score += 1;
  if (fields.has('category') || fields.has('unit')) score += 1;
  return score;
}

function buildSheetPreview(name: string, matrix: SpreadsheetMatrix): ImportSheetPreviewDto {
  const detection = detectHeaderRow(matrix);
  const headerRow = matrix[detection.headerRowIndex - 1] ?? [];
  const headers = headerRow.slice();
  const sampleRows = matrix
    .slice(detection.headerRowIndex, detection.headerRowIndex + 5)
    .map((row) => headers.map((_h, idx) => row[idx] ?? ''));
  const previewRows = matrix.slice(0, 12).map((row) => row.slice(0, MAX_IMPORT_COLUMNS));

  const dataRowCount = matrix
    .slice(detection.headerRowIndex)
    .filter((row) => row.some((cell) => cell.trim() !== '')).length;

  return {
    name,
    rowCount: dataRowCount,
    columnCount: headers.length,
    headerRowIndex: detection.headerRowIndex,
    headers,
    sampleRows,
    previewRows,
    suggestions: suggestColumnMappings(headers),
  };
}

export async function analyzeWorkbook(fileName: string, buffer: Buffer): Promise<WorkbookAnalysisDto> {
  const workbook = await readSpreadsheet(fileName, buffer);
  const readable = workbook.sheets.filter((sheet) =>
    sheet.matrix.some((row) => row.some((cell) => cell.trim() !== ''))
  );
  const sheets = readable.map((sheet) => buildSheetPreview(sheet.name, sheet.matrix));

  if (sheets.length === 0) {
    throw new HttpError(400, 'The workbook contains no readable rows.', 'EMPTY_SHEET');
  }

  const warnings = [...workbook.warnings];
  for (const sheet of sheets) {
    if (sheet.columnCount < 2) {
      warnings.push(`Sheet “${sheet.name}” has only one detectable column.`);
    }
  }

  let recommended = readable[0]?.name ?? null;
  let bestScore = -Infinity;
  for (const sheet of readable) {
    const score = sheetRelevance(sheet.matrix);
    if (score > bestScore) {
      bestScore = score;
      recommended = sheet.name;
    }
  }

  return {
    fileName,
    format: workbook.format,
    sheets,
    recommendedSheetName: recommended,
    warnings,
  };
}

export interface PreparedImport {
  format: 'xlsx' | 'xls' | 'csv';
  sheetName: string;
  headerRowIndex: number;
  headers: string[];
  suggestions: ImportColumnSuggestionDto[];
  mapping: Partial<Record<InventoryImportFieldKey, string>>;
  records: Array<Record<string, string>>;
  rowNumbers: number[];
  analysis: WorkbookAnalysisDto;
  warnings: string[];
}

function applyMappingOverrides(
  headers: string[],
  suggestions: ImportColumnSuggestionDto[],
  overrides: Record<string, string> | undefined
): Partial<Record<InventoryImportFieldKey, string>> {
  const mapping: Partial<Record<InventoryImportFieldKey, string>> = {};

  for (const suggestion of suggestions) {
    if (suggestion.field === 'ignore') continue;
    if (mapping[suggestion.field]) continue;
    if (suggestion.confidence === 'LOW') continue;
    mapping[suggestion.field] = suggestion.header;
  }

  if (!mapping.name) {
    const lowName = suggestions.find((s) => s.field === 'name');
    if (lowName) mapping.name = lowName.header;
  }
  // “Description” columns are commonly the only product label a supplier supplies.
  if (!mapping.name && !mapping.sku && mapping.description) {
    mapping.name = mapping.description;
    delete mapping.description;
  }
  if (!mapping.quantity) {
    const lowQty = suggestions.find((s) => s.field === 'quantity');
    if (lowQty) mapping.quantity = lowQty.header;
  }

  if (!overrides) return mapping;

  for (const [rawField, rawHeader] of Object.entries(overrides)) {
    const field = rawField as InventoryImportFieldKey;
    if (!rawHeader || field === 'ignore') continue;
    if (!IMPORT_FIELD_DEFINITIONS.some((def) => def.key === field)) continue;

    const normalizedTarget = normalizeHeaderLabel(rawHeader);
    const columnIndex = headers.findIndex(
      (header) => header === rawHeader || normalizeHeaderLabel(header) === normalizedTarget
    );
    if (columnIndex < 0) continue;

    for (const key of Object.keys(mapping) as InventoryImportFieldKey[]) {
      if (mapping[key] === headers[columnIndex]) delete mapping[key];
    }
    mapping[field] = headers[columnIndex];
  }

  return mapping;
}

export async function prepareImport(
  fileName: string,
  buffer: Buffer,
  options: {
    sheetName?: string;
    headerRowIndex?: number;
    columnMapping?: Record<string, string>;
  } = {}
): Promise<PreparedImport> {
  const workbook = await readSpreadsheet(fileName, buffer);
  const nonEmptySheets = workbook.sheets.filter((sheet) =>
    sheet.matrix.some((row) => row.some((cell) => cell.trim() !== ''))
  );
  if (nonEmptySheets.length === 0) {
    throw new HttpError(400, 'The workbook contains no readable rows.', 'EMPTY_SHEET');
  }

  let sheet = nonEmptySheets[0];
  if (!options.sheetName) {
    let bestScore = -Infinity;
    for (const candidate of nonEmptySheets) {
      const score = sheetRelevance(candidate.matrix);
      if (score > bestScore) {
        bestScore = score;
        sheet = candidate;
      }
    }
  }
  if (options.sheetName) {
    const requested = nonEmptySheets.find((candidate) => candidate.name === options.sheetName);
    if (!requested) {
      throw new HttpError(
        400,
        `Sheet “${options.sheetName}” was not found in this workbook.`,
        'SHEET_NOT_FOUND',
        { availableSheets: nonEmptySheets.map((candidate) => candidate.name) }
      );
    }
    sheet = requested;
  }

  const detection = detectHeaderRow(sheet.matrix);
  const headerRowIndex =
    options.headerRowIndex && options.headerRowIndex > 0
      ? Math.min(options.headerRowIndex, sheet.matrix.length)
      : detection.headerRowIndex;
  const headers = (sheet.matrix[headerRowIndex - 1] ?? []).map((header) => header.trim());

  if (headers.filter((header) => header !== '').length === 0) {
    throw new HttpError(
      400,
      'The selected sheet has no recognisable header row. Pick the row that contains the column titles.',
      'MISSING_HEADERS'
    );
  }
  if (headers.length > MAX_IMPORT_COLUMNS) {
    throw new HttpError(
      400,
      `This sheet has more than ${MAX_IMPORT_COLUMNS} columns. Please import a narrower sheet.`,
      'TOO_MANY_COLUMNS'
    );
  }

  const suggestions = suggestColumnMappings(headers);
  const mapping = applyMappingOverrides(headers, suggestions, options.columnMapping);

  if (!mapping.quantity) {
    throw new HttpError(
      400,
      'Could not find a stock quantity column. Map a column to “Stock Quantity” and try again.',
      'REQUIRED_COLUMNS_MISSING',
      { detectedHeaders: headers }
    );
  }
  if (!mapping.name && !mapping.sku) {
    throw new HttpError(
      400,
      'Could not find a product name or SKU column. Map one of them and try again.',
      'REQUIRED_COLUMNS_MISSING',
      { detectedHeaders: headers }
    );
  }

  const records: Array<Record<string, string>> = [];
  const rowNumbers: number[] = [];

  for (let r = headerRowIndex; r < sheet.matrix.length; r++) {
    const row = sheet.matrix[r];
    if (!row || row.every((cell) => cell.trim() === '')) continue;
    if (records.length >= MAX_IMPORT_ROWS) {
      throw new HttpError(
        400,
        `This sheet contains more than ${MAX_IMPORT_ROWS} product rows. Split it into smaller files and import them one at a time.`,
        'TOO_MANY_ROWS'
      );
    }

    const record: Record<string, string> = {};
    for (const [field, header] of Object.entries(mapping) as Array<
      [InventoryImportFieldKey, string]
    >) {
      const columnIndex = headers.indexOf(header);
      if (columnIndex < 0) continue;
      record[field] = (row[columnIndex] ?? '').trim();
    }
    if (Object.values(record).every((value) => value === '')) continue;
    records.push(record);
    rowNumbers.push(r + 1);
  }

  if (records.length === 0) {
    throw new HttpError(
      400,
      'No product rows were found below the selected header row.',
      'NO_PRODUCT_ROWS'
    );
  }

  const warnings = [...workbook.warnings];
  if (options.headerRowIndex && options.headerRowIndex !== detection.headerRowIndex) {
    warnings.push(`Header row set to row ${options.headerRowIndex} by the administrator.`);
  }
  if (detection.matchedLabels === 0) {
    warnings.push('Column names were mapped manually because none were recognised automatically.');
  }
  if (nonEmptySheets.length > 1 && !options.sheetName) {
    warnings.push(
      `This workbook has ${nonEmptySheets.length} sheets; “${sheet.name}” looked most like the stock list and was used. Pick another sheet if the products live elsewhere.`
    );
  }

  const analysis: WorkbookAnalysisDto = {
    fileName,
    format: workbook.format,
    sheets: nonEmptySheets.map((candidate) => buildSheetPreview(candidate.name, candidate.matrix)),
    recommendedSheetName: sheet.name,
    warnings,
  };

  return {
    format: workbook.format,
    sheetName: sheet.name,
    headerRowIndex,
    headers,
    suggestions,
    mapping,
    records,
    rowNumbers,
    analysis,
    warnings,
  };
}

export function parseLooseNumber(value: string): number | null {
  if (value === null || value === undefined) return null;
  const cleaned = value
    .toString()
    .trim()
    .replace(/[₹$€£]/g, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '')
    .replace(/(pcs|pc|kg|g|gm|gms|l|ltr|litre|ml|box|boxes|pack|packs|unit|units|nos|dozen)$/i, '');
  if (!cleaned) return null;
  const match = cleaned.match(/^-?\d+(\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseLooseDate(value: string): Date | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const iso = new Date(raw);
    return Number.isNaN(iso.getTime()) ? null : iso;
  }
  const dmy = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    ) {
      return parsed;
    }
    return null;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
