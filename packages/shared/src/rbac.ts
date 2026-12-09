export type PermissionModule =
  | 'Inventory'
  | 'Staff & Roles'
  | 'Branches'
  | 'Workshops'
  | 'Café Operations'
  | 'System & Security';

export interface PermissionDefinition {
  key: PermissionKey;
  module: PermissionModule;
  label: string;
  description: string;
  sensitive?: boolean;
}

export const PERMISSION_DEFINITIONS = [
  // Inventory Module
  {
    key: 'inventory.view',
    module: 'Inventory',
    label: 'View Inventory & Products',
    description: 'View inventory dashboard, catalog list, SKU details, and stock quantities.',
  },
  {
    key: 'inventory.create',
    module: 'Inventory',
    label: 'Add Products',
    description: 'Create new inventory products, opening stock, and custom categories.',
  },
  {
    key: 'inventory.edit',
    module: 'Inventory',
    label: 'Edit Products',
    description: 'Modify product details, SKU, company, brand, selling price, and thresholds.',
  },
  {
    key: 'inventory.archive',
    module: 'Inventory',
    label: 'Archive / Restore Products',
    description: 'Soft-archive discontinued products or reactivate archived items.',
  },
  {
    key: 'inventory.adjust',
    module: 'Inventory',
    label: 'Adjust Stock Quantities',
    description: 'Perform manual + / - stock adjustments and exact quantity reconciliations.',
  },
  {
    key: 'inventory.upload',
    module: 'Inventory',
    label: 'Upload Excel / CSV Sheets',
    description: 'Upload stock files, map columns, and preview bulk quantity diffs.',
  },
  {
    key: 'inventory.upload.approve',
    module: 'Inventory',
    label: 'Confirm Bulk Stock Uploads',
    description: 'Commit previewed Excel/CSV stock replacements or additions to live stock.',
  },
  {
    key: 'inventory.cost.view',
    module: 'Inventory',
    label: 'View Purchase Costs & Valuation',
    description: 'View cost prices, average purchase costs, profit margins, and stock valuation.',
    sensitive: true,
  },
  {
    key: 'inventory.alerts.review',
    module: 'Inventory',
    label: 'Review Stock Alerts',
    description: 'View and mark low-stock, critical, out-of-stock, and expiry alerts as reviewed.',
  },
  {
    key: 'inventory.history.view',
    module: 'Inventory',
    label: 'View Stock Movement Ledger',
    description: 'Inspect and export immutable product and global stock movement audit logs.',
  },
  {
    key: 'inventory.suppliers.view',
    module: 'Inventory',
    label: 'View Suppliers',
    description: 'View vendor directory, contacts, and GSTIN details.',
  },
  {
    key: 'inventory.suppliers.manage',
    module: 'Inventory',
    label: 'Manage Suppliers',
    description: 'Create and edit vendor records and supplier terms.',
  },
  {
    key: 'inventory.purchases.manage',
    module: 'Inventory',
    label: 'Record Purchases & Goods Receipt',
    description: 'Create purchase drafts and confirm goods receipts with batch/expiry logging.',
  },
  {
    key: 'inventory.reports.view',
    module: 'Inventory',
    label: 'View & Export Inventory Reports',
    description: 'Access operational stock, movement, purchase, and expiry reports and CSV/XLSX exports.',
  },

  // Staff & Roles Module
  {
    key: 'staff.view',
    module: 'Staff & Roles',
    label: 'View Staff Directory',
    description: 'View team members, assigned roles, login history, and pending invitations.',
  },
  {
    key: 'staff.invite',
    module: 'Staff & Roles',
    label: 'Invite Employees',
    description: 'Send email invitations to onboard new staff members and resend or cancel invites.',
    sensitive: true,
  },
  {
    key: 'staff.edit',
    module: 'Staff & Roles',
    label: 'Modify Staff Roles & Overrides',
    description: 'Reassign employee roles and grant or restrict individual permissions.',
    sensitive: true,
  },
  {
    key: 'staff.suspend',
    module: 'Staff & Roles',
    label: 'Suspend / Revoke Staff Access',
    description: 'Suspend accounts, reactivate staff, or permanently revoke dashboard access.',
    sensitive: true,
  },
  {
    key: 'roles.view',
    module: 'Staff & Roles',
    label: 'View Roles & Permission Matrix',
    description: 'Inspect configured roles and their permission sets.',
  },
  {
    key: 'roles.manage',
    module: 'Staff & Roles',
    label: 'Manage & Create Custom Roles',
    description: 'Create custom staff roles and customize role permission mappings.',
    sensitive: true,
  },

  // Branches Module (Super Admin / Global)
  {
    key: 'branches.view',
    module: 'Branches',
    label: 'View Branch Directory',
    description: 'View café branches, addresses, and operational status.',
  },
  {
    key: 'branches.manage',
    module: 'Branches',
    label: 'Create & Manage Branches',
    description: 'Create new café branches, update details, and toggle branch availability.',
    sensitive: true,
  },

  // Workshops Module
  {
    key: 'workshops.view',
    module: 'Workshops',
    label: 'View Workshops & Schedules',
    description: 'View café workshop listings, capacities, and public status.',
  },
  {
    key: 'workshops.manage',
    module: 'Workshops',
    label: 'Create, Edit & Cancel Workshops',
    description: 'Publish new workshops, edit schedules/Google Forms, or cancel events.',
    sensitive: true,
  },
  {
    key: 'workshops.registrations.review',
    module: 'Workshops',
    label: 'Review Workshop Registrations & Proofs',
    description: 'Inspect participant registrations, Google Forms imports, and uploaded payment proofs.',
    sensitive: true,
  },
  {
    key: 'workshops.passes.issue',
    module: 'Workshops',
    label: 'Approve, Issue & Revoke Workshop Passes',
    description: 'Approve paid registrations, reject invalid proofs, issue PDF/QR passes, and revoke passes.',
    sensitive: true,
  },

  // Café Operations Module
  {
    key: 'cafe.menu.manage',
    module: 'Café Operations',
    label: 'Manage Café Menu & Specials',
    description: 'Create, edit, toggle availability, and manage public menu items.',
  },
  {
    key: 'cafe.reservations.manage',
    module: 'Café Operations',
    label: 'Manage Table Reservations',
    description: 'View, confirm, reject, or add host notes to guest table bookings.',
  },
  {
    key: 'cafe.reviews.moderate',
    module: 'Café Operations',
    label: 'Moderate Customer Reviews',
    description: 'Approve, reject, or delete guest reviews submitted on the website.',
  },
  {
    key: 'cafe.gallery.manage',
    module: 'Café Operations',
    label: 'Manage Café Gallery',
    description: 'Upload and curate photographs on the public gallery page.',
  },

  // System & Security Module
  {
    key: 'settings.view',
    module: 'System & Security',
    label: 'View System & Inventory Settings',
    description: 'View café timings, inventory default thresholds, and expiry alert windows.',
  },
  {
    key: 'settings.manage',
    module: 'System & Security',
    label: 'Modify Settings & Thresholds',
    description: 'Update inventory alert thresholds, expiry warning rules, and café settings.',
    sensitive: true,
  },
  {
    key: 'audit.view',
    module: 'System & Security',
    label: 'View Security Audit Logs',
    description: 'Inspect immutable admin authentication, staff, and system audit records.',
    sensitive: true,
  },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFINITIONS)[number]['key'];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_DEFINITIONS.map((p) => p.key);

