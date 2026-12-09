import { z } from 'zod';
import { ALL_PERMISSION_KEYS, type PermissionKey } from './rbac';

const PermissionKeyEnum = z.enum(ALL_PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]);

export const StaffStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']);
export type StaffStatus = z.infer<typeof StaffStatusSchema>;

export const InvitationStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED']);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

export const StockMovementTypeSchema = z.enum([
  'OPENING_STOCK',
  'PURCHASE_RECEIVED',
  'MANUAL_INCREASE',
  'MANUAL_DECREASE',
  'EXACT_CORRECTION',
  'EXCEL_REPLACEMENT',
  'EXCEL_ADDITION',
  'WASTAGE',
  'DAMAGE',
  'EXPIRY',
  'SALE_DEDUCTION',
  'RETURN',
]);
export type StockMovementType = z.infer<typeof StockMovementTypeSchema>;

export const AdjustmentReasonCodeSchema = z.enum([
  'NEW_PURCHASE',
  'STOCK_RECEIVED',
  'DAMAGED_PRODUCTS',
  'EXPIRED_PRODUCTS',
  'WASTAGE',
  'INTERNAL_CONSUMPTION',
  'CUSTOMER_RETURN',
  'PHYSICAL_STOCK_CORRECTION',
  'MANUAL_CORRECTION',
  'OTHER',
]);

export const BulkUploadModeSchema = z.enum(['REPLACEMENT', 'ADDITION']);
export type BulkUploadMode = z.infer<typeof BulkUploadModeSchema>;

export const InventoryImportDuplicateStrategySchema = z.enum([
  'REVIEW',
  'COMBINE',
  'FIRST',
  'LAST',
]);

export const StockAlertTypeSchema = z.enum([
  'LOW_STOCK',
  'CRITICAL_STOCK',
  'OUT_OF_STOCK',
  'EXPIRING_SOON',
  'EXPIRED',
]);
export type StockAlertType = z.infer<typeof StockAlertTypeSchema>;

export const AlertStatusSchema = z.enum(['ACTIVE', 'REVIEWED', 'RESOLVED']);
export type AlertStatus = z.infer<typeof AlertStatusSchema>;

export const PurchaseStatusSchema = z.enum([
  'DRAFT',
  'CONFIRMED',
  'ORDERED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
]);
export type PurchaseStatus = z.infer<typeof PurchaseStatusSchema>;

export const CategoryGroupKindSchema = z.enum(['FOOD_BEVERAGES', 'NON_FOOD', 'CUSTOM']);

// ---------------------------------------------------------------------------
// Auth Onboarding & Password Reset
// ---------------------------------------------------------------------------
export const OwnerBootstrapSchema = z.object({
  setupToken: z.string().trim().min(1, 'Bootstrap setup token is required').max(200),
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{8,16}$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const AdminForgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
});

export const AdminResetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token').max(256),
  password: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

// ---------------------------------------------------------------------------
// RBAC Roles & Staff Management
// ---------------------------------------------------------------------------
export const CreateRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(60),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,40}$/, 'Slug must use lowercase letters, numbers, and underscores')
    .optional(),
  description: z.string().trim().max(300).optional().or(z.literal('')),
  permissions: z.array(PermissionKeyEnum).min(1, 'Select at least one permission'),
});

export const UpdateRoleSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  permissions: z.array(PermissionKeyEnum).optional(),
});

export const PermissionOverrideItemSchema = z.object({
  permissionKey: PermissionKeyEnum,
  effect: z.enum(['ALLOW', 'DENY']),
});

export const InviteStaffSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
  roleId: z.string().uuid('Select a valid role'),
  branchId: z.string().uuid('Select a valid branch').optional().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{8,16}$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  department: z.string().trim().max(80).optional().or(z.literal('')),
  notes: z.string().trim().max(400).optional().or(z.literal('')),
  expiryHours: z.coerce.number().int().min(1).max(720).optional(),
  sendEmail: z.boolean().optional().default(true),
  customOverrides: z.array(PermissionOverrideItemSchema).default([]),
});

export const AcceptStaffInviteSchema = z.object({
  token: z.string().trim().min(16, 'Invitation token is invalid').max(256),
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{8,16}$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128).optional(),
});

export const UpdateStaffMemberSchema = z
  .object({
    roleId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional().nullable(),
    department: z.string().trim().max(80).optional().nullable(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s-]{8,16}$/, 'Enter a valid phone number')
      .optional()
      .nullable()
      .or(z.literal('')),
    notes: z.string().trim().max(400).optional().nullable(),
    status: StaffStatusSchema.optional(),
    customOverrides: z.array(PermissionOverrideItemSchema).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'At least one update field is required');

// ---------------------------------------------------------------------------
// Inventory Categories, Units, Products, Stock & Suppliers
// ---------------------------------------------------------------------------
const NonNegativeMoney = z.coerce
  .number()
  .min(0, 'Amount cannot be negative')
  .max(10000000, 'Amount exceeds maximum limit')
  .transform((v) => Number(v.toFixed(2)));

