export type InventoryStockHealth = 'HEALTHY' | 'LOW' | 'CRITICAL' | 'OUT_OF_STOCK';

export type CategoryGroupKind = 'FOOD_BEVERAGES' | 'NON_FOOD' | 'CUSTOM';

export const ADJUSTMENT_REASON_OPTIONS = [
  {
    code: 'NEW_PURCHASE',
    label: 'New purchase',
    description: 'Record purchase activity cleanly without silently adding unreceived stock.',
    defaultDirection: 'ANY',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'STOCK_RECEIVED',
    label: 'Stock received',
    description: 'Increase usable inventory after physical delivery checks out.',
    defaultDirection: 'INCREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'DAMAGED_PRODUCTS',
    label: 'Damaged products',
    description: 'Remove torn, broken, or crushed items from usable stock.',
    defaultDirection: 'DECREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'EXPIRED_PRODUCTS',
    label: 'Expired products',
    description: 'Write off expired or past-use-by café supplies safely.',
    defaultDirection: 'DECREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'WASTAGE',
    label: 'Wastage / spoilage',
    description: 'Record spilled, spoiled, or discarded ingredients during service.',
    defaultDirection: 'DECREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'INTERNAL_CONSUMPTION',
    label: 'Internal consumption',
    description: 'Log supplies consumed inside the kitchen, bar, or cleaning rounds.',
    defaultDirection: 'DECREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'CUSTOMER_RETURN',
    label: 'Customer return',
    description: 'Return sealed/usable items to stock, or divert opened goods to wastage/damage.',
    defaultDirection: 'INCREASE',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'PHYSICAL_STOCK_CORRECTION',
    label: 'Physical stock correction',
    description: 'Enter actual shelf count and let Ruchiloka compute the exact difference.',
    defaultDirection: 'ANY',
    requiresExplanation: false,
    isSystem: true,
  },
  {
    code: 'MANUAL_CORRECTION',
    label: 'Manual correction',
    description: 'Authorized adjustment with a mandatory short explanation for the audit log.',
    defaultDirection: 'ANY',
    requiresExplanation: true,
    isSystem: true,
  },
  {
    code: 'OTHER',
    label: 'Other',
    description: 'Any special inventory adjustment with a brief note explaining why.',
    defaultDirection: 'ANY',
    requiresExplanation: true,
    isSystem: true,
  },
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

export interface PrimaryCategorySeedNode {
  slug: string;
  name: string;
  description: string;
  groupKind: CategoryGroupKind;
  displayOrder: number;
  subcategories: Array<{
    slug: string;
    name: string;
    description: string;
    displayOrder: number;
  }>;
}

export const PRIMARY_CATEGORY_TREE: PrimaryCategorySeedNode[] = [
  {
    slug: 'food-beverages',
    name: 'Food & Beverages',
    description: 'All culinary ingredients, fresh dairy, tiffin essentials, coffee beans, desserts, and snacks.',
    groupKind: 'FOOD_BEVERAGES',
    displayOrder: 1,
    subcategories: [
      { slug: 'desserts', name: 'Desserts', description: 'Sitafal Delight, kulfis, artisanal pastries, and sweet treats.', displayOrder: 1 },
      { slug: 'dairy', name: 'Dairy', description: 'Fresh milk, curd, ghee, butter, paneer, and whipped cream.', displayOrder: 2 },
      { slug: 'beverages', name: 'Beverages', description: 'Filter coffee beans, espresso roasts, chai leaves, and flavoured syrups.', displayOrder: 3 },
      { slug: 'snacks', name: 'Snacks', description: 'Chips, fries, burger patties, savoury sides, and ready bites.', displayOrder: 4 },
      { slug: 'bakery', name: 'Bakery', description: 'Burger buns, pizza bases, loaves, croissants, and rusks.', displayOrder: 5 },
      { slug: 'ingredients', name: 'Ingredients', description: 'Sugar, cocoa, syrups, sauces, spices, and cooking oils.', displayOrder: 6 },
      { slug: 'raw-materials', name: 'Raw Materials', description: 'Rice, urad dal, flours, coffee green beans, and bulk grains.', displayOrder: 7 },
      { slug: 'packaged-food', name: 'Packaged Food', description: 'Bottled water, coolers, tins, and sealed retail foods.', displayOrder: 8 },
      { slug: 'other-food-products', name: 'Other Food Products', description: 'Seasonal or specialty café culinary stock.', displayOrder: 9 },
    ],
  },
  {
    slug: 'non-food',
    name: 'Cleaning & Housekeeping',
    description: 'Lizol, floor cleaners, cleaning liquids, garbage bags, dishwashing products, cleaning cloths, tissues, and hygiene supplies.',
    groupKind: 'NON_FOOD',
    displayOrder: 2,
    subcategories: [
      { slug: 'cleaning-supplies', name: 'Cleaning Supplies', description: 'Lizol, floor cleaners, dishwashing liquids, and cleaning cloths.', displayOrder: 1 },
      { slug: 'hygiene', name: 'Hygiene', description: 'Handwash, sanitizers, tissues, hairnets, and personal hygiene refills.', displayOrder: 2 },
      { slug: 'packaging-disposables', name: 'Packaging & Disposables', description: 'Customer serving tissues, coffee cups, lids, garbage bags, and takeaway boxes.', displayOrder: 3 },
      { slug: 'kitchen-supplies', name: 'Kitchen Supplies', description: 'Gloves, parchment sheets, foils, and prep station consumables.', displayOrder: 4 },
      { slug: 'maintenance', name: 'Maintenance', description: 'Descalers, filter cartridges, bulbs, and minor upkeep supplies.', displayOrder: 5 },
      { slug: 'operational-supplies', name: 'Operational Supplies', description: 'Billing paper rolls, order pads, markers, and service station items.', displayOrder: 6 },
      { slug: 'other-non-food-products', name: 'Other Cleaning & Supplies', description: 'General café housekeeping and non-edible supplies.', displayOrder: 7 },
    ],
  },
];

// Backward-compatible flat export aligned with Food & Beverages / Cleaning & Housekeeping
export const DEFAULT_INVENTORY_CATEGORIES = PRIMARY_CATEGORY_TREE.map((cat) => ({
  slug: cat.slug,
  name: cat.name,
  description: cat.description,
  displayOrder: cat.displayOrder,
}));

export type InventorySearchMode = 'exact' | 'starts_with';

/**
 * Normalizes product names for exact case-insensitive whitespace-collapsed matching
 * so "Milk" matches only "Milk" and NOT "Cow Milk" or "Milkshake".
 */
export function normalizeProductExactMatchKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeMatchKey(value: string | null | undefined): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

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

/**
 * Derives a consistent default critical threshold when the owner has not explicitly configured one:
 * ~40% of minimumStock (at least 1 unit when minimumStock > 1, or 0 when minimumStock <= 1).
 */
export function resolveCriticalThreshold(
  minStock: number | string,
  explicitCriticalStock?: number | string | null
): number {
  if (explicitCriticalStock !== null && explicitCriticalStock !== undefined) {
    const crit = fromMilliUnits(toMilliUnits(explicitCriticalStock));
    if (crit > 0) return crit;
  }
  const min = fromMilliUnits(toMilliUnits(minStock));
  if (min <= 1) return 0;
  return Math.max(1, Math.floor(min * 0.4));
}

export function computeStockHealth(
  currentQty: number | string,
  minStock: number | string,
  criticalStock?: number | string | null
): InventoryStockHealth {
  const cur = toMilliUnits(currentQty);
  const min = toMilliUnits(minStock);
  const crit =
    criticalStock === null || criticalStock === undefined
      ? toMilliUnits(resolveCriticalThreshold(minStock, null))
      : toMilliUnits(criticalStock);

  if (cur <= 0) return 'OUT_OF_STOCK';
  if (crit > 0 && cur <= crit) return 'CRITICAL';
  if (cur <= min) return 'LOW';
  return 'HEALTHY';
}

/**
 * Computes suggested purchase recommendation = max(0, (restockTarget || minStock) - currentQty - pendingOrderedQty).
 */
export function computeSuggestedPurchaseQty(params: {
  currentQty: number | string;
  minStock: number | string;
  restockTarget?: number | string | null;
  pendingOrderedQty?: number | string | null;
}): number {
  const target =
    params.restockTarget !== null && params.restockTarget !== undefined && toMilliUnits(params.restockTarget) > 0
      ? toMilliUnits(params.restockTarget)
      : toMilliUnits(params.minStock);
  const current = Math.max(0, toMilliUnits(params.currentQty));
  const pending = Math.max(0, toMilliUnits(params.pendingOrderedQty ?? 0));
  const needed = target - current - pending;
  return needed > 0 ? fromMilliUnits(needed) : 0;
}
