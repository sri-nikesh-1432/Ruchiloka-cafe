import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  analyzeWorkbook,
  parseLooseDate,
  parseLooseNumber,
  prepareImport,
  suggestColumnMappings,
} from '../src/modules/inventory/inventory.importer';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name: string) => fs.readFileSync(path.join(fixturesDir, name));

async function buildWorkbook(
  sheets: Array<{ name: string; rows: Array<Array<string | number>> }>
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const sheetSpec of sheets) {
    const sheet = workbook.addWorksheet(sheetSpec.name);
    for (const row of sheetSpec.rows) sheet.addRow(row);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function fakeFile(name: string, buffer: Buffer): Express.Multer.File {
  return {
    originalname: name,
    buffer,
    size: buffer.length,
  } as Express.Multer.File;
}

describe('Universal spreadsheet importer', () => {
  it('finds a header row below title and blank rows and maps supplier labels', async () => {
    const buffer = await buildWorkbook([
      {
        name: 'Closing Stock',
        rows: [
          ['Ruchiloka Suppliers — Closing Stock December 2026'],
          [],
          ['Item', 'Company', 'Qty', 'Rate'],
          ['Lizol', 'Reckitt', 4, 120],
          ['Paper Tissues', 'ABC Traders', 25, 35],
        ],
      },
    ]);

    const analysis = await analyzeWorkbook('supplier.xlsx', buffer);
    const sheet = analysis.sheets[0];

    expect(sheet.headerRowIndex).toBe(3);
    expect(sheet.headers).toEqual(['Item', 'Company', 'Qty', 'Rate']);
    expect(sheet.rowCount).toBe(2);

    const mapping = Object.fromEntries(
      sheet.suggestions.map((suggestion) => [suggestion.header, suggestion])
    );
    expect(mapping.Item.field).toBe('name');
    expect(mapping.Item.confidence).toBe('HIGH');
    expect(mapping.Company.field).toBe('companyName');
    expect(mapping.Qty.field).toBe('quantity');
    expect(mapping.Rate.field).toBe('purchasePrice');
    expect(mapping.Rate.confidence).toBe('MEDIUM');
  });

  it('parses quoted CSV values, loose quantities and alternate date formats', async () => {
    const csv = [
      'Product;Qty;Expiry',
      '"Basmati, Premium";"1,250 pcs";31/12/2026',
      'Filter Coffee;2.5kg;2027-01-31',
    ].join('\n');

    const prepared = await prepareImport('stock.csv', Buffer.from(csv, 'utf8'));

    expect(prepared.records).toHaveLength(2);
    expect(prepared.records[0].name).toBe('Basmati, Premium');
    expect(parseLooseNumber(prepared.records[0].quantity)).toBe(1250);
    expect(parseLooseDate(prepared.records[0].expiryDate)?.toISOString().slice(0, 10)).toBe(
      '2026-12-31'
    );
    expect(parseLooseNumber(prepared.records[1].quantity)).toBe(2.5);
    expect(parseLooseDate(prepared.records[1].expiryDate)?.toISOString().slice(0, 10)).toBe(
      '2027-01-31'
    );
  });

  it('imports the sheet chosen by the administrator and honours mapping overrides', async () => {
    const buffer = await buildWorkbook([
      { name: 'Cover', rows: [['Prepared for Ruchiloka Café']] },
      {
        name: 'Inventory',
        rows: [
          ['Description', 'Qty Available', 'Manufacturer'],
          ['Sitafal Delight', 12, 'Ruchiloka Foods'],
        ],
      },
    ]);

    const analysis = await analyzeWorkbook('multi.xlsx', buffer);
    expect(analysis.sheets.map((sheet) => sheet.name)).toEqual(['Cover', 'Inventory']);

    const prepared = await prepareImport('multi.xlsx', buffer, {
      sheetName: 'Inventory',
      columnMapping: { quantity: 'Qty Available', companyName: 'Manufacturer' },
    });

    expect(prepared.sheetName).toBe('Inventory');
    expect(prepared.records[0]).toMatchObject({
      name: 'Sitafal Delight',
      quantity: '12',
      companyName: 'Ruchiloka Foods',
    });
  });

  it('rejects an unknown sheet instead of silently importing another one', async () => {
    const buffer = await buildWorkbook([
      { name: 'Inventory', rows: [['Item', 'Qty'], ['Sitafal Delight', 12]] },
    ]);

    await expect(
      prepareImport('wrong-sheet.xlsx', buffer, { sheetName: 'Missing Sheet' })
    ).rejects.toMatchObject({ status: 400, code: 'SHEET_NOT_FOUND' });
  });

  it('reads a real supplier .xlsx with a cover sheet, title rows and extra columns', async () => {
    const buffer = fixture('supplier-closing-stock.xlsx');

    const analysis = await analyzeWorkbook('supplier-closing-stock.xlsx', buffer);
    expect(analysis.format).toBe('xlsx');
    expect(analysis.sheets.map((sheet) => sheet.name)).toEqual(['Cover', 'Closing Stock', 'Notes']);
    expect(analysis.recommendedSheetName).toBe('Closing Stock');

    const prepared = await prepareImport('supplier-closing-stock.xlsx', buffer);

    expect(prepared.format).toBe('xlsx');
    expect(prepared.headerRowIndex).toBe(3);
    expect(prepared.headers).toEqual([
      'S.No.',
      'Item Name',
      'Available',
      'Rate',
      'Brand',
      'HSN Code',
      'Remarks',
    ]);
    expect(prepared.mapping).toMatchObject({
      name: 'Item Name',
      quantity: 'Available',
      purchasePrice: 'Rate',
      brandName: 'Brand',
      description: 'Remarks',
    });
    expect(prepared.records[0]).toMatchObject({
      name: 'Sitafal Delight',
      quantity: '12',
      purchasePrice: '85.5',
      brandName: 'Ruchiloka',
    });
    expect(prepared.records).toHaveLength(4);
    expect(prepared.records[2].name).toBe('');
    expect(prepared.records[2].description).toBe('blank name row');
  });

  it('reads legacy .xls files produced by another spreadsheet tool', async () => {
    const buffer = fixture('legacy-stock.xls');

    const prepared = await prepareImport('legacy-stock.xls', buffer);

    expect(prepared.format).toBe('xls');
    expect(prepared.headerRowIndex).toBe(2);
    expect(prepared.headers).toEqual(['Product', 'Stock', 'Cost', 'Company']);
    expect(prepared.mapping).toMatchObject({
      name: 'Product',
      quantity: 'Stock',
      purchasePrice: 'Cost',
      companyName: 'Company',
    });
    expect(prepared.records).toHaveLength(2);
    expect(prepared.records[0]).toMatchObject({
      name: 'Basmati Rice 5kg',
      quantity: '14',
      companyName: 'ABC Traders',
    });
  });

  it('decodes UTF-16 CSV files exported by Excel', async () => {
    const text = ['Item;Qty', '"Basmati, Premium";"1,250 pcs"'].join('\r\n');
    const le = Buffer.from(text, 'utf16le');
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), le]);

    const prepared = await prepareImport('unicode-stock.csv', buffer);

    expect(prepared.records).toHaveLength(1);
    expect(prepared.records[0].name).toBe('Basmati, Premium');
    expect(parseLooseNumber(prepared.records[0].quantity)).toBe(1250);
  });

  it('flags genuinely ambiguous labels for human review', () => {
    const suggestions = suggestColumnMappings(['Item', 'Code', 'Available', 'Rate', 'EAN']);

    expect(suggestions.find((entry) => entry.header === 'Item')?.field).toBe('name');
    expect(suggestions.find((entry) => entry.header === 'EAN')?.field).toBe('barcode');
    expect(suggestions.find((entry) => entry.header === 'Available')?.confidence).not.toBe('HIGH');
    expect(suggestions.some((entry) => entry.field === 'quantity')).toBe(true);
  });
});