const NonNegativeQty = z.coerce
  .number()
  .min(0, 'Quantity cannot be negative')
  .max(1000000, 'Quantity exceeds maximum limit')
  .transform((v) => Number(v.toFixed(3)));

export const CreateInventoryCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name is required').max(80),
  description: z.string().trim().max(300).optional().or(z.literal('')),
  parentId: z.string().uuid().optional().nullable().or(z.literal('')),
  groupKind: CategoryGroupKindSchema.optional(),
});

export const UpdateInventoryCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).optional().nullable().or(z.literal('')),
    isActive: z.boolean().optional(),
    parentId: z.string().uuid().optional().nullable(),
    moveProductsToCategoryId: z.string().uuid().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one category field to update');

export const CreateInventoryUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{1,24}$/, 'Unit code must be alphanumeric'),
  name: z.string().trim().min(1).max(40),
  abbreviation: z.string().trim().min(1).max(12),
  allowDecimal: z.boolean().default(false),
});

export const InventorySearchModeSchema = z.enum(['exact', 'starts_with']).default('exact');

export const CreateInventoryProductSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2, 'Product name is required').max(140),
  sku: z
    .string()
    .trim()
    .max(64)
    .transform((s) => s.toUpperCase())
    .optional()
    .or(z.literal('')),
  barcode: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  description: z.string().trim().max(1000).optional().or(z.literal('')).nullable(),
  imageUrl: z.string().trim().max(2000).optional().or(z.literal('')).nullable(),
  categoryId: z.string().uuid('Select a primary category'),
  subcategoryId: z.string().uuid().optional().nullable().or(z.literal('')),
  subcategory: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  productType: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  isActive: z.boolean().default(true),

  companyName: z.string().trim().min(1, 'Company name is required').max(120),
  brandName: z.string().trim().max(120).optional().or(z.literal('')),
  variant: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  manufacturerRef: z.string().trim().max(100).optional().or(z.literal('')).nullable(),

  purchaseCost: NonNegativeMoney.default(0),
  sellingPrice: NonNegativeMoney.default(0),
  lastPurchasePrice: NonNegativeMoney.optional().nullable(),
  taxRatePercent: z.coerce.number().min(0).max(100).default(0),

  openingQuantity: NonNegativeQty.default(0),
  currentQuantity: NonNegativeQty.optional(),
  minimumStock: NonNegativeQty.default(5),
  criticalStock: NonNegativeQty.optional().nullable(),
  restockTarget: NonNegativeQty.optional().nullable(),
  maximumStock: NonNegativeQty.optional().nullable(),
  reorderQuantity: NonNegativeQty.default(10),
  unitId: z.string().uuid('Select a valid unit'),

  primarySupplierId: z.string().uuid().optional().nullable().or(z.literal('')),
  storageLocation: z.string().trim().max(120).optional().or(z.literal('')).nullable(),
  trackBatchExpiry: z.boolean().default(false),
  initialBatchNumber: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  initialInvoiceNumber: z.string().trim().max(80).optional().or(z.literal('')).nullable(),
  initialPurchaseDate: z.string().optional().or(z.literal('')).nullable(),
  initialManufacturingDate: z.string().optional().or(z.literal('')).nullable(),
  initialExpiryDate: z.string().optional().or(z.literal('')).nullable(),
});

export const UpdateInventoryProductSchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    sku: z
      .string()
      .trim()
      .max(64)
      .transform((s) => s.toUpperCase())
      .optional(),
    barcode: z.string().trim().max(80).optional().nullable().or(z.literal('')),
    description: z.string().trim().max(1000).optional().nullable(),
    imageUrl: z.string().trim().max(2000).optional().nullable().or(z.literal('')),
    categoryId: z.string().uuid().optional(),
    subcategoryId: z.string().uuid().optional().nullable().or(z.literal('')),
    subcategory: z.string().trim().max(80).optional().nullable(),
    productType: z.string().trim().max(80).optional().nullable(),
    isActive: z.boolean().optional(),

    companyName: z.string().trim().min(1).max(120).optional(),
    brandName: z.string().trim().max(120).optional(),
    variant: z.string().trim().max(80).optional().nullable(),
    manufacturerRef: z.string().trim().max(100).optional().nullable(),

    purchaseCost: NonNegativeMoney.optional(),
    sellingPrice: NonNegativeMoney.optional(),
    taxRatePercent: z.coerce.number().min(0).max(100).optional(),

    minimumStock: NonNegativeQty.optional(),
    criticalStock: NonNegativeQty.optional().nullable(),
    restockTarget: NonNegativeQty.optional().nullable(),
    maximumStock: NonNegativeQty.optional().nullable(),
    reorderQuantity: NonNegativeQty.optional(),
    unitId: z.string().uuid().optional(),

    primarySupplierId: z.string().uuid().optional().nullable().or(z.literal('')),
    storageLocation: z.string().trim().max(120).optional().nullable(),
    trackBatchExpiry: z.boolean().optional(),
    expectedVersion: z.coerce.number().int().positive().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const ManualStockAdjustmentSchema = z.object({
  mode: z.enum(['INCREMENT', 'DECREMENT', 'SET_EXACT']),
  quantityValue: z.coerce
    .number()
    .min(0, 'Quantity value must be non-negative')
    .max(1000000)
    .transform((v) => Number(v.toFixed(3))),
  expectedVersion: z.coerce.number().int().positive('Version lock token is required'),
  reasonCode: z.string().trim().min(1, 'Select a reason for this adjustment').max(80),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  isReusableReturn: z.boolean().optional(),
});

