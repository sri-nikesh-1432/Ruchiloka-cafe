import type { PermissionKey } from './rbac';
import type { InventoryStockHealth } from './inventory';
import type {
  AlertStatus,
  BulkUploadMode,
  InvitationStatus,
  PurchaseStatus,
  StaffStatus,
  StockAlertType,
  StockMovementType,
} from './inventorySchemas';

export interface StaffAccessProfileDto {
  staffMemberId: string;
  roleId: string;
  roleSlug: string;
  roleName: string;
  isSuperAdmin: boolean;
  status: StaffStatus;
  department: string | null;
  permissions: PermissionKey[];
}

export interface RoleDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isSuperAdmin: boolean;
  permissions: PermissionKey[];
  staffCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StaffPermissionOverrideDto {
  permissionKey: PermissionKey;
  effect: 'ALLOW' | 'DENY';
}

export interface StaffMemberDto {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  department: string | null;
  notes: string | null;
  status: StaffStatus;
  roleId: string;
  roleSlug: string;
  roleName: string;
  isSuperAdmin: boolean;
  overrides: StaffPermissionOverrideDto[];
  effectivePermissions: PermissionKey[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface StaffInvitationDto {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  department: string | null;
  notes: string | null;
  roleId: string;
  roleSlug: string;
  roleName: string;
  customOverrides: StaffPermissionOverrideDto[];
  status: InvitationStatus;
  expiresAt: string;
  invitedByEmail: string | null;
  acceptedAt: string | null;
  createdAt: string;
  acceptUrl?: string;
}

export interface InventoryCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  displayOrder: number;
  productCount?: number;
}

export interface InventoryUnitDto {
  id: string;
  code: string;
  name: string;
  abbreviation: string;
  allowDecimal: boolean;
  isSystem: boolean;
}

export interface InventoryProductDto {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  imageUrl: string | null;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  subcategory: string | null;
  productType: string | null;
  isActive: boolean;

  companyName: string;
  brandName: string;
  variant: string | null;
  manufacturerRef: string | null;

  // Strictly omitted (null) when viewer lacks `inventory.cost.view`
  purchaseCost: number | null;
  lastPurchasePrice: number | null;
  averagePurchaseCost: number | null;
  inventoryValuation: number | null;

  sellingPrice: number;
  taxRatePercent: number;

  openingQuantity: number;
  currentQuantity: number | null;
  minimumStock: number;
  criticalStock: number;
  maximumStock: number | null;
  reorderQuantity: number;
  unitId: string;
  unitCode: string;
  unitName: string;
  unitAbbreviation: string;
  allowDecimal: boolean;

  stockHealth: InventoryStockHealth;
  primarySupplierId: string | null;
  primarySupplierName: string | null;
  storageLocation: string | null;
  trackBatchExpiry: boolean;
  nearestExpiryDate: string | null;
  version: number;
  lastStockUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBatchDto {
  id: string;
  productId: string;
  supplierId: string | null;
  supplierName: string | null;
  batchNumber: string | null;
  invoiceNumber: string | null;
  purchaseDate: string | null;
  manufacturingDate: string | null;
  expiryDate: string | null;
  quantityReceived: number;
  quantityRemaining: number;
  unitCost: number | null;
  createdAt: string;
}

export interface StockMovementDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  unitAbbreviation: string;
  movementType: StockMovementType;
  previousQuantity: number;
  quantityChange: number;
  finalQuantity: number;
  unitCostAtTime: number | null;
  reason: string;
  notes: string | null;
  uploadId: string | null;
  purchaseId: string | null;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  createdAt: string;
}

export interface StockAlertDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  categoryName: string;
  unitAbbreviation: string;
  currentQuantity: number;
  minimumStock: number;
  criticalStock: number;
  reorderQuantity: number;
  supplierId: string | null;
  supplierName: string | null;
  supplierPhone: string | null;
  alertType: StockAlertType;
  thresholdValue: number | null;
  message: string;
  status: AlertStatus;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  lastStockUpdatedAt: string | null;
  createdAt: string;
}

export interface BulkUploadRowPreviewDto {
  id: string;
  rowNumber: number;
  rawSku: string | null;
  rawName: string | null;
  matchedProductId: string | null;
  matchedProductName: string | null;
  unitAbbreviation: string | null;
  existingQuantity: number | null;
  uploadedQuantity: number | null;
  proposedQuantity: number | null;
  deltaQuantity: number | null;
  proposedHealth: InventoryStockHealth | null;
  matchStatus: 'MATCHED' | 'UNMATCHED' | 'DUPLICATE_SKU' | 'INVALID';
  validationError: string | null;
  applied: boolean;
  rawRow: Record<string, unknown>;
}

export interface BulkUploadRecordDto {
  id: string;
  uploadCode: string;
  fileName: string;
  uploadMode: BulkUploadMode;
  status: 'PREVIEWED' | 'CONFIRMED' | 'FAILED' | 'CANCELLED';
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  invalidRows: number;
  duplicateSkuRows: number;
  successfulRows: number;
  failedRows: number;
  stockIncreasesCount: number;
  stockDecreasesCount: number;
  uploadedByEmail: string;
  approvedByEmail: string | null;
  confirmedAt: string | null;
  errorSummary: string | null;
  createdAt: string;
  rows?: BulkUploadRowPreviewDto[];
}

export interface SupplierDto {
  id: string;
  name: string;
  company: string;
  contactPerson: string | null;
  phone: string;
  email: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  isActive: boolean;
  productCount: number;
  purchaseCount: number;
  createdAt: string;
}

export interface PurchaseItemDto {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  unitAbbreviation: string;
  quantity: number;
  unitCost: number | null;
  lineTotal: number | null;
  batchNumber: string | null;
  manufacturingDate: string | null;
  expiryDate: string | null;
}

export interface PurchaseDto {
  id: string;
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  supplierCompany: string;
  invoiceNumber: string | null;
  purchaseDate: string;
  status: PurchaseStatus;
  totalAmount: number | null;
  notes: string | null;
  createdByEmail: string;
  receivedByEmail: string | null;
  receivedAt: string | null;
  createdAt: string;
  items: PurchaseItemDto[];
}

export interface InventorySettingsDto {
  defaultMinimumStock: number;
  defaultCriticalStock: number;
  expiryWarningDays: number;
  invitationExpiryHours: number;
  requireReasonForManualAdjust: boolean;
  allowWaiterViewStockQty: boolean;
  enableExpiryAlerts: boolean;
  currencyCode: string;
  updatedAt: string;
}

export interface InventoryOverviewDto {
  kpis: {
    totalProducts: number;
    activeProducts: number;
    archivedProducts: number;
    totalUnitsInStock: number;
    totalInventoryValuationInr: number | null;
    healthyCount: number;
    lowStockCount: number;
    criticalStockCount: number;
    outOfStockCount: number;
    expiringSoonCount: number;
    activeAlertsCount: number;
  };
  productsNeedingReplenishment: InventoryProductDto[];
  recentMovements: StockMovementDto[];
  recentUploads: BulkUploadRecordDto[];
  recentProducts: InventoryProductDto[];
}
