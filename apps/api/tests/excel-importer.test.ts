import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  analyzeWorkbook,
  parseLooseDate,
  parseLooseNumber,
  prepareImport,
  suggestColumnMappings,
} from '../src/modules/inventory/inventory.importer';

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

  it('flags genuinely ambiguous labels for human review', () => {
    const suggestions = suggestColumnMappings(['Item', 'Code', 'Available', 'Rate', 'EAN']);

    expect(suggestions.find((entry) => entry.header === 'Item')?.field).toBe('name');
    expect(suggestions.find((entry) => entry.header === 'EAN')?.field).toBe('barcode');
    expect(suggestions.find((entry) => entry.header === 'Available')?.confidence).not.toBe('HIGH');
    expect(suggestions.some((entry) => entry.field === 'quantity')).toBe(true);
  });
});
