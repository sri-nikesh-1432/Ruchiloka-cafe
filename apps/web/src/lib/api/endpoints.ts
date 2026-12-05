import type {
  AdjustmentReasonDto,
  AdminSettingsDto,
  AuthUser,
  BulkUploadMode,
  BulkUploadRecordDto,
  CartDto,
  CategoryGroupKind,
  GalleryPhotoDto,
  InventoryBatchDto,
  InventoryCategoryDto,
  InventoryImportDuplicateStrategy,
  InventoryImportFieldKey,
  InventoryOverviewDto,
  InventoryProductDto,
  InventorySettingsDto,
  InventoryUnitDto,
  MenuCategoryDto,
  MenuItemDto,
  OrderHandoffResultDto,
  OrderingProvider,
  OrderingProviderStatusDto,
  PermissionKey,
  PublicGalleryPayloadDto,
  PublicReviewsPayloadDto,
  PublicSiteSettingsDto,
  PurchaseDto,
  PurchaseListSuggestionDto,
  ReservationDto,
  ReservationSlotAvailabilityDto,
  ReservationStatus,
  ReviewModerationStatus,
  RoleDto,
  StaffInvitationDto,
  StaffMemberDto,
  StaffStatus,
  StockAlertDto,
  StockMovementDto,
  SupplierDto,
  WebsiteReviewDto,
  WorkbookAnalysisDto,
} from '@ruchiloka/shared';
import { buildApiV1Url } from '@/config/urls';
import { apiFetch } from './client';

export interface MenuQueryParams {
  category?: string;
  search?: string;
  vegetarian?: boolean;
  available?: boolean;
  featured?: boolean;
  sort?: 'price_asc' | 'price_desc' | 'display';
}

