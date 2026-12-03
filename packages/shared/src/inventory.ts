export type InventoryStockHealth = 'HEALTHY' | 'LOW' | 'CRITICAL' | 'OUT_OF_STOCK';

export const ADJUSTMENT_REASON_OPTIONS = [
  { code: 'NEW_PURCHASE', label: 'New purchase', defaultDirection: 'INCREASE' },
  { code: 'STOCK_RECEIVED', label: 'Stock received', defaultDirection: 'INCREASE' },
  { code: 'DAMAGED_PRODUCTS', label: 'Damaged products', defaultDirection: 'DECREASE' },
  { code: 'EXPIRED_PRODUCTS', label: 'Expired products', defaultDirection: 'DECREASE' },
  { code: 'WASTAGE', label: 'Wastage / spoilage', defaultDirection: 'DECREASE' },
  { code: 'INTERNAL_CONSUMPTION', label: 'Internal consumption', defaultDirection: 'DECREASE' },
  { code: 'CUSTOMER_RETURN', label: 'Customer return', defaultDirection: 'INCREASE' },
  { code: 'PHYSICAL_STOCK_CORRECTION', label: 'Physical stock correction', defaultDirection: 'ANY' },
  { code: 'MANUAL_CORRECTION', label: 'Manual correction', defaultDirection: 'ANY' },
  { code: 'OTHER', label: 'Other', defaultDirection: 'ANY' },
] as const;

export type AdjustmentReasonCode = (typeof ADJUSTMENT_REASON_OPTIONS)[number]['code'];

export const DEFAULT_INVENTORY_UNITS = [
  { code: 'pieces', name: 'Pieces', abbreviation: 'pcs', allowDecimal: false, isSystem: true },
  { code: 'packets', name: 'Packets', abbreviation: 'pkts', allowDecimal: false, isSystem: true },
  { code: 'bottles', name: 'Bottles', abbreviation: 'btls', allowDecimal: false, isSystem: true },
  { code: 'boxes', name: 'Boxes', abbreviation: 'boxes', allowDecimal: false, isSystem: true },
  { code: 'kg', name: 'Kilograms', abbreviation: 'kg', allowDecimal: true, isSystem: true },
  { code: 'g', name: 'Grams', abbreviation: 'g', allowDecimal: true, isSystem: true },
  { code: 'litres', name: 'Litres', abbreviation: 'L', allowDecimal: true, isSystem: true },
  { code: 'ml', name: 'Millilitres', abbreviation: 'ml', allowDecimal: true, isSystem: true },
] as const;

export const DEFAULT_INVENTORY_CATEGORIES = [
  {
    slug: 'desserts-delights',
    name: 'Desserts & Delights',
    description: 'Signature café sweets, kulfis, artisanal pastries, and seasonal delights.',
    displayOrder: 1,
  },
  {
    slug: 'coffee-tea-beverages',
    name: 'Coffee, Tea & Beverages',
    description: 'Filter coffee roasts, espresso beans, Assam tea leaves, syrups, and cocoa.',
    displayOrder: 2,
  },
  {
    slug: 'dairy-perishables',
    name: 'Dairy & Perishables',
    description: 'Fresh farm milk, curd, ghee, paneer, butter, and whipped cream.',
    displayOrder: 3,
  },
  {
    slug: 'dry-pantry-grains',
    name: 'Dry Pantry & Grains',
    description: 'Rice, urad dal, flours, spices, cold-pressed oils, and dry condiments.',
    displayOrder: 4,
  },
  {
    slug: 'bakery-confectionery',
    name: 'Bakery & Confectionery',
    description: 'Burger buns, artisan loaves, pizza bases, croissants, and cookies.',
    displayOrder: 5,
  },
  {
    slug: 'packaged-drinks',
    name: 'Packaged Drinks & Waters',
    description: 'Chilled bottled waters, tonics, cold coffees, and craft coolers.',
    displayOrder: 6,
  },
  {
    slug: 'packaging-disposables',
    name: 'Packaging & Takeaway',
    description: 'Eco paper cups, parcel containers, napkins, lids, and stirrers.',
    displayOrder: 7,
  },
] as const;

/**
 * Exact integer-scaled fixed-point arithmetic (1 INR = 100 paise, 1 Qty Unit = 1000 milli-units)
 * to eliminate IEEE-754 floating-point precision errors in prices and stock math.
 */
export function toPaise(amountInr: number | string): number {
  const num = typeof amountInr === 'string' ? Number(amountInr.trim()) : amountInr;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromPaise(paise: number): number {
  return Number((Math.round(paise) / 100).toFixed(2));
}

export function toMilliUnits(qty: number | string): number {
  const num = typeof qty === 'string' ? Number(qty.trim()) : qty;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 1000);
}

export function fromMilliUnits(milli: number): number {
  return Number((Math.round(milli) / 1000).toFixed(3));
}

/**
 * Computes exact monetary value = unitCost (2 decimals) * quantity (up to 3 decimals)
 * without binary float rounding bugs.
 */
export function computeValuationInr(unitCostInr: number | string, quantity: number | string): number {
  const paise = BigInt(toPaise(unitCostInr));
  const milliQty = BigInt(toMilliUnits(quantity));
  const thousand = BigInt(1000);
  const fiveHundred = BigInt(500);
  const negFiveHundred = BigInt(-500);
  const one = BigInt(1);
  const product = paise * milliQty;
  const scaled = product / thousand;
  const remainder = product % thousand;
  const roundedPaise =
    remainder >= fiveHundred
      ? scaled + one
      : remainder <= negFiveHundred
        ? scaled - one
        : scaled;
  return fromPaise(Number(roundedPaise));
}

export function sumMoneyInr(amounts: Array<number | string>): number {
  const totalPaise = amounts.reduce<number>((sum, val) => sum + toPaise(val), 0);
  return fromPaise(totalPaise);
}

export function formatMoneyInr(amountInr: number | string): string {
  const value = fromPaise(toPaise(amountInr));
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatStockQuantity(quantity: number | string, unitAbbr?: string): string {
  const value = fromMilliUnits(toMilliUnits(quantity));
  const display = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
  return unitAbbr ? `${display} ${unitAbbr}` : display;
}

export function computeStockHealth(
  currentQty: number | string,
  minStock: number | string,
  criticalStock: number | string
): InventoryStockHealth {
  const cur = toMilliUnits(currentQty);
  const min = toMilliUnits(minStock);
  const crit = toMilliUnits(criticalStock);

  if (cur <= 0) return 'OUT_OF_STOCK';
  if (crit > 0 && cur <= crit) return 'CRITICAL';
  if (cur <= min) return 'LOW';
  return 'HEALTHY';
}