export const CreateAdjustmentReasonSchema = z.object({
  label: z.string().trim().min(2, 'Reason label is required').max(80),
  description: z.string().trim().max(240).optional().or(z.literal('')),
  defaultDirection: z.enum(['INCREASE', 'DECREASE', 'ANY']).default('ANY'),
  requiresExplanation: z.boolean().default(false),
});

export const ReviewAlertSchema = z.object({
  reviewNote: z.string().trim().max(400).optional().or(z.literal('')),
});

export const BulkRowResolutionSchema = z.object({
  action: z.enum(['USE_EXISTING', 'CREATE_NEW', 'SKIP']),
  productId: z.string().uuid().optional(),
});

export const BulkUploadConfirmSchema = z.object({
  uploadId: z.string().uuid(),
  createMissingProducts: z.boolean().default(true),
  defaultCategoryId: z.string().uuid().optional(),
  defaultSubcategoryId: z.string().uuid().optional(),
  defaultUnitId: z.string().uuid().optional(),
  resolutions: z.record(z.string().uuid(), BulkRowResolutionSchema).optional(),
});

export const CreateSupplierSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2, 'Supplier name is required').max(120),
  company: z.string().trim().min(1, 'Company name is required').max(140),
  contactPerson: z.string().trim().max(100).optional().or(z.literal('')),
  phone: z.string().trim().min(6, 'Phone number is required').max(24),
  email: z.string().trim().email('Invalid supplier email').optional().or(z.literal('')),
  address: z.string().trim().max(400).optional().or(z.literal('')),
  gstin: z.string().trim().max(24).optional().or(z.literal('')),
  notes: z.string().trim().max(600).optional().or(z.literal('')),
  isActive: z.boolean().default(true),
});

export const UpdateSupplierSchema = CreateSupplierSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  'Provide at least one field to update'
);

export const CreatePurchaseSchema = z.object({
  branchId: z.string().uuid().optional(),
  purchaseTitle: z.string().trim().max(140).optional().or(z.literal('')),
  supplierId: z.string().uuid('Select a supplier').optional().nullable().or(z.literal('')),
  invoiceNumber: z.string().trim().max(80).optional().or(z.literal('')),
  purchaseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
    .optional(),
  status: z.enum(['DRAFT', 'CONFIRMED', 'ORDERED', 'RECEIVED']).default('CONFIRMED'),
  notes: z.string().trim().max(600).optional().or(z.literal('')),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().positive('Quantity must be greater than zero').max(1000000),
        unitCost: NonNegativeMoney.optional(),
        batchNumber: z.string().trim().max(80).optional().or(z.literal('')),
        manufacturingDate: z.string().optional().or(z.literal('')),
        expiryDate: z.string().optional().or(z.literal('')),
        notes: z.string().trim().max(300).optional().or(z.literal('')),
      })
    )
    .min(1, 'Add at least one item to the purchase'),
});

export const UpdatePurchaseStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'ORDERED', 'CANCELLED']),
  notes: z.string().trim().max(400).optional().or(z.literal('')),
});

export const ReceivePurchaseStockSchema = z.object({
  idempotencyKey: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
  unreceivedAction: z.enum(['BACKORDER', 'SPLIT_TO_NEW_ORDER', 'CLOSE_SHORT']).default('BACKORDER'),
  splitTargetStatus: z.enum(['DRAFT', 'CONFIRMED']).default('CONFIRMED'),
  items: z
    .array(
      z.object({
        purchaseItemId: z.string().uuid(),
        quantityReceived: NonNegativeQty.default(0),
        quantityRejected: NonNegativeQty.default(0),
        rejectionReason: z.string().trim().max(240).optional().or(z.literal('')),
        unitCost: NonNegativeMoney.optional(),
        batchNumber: z.string().trim().max(80).optional().or(z.literal('')),
        expiryDate: z.string().optional().or(z.literal('')),
      })
    )
    .min(1, 'Enter at least one received or rejected item quantity'),
});

export const UpdateInventorySettingsSchema = z.object({
  defaultMinimumStock: NonNegativeQty.optional(),
  defaultCriticalStock: NonNegativeQty.optional(),
  expiryWarningDays: z.coerce.number().int().min(1).max(365).optional(),
  invitationExpiryHours: z.coerce.number().int().min(1).max(720).optional(),
  requireReasonForManualAdjust: z.boolean().optional(),
  allowWaiterViewStockQty: z.boolean().optional(),
  enableExpiryAlerts: z.boolean().optional(),
});