export const api = {
  health: () => apiFetch<{ status: string; timestamp: string; database: string }>('/health'),

  settings: {
    getPublic: () => apiFetch<PublicSiteSettingsDto>('/settings/public'),
  },

  menu: {
    listCategories: () => apiFetch<MenuCategoryDto[]>('/categories'),
    listItems: (params?: MenuQueryParams) =>
      apiFetch<MenuItemDto[]>('/menu', {
        query: params
          ? {
              category: params.category,
              search: params.search,
              vegetarian: params.vegetarian,
              available: params.available,
              featured: params.featured,
              sort: params.sort,
            }
          : undefined,
      }),
    getItem: (id: string) => apiFetch<MenuItemDto>(`/menu/${encodeURIComponent(id)}`),
  },

  auth: {
    me: () => apiFetch<{ user: AuthUser | null }>('/auth/me'),
    register: (data: { name: string; email: string; phone?: string; password: string }) =>
      apiFetch<{ user: AuthUser; verificationEmailSent: boolean }>('/auth/register', {
        method: 'POST',
        body: data,
      }),
    login: (data: { email: string; password: string }) =>
      apiFetch<{ user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: data,
      }),
    logout: () =>
      apiFetch<{ success: boolean }>('/auth/logout', {
        method: 'POST',
      }),
    updateProfile: (data: { name: string; phone?: string }) =>
      apiFetch<{ user: AuthUser }>('/auth/profile', {
        method: 'PATCH',
        body: data,
      }),
  },

  cart: {
    get: () => apiFetch<CartDto>('/cart'),
    addItem: (data: {
      menuItemId: string;
      variantId?: string | null;
      addonIds?: string[];
      quantity: number;
      specialInstructions?: string;
    }) =>
      apiFetch<CartDto>('/cart/items', {
        method: 'POST',
        body: data,
      }),
    updateItem: (itemId: string, data: { quantity: number; specialInstructions?: string }) =>
      apiFetch<CartDto>(`/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'PATCH',
        body: data,
      }),
    removeItem: (itemId: string) =>
      apiFetch<CartDto>(`/cart/items/${encodeURIComponent(itemId)}`, {
        method: 'DELETE',
      }),
    syncGuestItems: (
      items: Array<{
        menuItemId: string;
        variantId?: string | null;
        addonIds?: string[];
        quantity: number;
        specialInstructions?: string;
      }>
    ) =>
      apiFetch<CartDto>('/cart/sync', {
        method: 'POST',
        body: { items },
      }),
    clear: () =>
      apiFetch<CartDto>('/cart', {
        method: 'DELETE',
      }),
  },

  ordering: {
    getProviders: () => apiFetch<OrderingProviderStatusDto[]>('/ordering/providers'),
    prepare: (items?: Array<{ menuItemId: string; variantId?: string | null; addonIds?: string[]; quantity: number; specialInstructions?: string }>) =>
      apiFetch<{
        items: Array<{
          menuItemId: string;
          name: string;
          variantName: string | null;
          addons: string[];
          quantity: number;
          lineTotalInr: number;
        }>;
        subtotalInr: number;
        orderSummaryText: string;
      }>('/ordering/prepare', {
        method: 'POST',
        body: items ? { items } : {},
      }),
    handoff: (
      provider: OrderingProvider,
      items?: Array<{ menuItemId: string; variantId?: string | null; addonIds?: string[]; quantity: number; specialInstructions?: string }>
    ) =>
      apiFetch<OrderHandoffResultDto>(`/ordering/${provider.toLowerCase()}/handoff`, {
        method: 'POST',
        body: items ? { provider, items } : { provider },
      }),
    myHistory: () =>
      apiFetch<
        Array<{
          id: string;
          provider: OrderingProvider;
          mode: string;
          cartTransferred: boolean;
          subtotalInr: number;
          redirectUrl: string | null;
          summarySnapshot: string;
          createdAt: string;
        }>
      >('/ordering/my'),
  },

  reservations: {
    availability: (dateIso: string, guestCount: number) =>
      apiFetch<{ date: string; slots: ReservationSlotAvailabilityDto[] }>(
        '/reservations/availability',
        {
          query: { date: dateIso, guests: guestCount },
        }
      ),
    create: (data: {
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      reservationDate: string;
      reservationTime: string;
      guestCount: number;
      specialRequests?: string;
    }) =>
      apiFetch<{ reservation: ReservationDto; emailNotificationQueued: boolean }>('/reservations', {
        method: 'POST',
        body: data,
      }),
    myBookings: () => apiFetch<ReservationDto[]>('/reservations/my'),
    getById: (id: string) => apiFetch<ReservationDto>(`/reservations/${encodeURIComponent(id)}`),
    cancel: (id: string) =>
      apiFetch<ReservationDto>(`/reservations/${encodeURIComponent(id)}/cancel`, {
        method: 'PATCH',
      }),
  },

  contact: {
    submit: (data: {
      name: string;
      email: string;
      phone?: string;
      subject: string;
      message: string;
    }) =>
      apiFetch<{ id: string; submittedAt: string }>('/contact', {
        method: 'POST',
        body: data,
      }),
  },

  reviews: {
    listApproved: () => apiFetch<PublicReviewsPayloadDto>('/reviews'),
    submit: (data: {
      customerName: string;
      rating: number;
      title?: string;
      message: string;
      photoFile?: File | null;
    }) => {
      if (data.photoFile) {
        const formData = new FormData();
        formData.append('customerName', data.customerName);
        formData.append('rating', String(data.rating));
        if (data.title) formData.append('title', data.title);
        formData.append('message', data.message);
        formData.append('photo', data.photoFile);
        return apiFetch<{ review: WebsiteReviewDto; message: string }>('/reviews', {
          method: 'POST',
          body: formData,
        });
      }
      return apiFetch<{ review: WebsiteReviewDto; message: string }>('/reviews', {
        method: 'POST',
        body: {
          customerName: data.customerName,
          rating: data.rating,
          title: data.title || '',
          message: data.message,
        },
      });
    },
  },

  gallery: {
    list: (category?: string) =>
      apiFetch<PublicGalleryPayloadDto>('/gallery', {
        query: category && category !== 'all' ? { category } : undefined,
      }),
  },

  admin: {
    dashboard: () =>
      apiFetch<{
        metrics: {
          totalReservations: number;
          pendingReservations: number;
          confirmedReservations: number;
          totalUsers: number;
          totalMenuItems: number;
          availableMenuItems: number;
          unavailableMenuItems: number;
          recentEnquiriesCount: number;
          pendingReviewsCount?: number;
          approvedReviewsCount?: number;
          publishedGalleryCount?: number;
        };
        recentReservations: ReservationDto[];
        recentEnquiries: Array<{
          id: string;
          name: string;
          email: string;
          phone: string | null;
          subject: string;
          message: string;
          status: string;
          createdAt: string;
        }>;
      }>('/admin/dashboard'),

    listReservations: (params?: { date?: string; status?: string; search?: string }) =>
      apiFetch<ReservationDto[]>('/admin/reservations', { query: params }),

    updateReservationStatus: (id: string, status: ReservationStatus, adminNotes?: string) =>
      apiFetch<ReservationDto>(`/admin/reservations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status, adminNotes },
      }),

    listMenuItems: () => apiFetch<MenuItemDto[]>('/admin/menu'),
    createMenuItem: (data: Record<string, unknown>) =>
      apiFetch<MenuItemDto>('/admin/menu', { method: 'POST', body: data }),
    updateMenuItem: (id: string, data: Record<string, unknown>) =>
      apiFetch<MenuItemDto>(`/admin/menu/${encodeURIComponent(id)}`, { method: 'PATCH', body: data }),
    deleteMenuItem: (id: string) =>
      apiFetch<{ deleted: boolean }>(`/admin/menu/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    uploadMenuImage: (file: File) => {
      const formData = new FormData();
      formData.append('image', file);
      return apiFetch<{ imageUrl: string }>('/admin/menu/upload-image', {
        method: 'POST',
        body: formData,
      });
    },

    listCustomers: (search?: string) =>
      apiFetch<
        Array<{
          id: string;
          name: string;
          email: string;
          phone: string | null;
          role: string;
          emailVerified: boolean;
          createdAt: string;
          _count: { reservations: number; orderHandoffs: number };
        }>
      >('/admin/customers', { query: { search } }),

    getSettings: () => apiFetch<AdminSettingsDto>('/admin/settings'),
    updateSettings: (data: Record<string, unknown>) =>
      apiFetch<AdminSettingsDto>('/admin/settings', { method: 'PATCH', body: data }),

    listAuditLogs: () =>
      apiFetch<
        Array<{
          id: string;
          action: string;
          entityType: string;
          entityId: string | null;
          actorEmail: string | null;
          metadata: unknown;
          createdAt: string;
        }>
      >('/admin/audit-logs'),

    listReviews: (status?: string) =>
      apiFetch<{
        reviews: WebsiteReviewDto[];
        counts: {
          pendingCount: number;
          approvedCount: number;
          rejectedCount: number;
          totalCount: number;
        };
      }>('/admin/reviews', { query: status ? { status } : undefined }),

    moderateReview: (id: string, status: ReviewModerationStatus, adminNote?: string) =>
      apiFetch<WebsiteReviewDto>(`/admin/reviews/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status, adminNote },
      }),

    deleteReview: (id: string) =>
      apiFetch<{ deleted: boolean }>(`/admin/reviews/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),

    listGallery: () => apiFetch<GalleryPhotoDto[]>('/admin/gallery'),
    createGalleryPhoto: (data: Record<string, unknown>) =>
      apiFetch<GalleryPhotoDto>('/admin/gallery', { method: 'POST', body: data }),
    updateGalleryPhoto: (id: string, data: Record<string, unknown>) =>
      apiFetch<GalleryPhotoDto>(`/admin/gallery/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: data,
      }),
    deleteGalleryPhoto: (id: string) =>
      apiFetch<{ deleted: boolean }>(`/admin/gallery/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    uploadGalleryImage: (file: File) => {
      const formData = new FormData();
      formData.append('image', file);
      return apiFetch<{ imageUrl: string }>('/admin/gallery/upload-image', {
        method: 'POST',
        body: formData,
      });
    },
  },

  adminAuth: {
    bootstrapStatus: () =>
      apiFetch<{ needsOwnerSetup: boolean; webClaimEnabled: boolean }>('/admin/auth/bootstrap-status'),
    bootstrapOwner: (data: {
      setupToken: string;
      name: string;
      email: string;
      phone?: string;
      password: string;
    }) =>
      apiFetch<{ user: AuthUser }>('/admin/auth/bootstrap-owner', {
        method: 'POST',
        body: data,
      }),
    login: (data: { email: string; password: string }) =>
      apiFetch<{ user: AuthUser }>('/admin/auth/login', {
        method: 'POST',
        body: data,
      }),
    forgotPassword: (email: string) =>
      apiFetch<{ message: string }>('/admin/auth/forgot-password', {
        method: 'POST',
        body: { email },
      }),
    resetPassword: (data: { token: string; password: string }) =>
      apiFetch<{ message: string }>('/admin/auth/reset-password', {
        method: 'POST',
        body: data,
      }),
  },

  staff: {
    list: () => apiFetch<{ staff: StaffMemberDto[]; invitations: StaffInvitationDto[] }>('/admin/staff'),
    update: (
      id: string,
      data: {
        roleId?: string;
        department?: string | null;
        phone?: string | null;
        notes?: string | null;
        status?: StaffStatus;
        customOverrides?: Array<{ permissionKey: PermissionKey; effect: 'ALLOW' | 'DENY' }>;
      }
    ) =>
      apiFetch<StaffMemberDto>(`/admin/staff/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: data,
      }),
    invite: (data: {
      fullName: string;
      email: string;
      roleId: string;
      phone?: string;
      department?: string;
      notes?: string;
      expiryHours?: number;
      sendEmail?: boolean;
      customOverrides?: Array<{ permissionKey: PermissionKey; effect: 'ALLOW' | 'DENY' }>;
    }) =>
      apiFetch<{
        invitation: StaffInvitationDto;
        emailSent: boolean;
        fallbackAcceptUrl?: string;
      }>('/admin/invitations', {
        method: 'POST',
        body: data,
      }),
    resendInvite: (id: string) =>
      apiFetch<{
        invitation: StaffInvitationDto;
        emailSent: boolean;
        fallbackAcceptUrl?: string;
      }>(`/admin/invitations/${encodeURIComponent(id)}/resend`, {
        method: 'POST',
      }),
    cancelInvite: (id: string) =>
      apiFetch<{ cancelled: boolean; id: string }>(
        `/admin/invitations/${encodeURIComponent(id)}/cancel`,
        { method: 'POST' }
      ),
    verifyInvite: (token: string) =>
      apiFetch<{
        email: string;
        fullName: string;
        phone: string | null;
        department: string | null;
        roleName: string;
        expiresAt: string;
        hasExistingAccount: boolean;
      }>('/admin/invitations/verify', { query: { token } }),
    acceptInvite: (data: { token: string; fullName: string; phone?: string; password?: string }) =>
      apiFetch<{ user: AuthUser }>('/admin/invitations/accept', {
        method: 'POST',
        body: data,
      }),
    listRoles: () => apiFetch<RoleDto[]>('/admin/roles'),
    listPermissions: () =>
      apiFetch<
        Array<{ id: string; key: PermissionKey; module: string; label: string; description: string }>
      >('/admin/roles/permissions'),
    createRole: (data: {
      name: string;
      slug?: string;
      description?: string;
      permissions: PermissionKey[];
    }) => apiFetch<RoleDto>('/admin/roles', { method: 'POST', body: data }),
    updateRole: (
      id: string,
      data: { name?: string; description?: string | null; permissions?: PermissionKey[] }
    ) =>
      apiFetch<RoleDto>(`/admin/roles/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: data,
      }),
  },

  inventory: {
    overview: () => apiFetch<InventoryOverviewDto>('/admin/inventory/overview'),
    meta: (includeArchived = false) =>
      apiFetch<{ categories: InventoryCategoryDto[]; units: InventoryUnitDto[] }>(
        '/admin/inventory/meta',
        { query: includeArchived ? { includeArchived: 'true' } : undefined }
      ),
    createCategory: (data: {
      name: string;
      description?: string;
      parentId?: string | null;
      groupKind?: CategoryGroupKind;
    }) =>
      apiFetch<InventoryCategoryDto>('/admin/inventory/categories', { method: 'POST', body: data }),
    updateCategory: (
      id: string,
      data: {
        name?: string;
        description?: string | null;
        isActive?: boolean;
        moveProductsToCategoryId?: string;
      }
    ) =>
      apiFetch<{ category: InventoryCategoryDto; movedProductsCount: number }>(
        `/admin/inventory/categories/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: data }
      ),
    listReasons: () => apiFetch<AdjustmentReasonDto[]>('/admin/inventory/reasons'),
    createReason: (data: {
      label: string;
      description?: string;
      defaultDirection?: 'INCREASE' | 'DECREASE' | 'ANY';
      requiresExplanation?: boolean;
    }) => apiFetch<AdjustmentReasonDto>('/admin/inventory/reasons', { method: 'POST', body: data }),
    createUnit: (data: {
      code: string;
      name: string;
      abbreviation: string;
      allowDecimal: boolean;
    }) => apiFetch<InventoryUnitDto>('/admin/inventory/units', { method: 'POST', body: data }),

    listProducts: (params?: {
      page?: number;
      pageSize?: number;
      search?: string;
      categoryId?: string;
      subcategoryId?: string;
      groupKind?: string;
      supplierId?: string;
      health?: string;
      active?: 'all' | 'active' | 'archived';
      sort?: string;
    }) =>
      apiFetch<{
        items: InventoryProductDto[];
        total: number;
        page: number;
        pageSize: number;
        totalPages: number;
      }>('/admin/inventory/products', { query: params }),

    getProduct: (id: string) =>
      apiFetch<{
        product: InventoryProductDto;
        batches: InventoryBatchDto[];
        movements: StockMovementDto[];
        alerts: StockAlertDto[];
      }>(`/admin/inventory/products/${encodeURIComponent(id)}`),

    createProduct: (data: Record<string, unknown>) =>
      apiFetch<InventoryProductDto>('/admin/inventory/products', { method: 'POST', body: data }),

    updateProduct: (id: string, data: Record<string, unknown>) =>
      apiFetch<InventoryProductDto>(`/admin/inventory/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: data,
      }),

    archiveProduct: (id: string, isActive: boolean) =>
      apiFetch<InventoryProductDto>(`/admin/inventory/products/${encodeURIComponent(id)}/archive`, {
        method: 'POST',
        body: { isActive },
      }),

    adjustStock: (
      id: string,
      data: {
        mode: 'INCREMENT' | 'DECREMENT' | 'SET_EXACT';
        quantityValue: number;
        expectedVersion: number;
        reasonCode: string;
        notes?: string;
        isReusableReturn?: boolean;
      }
    ) =>
      apiFetch<{ product: InventoryProductDto; movement: StockMovementDto }>(
        `/admin/inventory/products/${encodeURIComponent(id)}/adjust`,
        { method: 'POST', body: data }
      ),

    listUploads: () => apiFetch<BulkUploadRecordDto[]>('/admin/inventory/uploads'),

    inspectBulkUpload: (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      return apiFetch<WorkbookAnalysisDto>('/admin/inventory/uploads/inspect', {
        method: 'POST',
        body: formData,
      });
    },

    previewBulkUpload: (
      file: File,
      uploadMode: BulkUploadMode,
      options: {
        columnMapping?: Partial<Record<InventoryImportFieldKey, string>>;
        sheetName?: string;
        headerRowIndex?: number;
        duplicateStrategy?: InventoryImportDuplicateStrategy;
      } = {}
    ) => {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('uploadMode', uploadMode);
      if (options.columnMapping) {
        formData.append('columnMapping', JSON.stringify(options.columnMapping));
      }
      if (options.sheetName) formData.append('sheetName', options.sheetName);
      if (options.headerRowIndex) formData.append('headerRowIndex', String(options.headerRowIndex));
      if (options.duplicateStrategy) {
        formData.append('duplicateStrategy', options.duplicateStrategy);
      }
      return apiFetch<{
        upload: BulkUploadRecordDto;
        detectedHeaders: string[];
        duplicateWarning: string | null;
        warnings: string[];
        analysis: WorkbookAnalysisDto;
        mapping: Partial<Record<InventoryImportFieldKey, string>>;
        sheetName: string;
        headerRowIndex: number;
      }>('/admin/inventory/uploads/preview', { method: 'POST', body: formData });
    },

    confirmBulkUpload: (data: {
      uploadId: string;
      createMissingProducts?: boolean;
      defaultCategoryId?: string;
      defaultSubcategoryId?: string;
      defaultUnitId?: string;
      resolutions?: Record<
        string,
        { action: 'USE_EXISTING' | 'CREATE_NEW' | 'SKIP'; productId?: string }
      >;
    }) =>
      apiFetch<BulkUploadRecordDto>('/admin/inventory/uploads/confirm', {
        method: 'POST',
        body: data,
      }),

    getTemplateUrl: (format: 'xlsx' | 'csv') =>
      `${buildApiV1Url('/admin/inventory/uploads/template')}?format=${format}`,

    getUploadReportUrl: (uploadId: string, format: 'xlsx' | 'csv') =>
      `${buildApiV1Url(`/admin/inventory/uploads/${encodeURIComponent(uploadId)}/report`)}?format=${format}`,

    listAlerts: (params?: { status?: string; alertType?: string }) =>
      apiFetch<StockAlertDto[]>('/admin/inventory/alerts', { query: params }),

    reviewAlert: (id: string, reviewNote?: string) =>
      apiFetch<StockAlertDto>(`/admin/inventory/alerts/${encodeURIComponent(id)}/review`, {
        method: 'POST',
        body: { reviewNote: reviewNote || '' },
      }),

    listMovements: (params?: {
      page?: number;
      pageSize?: number;
      productId?: string;
      categoryId?: string;
      groupKind?: string;
      reason?: string;
      movementType?: string;
      search?: string;
      fromDate?: string;
      toDate?: string;
    }) =>
      apiFetch<{
        items: StockMovementDto[];
        total: number;
        page: number;
        pageSize: number;
        totalPages: number;
      }>('/admin/inventory/movements', { query: params }),

    listSuppliers: () => apiFetch<SupplierDto[]>('/admin/inventory/suppliers'),
    createSupplier: (data: Record<string, unknown>) =>
      apiFetch<SupplierDto>('/admin/inventory/suppliers', { method: 'POST', body: data }),
    updateSupplier: (id: string, data: Record<string, unknown>) =>
      apiFetch<SupplierDto>(`/admin/inventory/suppliers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: data,
      }),

    getPurchaseSuggestions: () =>
      apiFetch<PurchaseListSuggestionDto[]>('/admin/inventory/purchase-list/suggestions'),
    getPurchaseListExportUrl: (format: 'xlsx' | 'csv') =>
      `${buildApiV1Url('/admin/inventory/purchase-list/export')}?format=${format}`,

    listPurchases: () => apiFetch<PurchaseDto[]>('/admin/inventory/purchases'),
    createPurchase: (data: Record<string, unknown>) =>
      apiFetch<PurchaseDto>('/admin/inventory/purchases', { method: 'POST', body: data }),
    updatePurchaseStatus: (id: string, data: { status: 'CONFIRMED' | 'ORDERED' | 'CANCELLED'; notes?: string }) =>
      apiFetch<PurchaseDto>(`/admin/inventory/purchases/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: data,
      }),
    receivePurchaseStock: (
      id: string,
      data: {
        idempotencyKey?: string;
        notes?: string;
        unreceivedAction?: 'BACKORDER' | 'SPLIT_TO_NEW_ORDER' | 'CLOSE_SHORT';
        splitTargetStatus?: 'DRAFT' | 'CONFIRMED';
        items: Array<{
          purchaseItemId: string;
          quantityReceived: number;
          quantityRejected?: number;
          rejectionReason?: string;
          unitCost?: number;
          batchNumber?: string;
          manufacturingDate?: string;
          expiryDate?: string;
        }>;
      }
    ) =>
      apiFetch<PurchaseDto>(`/admin/inventory/purchases/${encodeURIComponent(id)}/receive-stock`, {
        method: 'POST',
        body: data,
      }),
    confirmPurchaseReceipt: (id: string) =>
      apiFetch<PurchaseDto>(`/admin/inventory/purchases/${encodeURIComponent(id)}/receive`, {
        method: 'POST',
      }),

    getReport: (params: { type: string; fromDate?: string; toDate?: string }) =>
      apiFetch<{
        reportType: string;
        title: string;
        generatedAt: string;
        columns: Array<{ key: string; label: string }>;
        rows: Array<Record<string, unknown>>;
        summary: Record<string, string | number>;
      }>('/admin/inventory/reports', { query: params }),

    getReportExportUrl: (params: {
      type: string;
      format: 'xlsx' | 'csv';
      fromDate?: string;
      toDate?: string;
    }) => {
      const url = new URL(buildApiV1Url('/admin/inventory/reports/export'));
      url.searchParams.set('type', params.type);
      url.searchParams.set('format', params.format);
      if (params.fromDate) url.searchParams.set('fromDate', params.fromDate);
      if (params.toDate) url.searchParams.set('toDate', params.toDate);
      return url.toString();
    },

    getSettings: () => apiFetch<InventorySettingsDto>('/admin/inventory/settings'),
    updateSettings: (data: Partial<InventorySettingsDto>) =>
      apiFetch<InventorySettingsDto>('/admin/inventory/settings', {
        method: 'PATCH',
        body: data,
      }),
  },
};
