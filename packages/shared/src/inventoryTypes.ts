import type { PermissionKey } from './rbac';
import type { CategoryGroupKind, InventoryStockHealth } from './inventory';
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
  branchId: string | null;
  branchSlug: string | null;
  branchName: string | null;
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
  branchId?: string | null;
  branchSlug?: string | null;
  branchName?: string | null;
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
  branchId?: string | null;
  branchSlug?: string | null;
  branchName?: string | null;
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
  parentId: string | null;
  parentName: string | null;
  groupKind: CategoryGroupKind;
  isActive: boolean;
  isSystem: boolean;
  displayOrder: number;
  productCount?: number;
  subcategories?: InventoryCategoryDto[];
}

export interface InventoryUnitDto {
  id: string;
  code: string;
  name: string;
  abbreviation: string;
  allowDecimal: boolean;
  isSystem: boolean;
}

export interface AdjustmentReasonDto {
  id: string;
  code: string;
  label: string;
  description: string | null;
  defaultDirection: 'INCREASE' | 'DECREASE' | 'ANY';
  requiresExplanation: boolean;
  isSystem: boolean;
  isActive: boolean;
  displayOrder: number;
}

export interface InventoryProductDto {
  id: string;
  branchId?: string | null;
  branchName?: string | null;
  productNumber: number;
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  categoryGroupKind: CategoryGroupKind;
  subcategoryId: string | null;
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
  restockTarget: number | null;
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
  branchId?: string | null;
  branchName?: string | null;
  productId: string;
  productNumber: number;
  productName: string;
  companyName: string;
  productSku: string;
  categoryName: string;
  categoryGroupKind: CategoryGroupKind;
  subcategoryName: string | null;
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
  branchId?: string | null;
  branchName?: string | null;
  productId: string;
  productNumber: number;
  productName: string;
  companyName: string;
  productSku: string;
  categoryName: string;
  categoryGroupKind: CategoryGroupKind;
  subcategoryName: string | null;
  unitAbbreviation: string;
  currentQuantity: number;
  minimumStock: number;
  criticalStock: number;
  restockTarget: number | null;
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

export type InventoryImportFieldKey =
  | 'name'
  | 'sku'
  | 'barcode'
  | 'companyName'
  | 'brandName'
  | 'category'
  | 'subcategory'
  | 'quantity'
  | 'unit'
  | 'purchasePrice'
  | 'sellingPrice'
  | 'minimumStock'
  | 'restockTarget'
  | 'supplier'
  | 'batch'
  | 'expiryDate'
  | 'description'
  | 'ignore';

export type InventoryImportConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export interface ImportColumnSuggestionDto {
  columnIndex: number;
  header: string;
  field: InventoryImportFieldKey;
  confidence: InventoryImportConfidence;
  reason: string;
}

export interface ImportSheetPreviewDto {
  name: string;
  rowCount: number;
  columnCount: number;
  headerRowIndex: number;
  headers: string[];
  sampleRows: string[][];
  /** First rows of the sheet so the administrator can pick a different header row. */
  previewRows: string[][];
  suggestions: ImportColumnSuggestionDto[];
}

export interface WorkbookAnalysisDto {
  fileName: string;
  format: 'xlsx' | 'xls' | 'csv';
  sheets: ImportSheetPreviewDto[];
  /** The sheet that looks most like a product stock list, chosen automatically. */
  recommendedSheetName: string | null;
  warnings: string[];
}

export type InventoryImportDuplicateStrategy = 'REVIEW' | 'COMBINE' | 'FIRST' | 'LAST';

export interface BulkUploadCandidateDto {
  productId: string;
  productNumber: number;
  name: string;
  companyName: string;
  unitAbbreviation: string;
  currentQuantity: number;
}

export interface BulkUploadRowPreviewDto {
  id: string;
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
  proposedHealth: InventoryStockHealth | null;
  matchStatus: 'MATCHED' | 'NEW_PRODUCT' | 'AMBIGUOUS' | 'DUPLICATE_ROW' | 'UNMATCHED' | 'DUPLICATE_SKU' | 'INVALID';
  candidates: BulkUploadCandidateDto[];
  validationError: string | null;
  applied: boolean;
  rawRow: Record<string, unknown>;
  proposedFieldChanges?: Array<{ field: string; from: string | null; to: string }>;
  duplicateOfRow?: number | null;
}

export interface BulkUploadRecordDto {
  id: string;
  branchId?: string | null;
  branchName?: string | null;
  uploadCode: string;
  fileName: string;
  uploadMode: BulkUploadMode;
  status: 'PREVIEWED' | 'CONFIRMED' | 'FAILED' | 'CANCELLED';
  totalRows: number;
  matchedRows: number;
  unmatchedRows: number;
  newProductsCount: number;
  ambiguousRowsCount: number;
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
  branchId?: string | null;
  branchName?: string | null;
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
  productNumber: number;
  productName: string;
  companyName: string;
  productSku: string;
  categoryGroupKind: CategoryGroupKind;
  categoryName: string;
  subcategoryName: string | null;
  unitAbbreviation: string;
  quantity: number;
  receivedQuantity: number;
  rejectedQuantity: number;
  shortClosedQuantity: number;
  remainingQuantity: number;
  unitCost: number | null;
  lineTotal: number | null;
  batchNumber: string | null;
  manufacturingDate: string | null;
  expiryDate: string | null;
  notes: string | null;
}

export interface PurchaseReceiptItemDto {
  id: string;
  purchaseItemId: string;
  productId: string;
  productNumber: number;
  productName: string;
  companyName: string;
  unitAbbreviation: string;
  quantityReceived: number;
  quantityRejected: number;
  rejectionReason: string | null;
  unitCost: number | null;
}

export interface PurchaseReceiptDto {
  id: string;
  receiptNumber: string;
  notes: string | null;
  receivedByEmail: string;
  receivedAt: string;
  items: PurchaseReceiptItemDto[];
}

export interface PurchaseDto {
  id: string;
  branchId?: string | null;
  branchName?: string | null;
  purchaseNumber: string;
  purchaseTitle: string | null;
  supplierId: string | null;
  supplierName: string | null;
  supplierCompany: string | null;
  invoiceNumber: string | null;
  purchaseDate: string;
  status: PurchaseStatus;
  totalAmount: number | null;
  notes: string | null;
  createdByEmail: string;
  confirmedByEmail: string | null;
  confirmedAt: string | null;
  orderedByEmail: string | null;
  orderedAt: string | null;
  receivedByEmail: string | null;
  receivedAt: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  splitFromPurchaseId: string | null;
  splitFromPurchaseNumber: string | null;
  splitChildPurchases: Array<{ id: string; purchaseNumber: string; status: PurchaseStatus }>;
  splitPurchase?: PurchaseDto | null;
  createdAt: string;
  items: PurchaseItemDto[];
  receipts: PurchaseReceiptDto[];
}

export interface PurchaseListSuggestionDto {
  productId: string;
  productNumber: number;
  productName: string;
  companyName: string;
  categoryId: string;
  categoryName: string;
  categoryGroupKind: CategoryGroupKind;
  subcategoryId: string | null;
  subcategoryName: string | null;
  unitId: string;
  unitAbbreviation: string;
  currentQuantity: number;
  minimumStock: number;
  criticalStock: number;
  restockTarget: number | null;
  pendingOrderedQuantity: number;
  suggestedQuantity: number;
  estimatedUnitCost: number | null;
  estimatedLineTotal: number | null;
  supplierId: string | null;
  supplierName: string | null;
  stockHealth: InventoryStockHealth;
  priority: 'OUT_OF_STOCK' | 'CRITICAL' | 'LOW';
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

export interface CategoryHealthSummaryDto {
  categoryId: string;
  name: string;
  slug: string;
  groupKind: CategoryGroupKind;
  totalProducts: number;
  healthyCount: number;
  lowStockCount: number;
  criticalStockCount: number;
  outOfStockCount: number;
}

export interface UsageInsightItemDto {
  productId: string;
  productNumber: number;
  productName: string;
  companyName: string;
  unitAbbreviation: string;
  totalDecreased: number;
  decreaseEventsCount: number;
  lastMovementAt: string | null;
}

export interface DailyStockFlowPointDto {
  date: string;
  label: string;
  stockIn: number;
  stockOut: number;
  wastageOut: number;
  eventsCount: number;
}

export interface SubcategoryAnalyticsDto {
  categoryId: string;
  name: string;
  parentName: string | null;
  groupKind: CategoryGroupKind;
  productCount: number;
  urgentCount: number;
  valuationInr: number | null;
}

export interface WastageBreakdownItemDto {
  category: 'DAMAGED' | 'EXPIRED' | 'WASTAGE' | 'INTERNAL_USE';
  label: string;
  totalQty: number;
  eventsCount: number;
}

export interface InventoryOverviewDto {
  generatedAt: string;
  branchId?: string | null;
  branchName?: string | null;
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
    expiredCount: number;
    activeAlertsCount: number;
    pendingDeliveriesCount: number;
  };
  categorySummaries: CategoryHealthSummaryDto[];
  subcategoryBreakdown: SubcategoryAnalyticsDto[];
  dailyTrend: DailyStockFlowPointDto[];
  wastageBreakdown: WastageBreakdownItemDto[];
  productRunwayDays: Record<string, number | null>;
  productsNeedingReplenishment: InventoryProductDto[];
  pendingDeliveries: PurchaseDto[];
  fastMovingProducts: UsageInsightItemDto[];
  slowMovingProducts: InventoryProductDto[];
  recentMovements: StockMovementDto[];
  recentUploads: BulkUploadRecordDto[];
  recentProducts: InventoryProductDto[];
}