export interface RoleSeedDefinition {
  slug: string;
  name: string;
  description: string;
  isSystem: boolean;
  isSuperAdmin: boolean;
  permissions: PermissionKey[];
}

export const DEFAULT_ROLES_SEED: RoleSeedDefinition[] = [
  {
    slug: 'owner',
    name: 'Owner / Super Admin',
    description:
      'Complete ownership control over inventory, valuation, staff invitations, custom roles, settings, and security audit logs.',
    isSystem: true,
    isSuperAdmin: true,
    permissions: [...ALL_PERMISSION_KEYS],
  },
  {
    slug: 'admin',
    name: 'Branch Admin',
    description:
      'Complete operational & team control for the assigned branch across products, purchases, uploads, reports, workshops, and branch staff.',
    isSystem: true,
    isSuperAdmin: false,
    permissions: [
      'inventory.view',
      'inventory.create',
      'inventory.edit',
      'inventory.archive',
      'inventory.adjust',
      'inventory.upload',
      'inventory.upload.approve',
      'inventory.cost.view',
      'inventory.alerts.review',
      'inventory.history.view',
      'inventory.suppliers.view',
      'inventory.suppliers.manage',
      'inventory.purchases.manage',
      'inventory.reports.view',
      'staff.view',
      'staff.invite',
      'roles.view',
      'workshops.view',
      'workshops.manage',
      'workshops.registrations.review',
      'workshops.passes.issue',
      'cafe.menu.manage',
      'cafe.reviews.moderate',
      'cafe.gallery.manage',
      'settings.view',
    ],
  },
  {
    slug: 'manager',
    name: 'Manager',
    description:
      'Assigned-branch operational control across products, stock adjustments, bulk uploads, suppliers, purchases, alerts, reports, and workshops.',
    isSystem: true,
    isSuperAdmin: false,
    permissions: [
      'inventory.view',
      'inventory.create',
      'inventory.edit',
      'inventory.archive',
      'inventory.adjust',
      'inventory.upload',
      'inventory.upload.approve',
      'inventory.cost.view',
      'inventory.alerts.review',
      'inventory.history.view',
      'inventory.suppliers.view',
      'inventory.suppliers.manage',
      'inventory.purchases.manage',
      'inventory.reports.view',
      'workshops.view',
      'workshops.registrations.review',
      'cafe.menu.manage',
      'cafe.reviews.moderate',
      'cafe.gallery.manage',
      'settings.view',
    ],
  },
  {
    slug: 'inventory_staff',
    name: 'Inventory Staff',
    description:
      'Day-to-day stockroom access within assigned branch to search products, perform manual + / - stock adjustments, upload authorized sheets, and inspect alerts.',
    isSystem: true,
    isSuperAdmin: false,
    permissions: [
      'inventory.view',
      'inventory.adjust',
      'inventory.upload',
      'inventory.alerts.review',
      'inventory.history.view',
      'inventory.suppliers.view',
    ],
  },
  {
    slug: 'waiter',
    name: 'Waiter / Service Staff',
    description:
      'Assigned-branch floor staff read-only visibility into product availability without Super Admin functions, cross-branch access, or cost/stock mutations.',
    isSystem: true,
    isSuperAdmin: false,
    permissions: ['inventory.view'],
  },
];

export function computeEffectivePermissions(params: {
  isSuperAdmin: boolean;
  rolePermissions: string[];
  overrides: Array<{ permissionKey: string; effect: 'ALLOW' | 'DENY' }>;
}): PermissionKey[] {
  if (params.isSuperAdmin) {
    return [...ALL_PERMISSION_KEYS];
  }

  const allowedSet = new Set<string>(params.rolePermissions);
  for (const ov of params.overrides) {
    if (ov.effect === 'ALLOW') {
      allowedSet.add(ov.permissionKey);
    }
  }
  for (const ov of params.overrides) {
    if (ov.effect === 'DENY') {
      allowedSet.delete(ov.permissionKey);
    }
  }

  return ALL_PERMISSION_KEYS.filter((k) => allowedSet.has(k));
}

export function hasPermission(
  permissions: readonly string[] | undefined | null,
  required: PermissionKey
): boolean {
  if (!permissions || permissions.length === 0) return false;
  return permissions.includes(required);
}

export function hasAnyPermission(
  permissions: readonly string[] | undefined | null,
  requiredList: readonly PermissionKey[]
): boolean {
  if (!permissions || permissions.length === 0) return false;
  return requiredList.some((p) => permissions.includes(p));
}
