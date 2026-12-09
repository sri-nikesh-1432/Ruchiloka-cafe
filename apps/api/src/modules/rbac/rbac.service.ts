import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {
  InvitationStatus,
  PermissionOverrideEffect,
  Prisma,
  StaffStatus,
  UserRole,
} from '@prisma/client';
import {
  ADJUSTMENT_REASON_OPTIONS,
  computeEffectivePermissions,
  DEFAULT_INVENTORY_CATEGORIES,
  DEFAULT_INVENTORY_UNITS,
  DEFAULT_ROLES_SEED,
  PERMISSION_DEFINITIONS,
  PRIMARY_CATEGORY_TREE,
  type PermissionKey,
  type RoleDto,
  type StaffInvitationDto,
  type StaffMemberDto,
  type StaffPermissionOverrideDto,
} from '@ruchiloka/shared';
import { getConfig } from '../../config/env';
import {
  assertRecordBranchAccess,
  resolveAuthorizedBranchScope,
  resolveWriteBranchId,
} from '../../lib/branchScope';
import { generateOpaqueToken, sha256Hex } from '../../lib/crypto';
import { HttpError } from '../../lib/errors';
import { runWithRbacContext, runWithSystemRls } from '../../lib/rlsContext';
import type { AuthenticatedRequestUser } from '../../middleware/auth';
import { recordAuditLog } from '../audit/audit.service';
import { ensureCanonicalBranchesSeeded } from '../branches/branches.service';
import { dispatchStaffInvitationEmail } from '../email/email.service';
import { seedBaselineDatabase } from './seedBaseline';

export async function ensureRbacCatalogSeeded(tx: Prisma.TransactionClient): Promise<void> {
  // 0. Ensure canonical Ruchiloka branches exist before branch-scoped records
  await ensureCanonicalBranchesSeeded(tx);

  // 1. Seed all canonical permission identifiers
  const permissionIdByKey = new Map<string, string>();
  for (const def of PERMISSION_DEFINITIONS) {
    const upserted = await tx.permission.upsert({
      where: { key: def.key },
      update: {
        module: def.module,
        label: def.label,
        description: def.description,
      },
      create: {
        key: def.key,
        module: def.module,
        label: def.label,
        description: def.description,
      },
    });
    permissionIdByKey.set(def.key, upserted.id);
  }

  // 2. Seed initial roles (only populate default permissions when role has 0 permissions yet)
  for (const roleDef of DEFAULT_ROLES_SEED) {
    const existing = await tx.role.findUnique({
      where: { slug: roleDef.slug },
      include: { permissions: true },
    });

    if (!existing) {
      const createdRole = await tx.role.create({
        data: {
          slug: roleDef.slug,
          name: roleDef.name,
          description: roleDef.description,
          isSystem: roleDef.isSystem,
          isSuperAdmin: roleDef.isSuperAdmin,
        },
      });

      const mappings = roleDef.permissions
        .map((k) => permissionIdByKey.get(k))
        .filter((pid): pid is string => Boolean(pid))
        .map((permissionId) => ({ roleId: createdRole.id, permissionId }));

      if (mappings.length > 0) {
        await tx.rolePermission.createMany({ data: mappings, skipDuplicates: true });
      }
    } else if (roleDef.isSuperAdmin || existing.permissions.length === 0) {
      // Owner always receives every permission (including newly introduced keys)
      const mappings = roleDef.permissions
        .map((k) => permissionIdByKey.get(k))
        .filter((pid): pid is string => Boolean(pid))
        .map((permissionId) => ({ roleId: existing.id, permissionId }));

      if (mappings.length > 0) {
        await tx.rolePermission.createMany({ data: mappings, skipDuplicates: true });
      }
    } else if (roleDef.slug === 'admin') {
      // Keep Branch Admin name & new non-super-admin permissions aligned safely
      if (existing.name === 'Admin') {
        await tx.role.update({
          where: { id: existing.id },
          data: { name: roleDef.name, description: roleDef.description },
        });
      }
      const mappings = roleDef.permissions
        .map((k) => permissionIdByKey.get(k))
        .filter((pid): pid is string => Boolean(pid))
        .map((permissionId) => ({ roleId: existing.id, permissionId }));

      if (mappings.length > 0) {
        await tx.rolePermission.createMany({ data: mappings, skipDuplicates: true });
      }
    }
  }

  // 3. Ensure default inventory units, categories & settings exist
  for (const u of DEFAULT_INVENTORY_UNITS) {
    await tx.inventoryUnit.upsert({
      where: { code: u.code },
      update: {},
      create: {
        code: u.code,
        name: u.name,
        abbreviation: u.abbreviation,
        allowDecimal: u.allowDecimal,
        isSystem: u.isSystem,
      },
    });
  }

  for (const primaryCat of PRIMARY_CATEGORY_TREE) {
    const parent = await tx.inventoryCategory.upsert({
      where: { slug: primaryCat.slug },
      update: {
        name: primaryCat.name,
        groupKind: primaryCat.groupKind,
        isSystem: true,
        isActive: true,
      },
      create: {
        slug: primaryCat.slug,
        name: primaryCat.name,
        description: primaryCat.description,
        groupKind: primaryCat.groupKind,
        isSystem: true,
        isActive: true,
        displayOrder: primaryCat.displayOrder,
      },
    });

    for (const sub of primaryCat.subcategories) {
      const subRow = await tx.inventoryCategory.upsert({
        where: { slug: sub.slug },
        update: {
          parentId: parent.id,
          groupKind: primaryCat.groupKind,
          isSystem: true,
        },
        create: {
          slug: sub.slug,
          name: sub.name,
          description: sub.description,
          parentId: parent.id,
          groupKind: primaryCat.groupKind,
          isSystem: true,
          isActive: true,
          displayOrder: sub.displayOrder,
        },
      });

      // Ensure products referencing this subcategory as primary category are linked properly under parent
      if (typeof (tx as { inventoryProduct?: { updateMany?: unknown } }).inventoryProduct?.updateMany === 'function') {
        await tx.inventoryProduct.updateMany({
          where: { categoryId: subRow.id },
          data: {
            categoryId: parent.id,
            subcategoryId: subRow.id,
            subcategory: subRow.name,
          },
        });
      }
    }
  }

  // Remap any legacy flat v1 categories (e.g. Desserts & Delights, Dairy & Milk Products) cleanly onto v2 hierarchy
  if (
    typeof (tx as { inventoryProduct?: { updateMany?: unknown } }).inventoryProduct?.updateMany === 'function' &&
    typeof tx.inventoryCategory.findMany === 'function'
  ) {
    const legacySlugToTarget: Record<string, { parentSlug: string; subSlug: string }> = {
      'desserts-delights': { parentSlug: 'food-beverages', subSlug: 'desserts' },
      'coffee-tea-beverages': { parentSlug: 'food-beverages', subSlug: 'beverages' },
      'dairy-milk-products': { parentSlug: 'food-beverages', subSlug: 'dairy' },
      'dairy-perishables': { parentSlug: 'food-beverages', subSlug: 'dairy' },
      'bakery-breads': { parentSlug: 'food-beverages', subSlug: 'bakery' },
      'bakery-pastries': { parentSlug: 'food-beverages', subSlug: 'bakery' },
      'bakery-confectionery': { parentSlug: 'food-beverages', subSlug: 'bakery' },
      'snacks-savories': { parentSlug: 'food-beverages', subSlug: 'snacks' },
      'kitchen-ingredients': { parentSlug: 'food-beverages', subSlug: 'ingredients' },
      'dry-pantry': { parentSlug: 'food-beverages', subSlug: 'ingredients' },
      'raw-materials': { parentSlug: 'food-beverages', subSlug: 'raw-materials' },
      'packaged-food': { parentSlug: 'food-beverages', subSlug: 'packaged-food' },
      'packaged-beverages': { parentSlug: 'food-beverages', subSlug: 'beverages' },
      'beverages': { parentSlug: 'food-beverages', subSlug: 'beverages' },
      'cleaning-supplies': { parentSlug: 'non-food', subSlug: 'cleaning-supplies' },
      'packaging-disposables': { parentSlug: 'non-food', subSlug: 'packaging-disposables' },
    };

    const allCats = (await tx.inventoryCategory.findMany()) ?? [];
    const bySlug = new Map(allCats.map((c) => [c.slug, c]));

    for (const [legacySlug, target] of Object.entries(legacySlugToTarget)) {
      const legacyRow = bySlug.get(legacySlug);
      const parentRow = bySlug.get(target.parentSlug);
      const subRow = bySlug.get(target.subSlug);
      if (legacyRow && parentRow && subRow && legacyRow.id !== subRow.id && legacyRow.id !== parentRow.id) {
        await tx.inventoryProduct.updateMany({
          where: { categoryId: legacyRow.id },
          data: {
            categoryId: parentRow.id,
            subcategoryId: subRow.id,
            subcategory: subRow.name,
          },
        });
        if (typeof tx.inventoryCategory.update === 'function') {
          await tx.inventoryCategory.update({
            where: { id: legacyRow.id },
            data: { isActive: false },
          });
        }
      }
    }
  }

  // Seed the 10 mandatory system stock adjustment reasons cleanly (guarded for partial test mocks)
  const reasonApi = (tx as unknown as { inventoryAdjustmentReason?: typeof tx.inventoryAdjustmentReason })
    .inventoryAdjustmentReason;
  if (reasonApi && typeof reasonApi.upsert === 'function') {
    for (let idx = 0; idx < ADJUSTMENT_REASON_OPTIONS.length; idx++) {
      const opt = ADJUSTMENT_REASON_OPTIONS[idx];
      await reasonApi.upsert({
        where: { code: opt.code },
        update: {
          label: opt.label,
          description: opt.description,
          defaultDirection: opt.defaultDirection,
          requiresExplanation: opt.requiresExplanation,
          isSystem: true,
          isActive: true,
          displayOrder: idx + 1,
        },
        create: {
          code: opt.code,
          label: opt.label,
          description: opt.description,
          defaultDirection: opt.defaultDirection,
          requiresExplanation: opt.requiresExplanation,
          isSystem: true,
          isActive: true,
          displayOrder: idx + 1,
        },
      });
    }
  }

  await tx.inventorySetting.upsert({
    where: { key: 'default' },
    update: {},
    create: {
      key: 'default',
      defaultMinimumStock: 5,
      defaultCriticalStock: 2,
      expiryWarningDays: 14,
      invitationExpiryHours: 48,
      requireReasonForManualAdjust: true,
      allowWaiterViewStockQty: true,
      enableExpiryAlerts: true,
      currencyCode: 'INR',
    },
  });
}

export async function getOwnerBootstrapStatus() {
  const config = getConfig();
  return runWithSystemRls(async (tx) => {
    const activeOwnerCount = await tx.staffMember.count({
      where: {
        status: StaffStatus.ACTIVE,
        role: { isSuperAdmin: true },
      },
    });
    const legacyAdminCount = await tx.user.count({
      where: {
        role: UserRole.ADMIN,
        isActive: true,
        staffProfile: null,
      },
    });

    const needsOwnerSetup = activeOwnerCount + legacyAdminCount === 0;
    return {
      needsOwnerSetup,
      webClaimEnabled: needsOwnerSetup && Boolean(config.ownerBootstrapToken),
    };
  });
}

export async function bootstrapInitialOwner(params: {
  setupToken: string;
  name: string;
  email: string;
  phone?: string;
  password: string;
  ipAddress?: string;
}) {
  const config = getConfig();
  if (!config.ownerBootstrapToken) {
    throw new HttpError(
      503,
      'Web owner bootstrap is disabled until OWNER_BOOTSTRAP_TOKEN is configured on the server.',
      'OWNER_BOOTSTRAP_UNCONFIGURED'
    );
  }

  const suppliedBuf = Buffer.from(params.setupToken.trim(), 'utf8');
  const expectedBuf = Buffer.from(config.ownerBootstrapToken, 'utf8');
  if (suppliedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(suppliedBuf, expectedBuf)) {
    throw new HttpError(403, 'Invalid initial owner setup token.', 'INVALID_BOOTSTRAP_TOKEN');
  }

  return runWithSystemRls(async (tx) => {
    await ensureRbacCatalogSeeded(tx);

    const activeOwnerCount = await tx.staffMember.count({
      where: { status: StaffStatus.ACTIVE, role: { isSuperAdmin: true } },
    });
    const legacyAdminCount = await tx.user.count({
      where: { role: UserRole.ADMIN, isActive: true, staffProfile: null },
    });

    if (activeOwnerCount + legacyAdminCount > 0) {
      throw new HttpError(
        403,
        'An Owner / Super Admin account is already provisioned for Ruchiloka Café.',
        'OWNER_ALREADY_PROVISIONED'
      );
    }

    const ownerRole = await tx.role.findUnique({ where: { slug: 'owner' } });
    if (!ownerRole) {
      throw new HttpError(500, 'Owner role definition missing.', 'MISSING_OWNER_ROLE');
    }

    const existingUser = await tx.user.findUnique({ where: { email: params.email } });
    if (existingUser) {
      throw new HttpError(
        409,
        'An account with this email already exists. Use another email or CLI promotion.',
        'EMAIL_EXISTS'
      );
    }

    const passwordHash = await bcrypt.hash(params.password, 12);
    const createdUser = await tx.user.create({
      data: {
        email: params.email,
        name: params.name,
        phone: params.phone || null,
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
        emailVerified: true,
        lastLoginAt: new Date(),
      },
    });

    await tx.staffMember.create({
      data: {
        userId: createdUser.id,
        roleId: ownerRole.id,
        fullName: params.name,
        email: params.email,
        phone: params.phone || null,
        department: 'Ownership',
        status: StaffStatus.ACTIVE,
        lastLoginAt: new Date(),
      },
    });

    await recordAuditLog({
      actorUserId: createdUser.id,
      actorEmail: createdUser.email,
      action: 'INITIAL_OWNER_PROVISIONED',
      entityType: 'StaffMember',
      entityId: createdUser.id,
      metadata: { via: 'web_bootstrap_claim' },
      ipAddress: params.ipAddress,
    });

    await seedBaselineDatabase(tx, {
      id: createdUser.id,
      email: createdUser.email,
    });

    return createdUser;
  });
}

function mapRoleDto(role: {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isSuperAdmin: boolean;
  createdAt: Date;
  updatedAt: Date;
  permissions: Array<{ permission: { key: string } }>;
  _count?: { staffMembers: number };
}): RoleDto {
  return {
    id: role.id,
    slug: role.slug,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isSuperAdmin: role.isSuperAdmin,
    permissions: role.permissions.map((p) => p.permission.key as PermissionKey),
    staffCount: role._count?.staffMembers ?? 0,
    createdAt: role.createdAt.toISOString(),
    updatedAt: role.updatedAt.toISOString(),
  };
}

export async function listAllRoles(actor: AuthenticatedRequestUser): Promise<RoleDto[]> {
  return runWithRbacContext(actor, async (tx) => {
    const roles = await tx.role.findMany({
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { staffMembers: true } },
      },
      orderBy: [{ isSuperAdmin: 'desc' }, { isSystem: 'desc' }, { name: 'asc' }],
    });
    return roles.map(mapRoleDto);
  });
}

export async function listPermissionsCatalog(actor: AuthenticatedRequestUser) {
  return runWithRbacContext(actor, async (tx) => {
    return tx.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] });
  });
}

function assertNoPrivilegeEscalation(
  actor: AuthenticatedRequestUser,
  requestedPerms: string[]
) {
  if (actor.staff?.isSuperAdmin) return;
  const actorSet = new Set(actor.staff?.permissions ?? []);
  const disallowed = requestedPerms.filter((p) => !actorSet.has(p as PermissionKey));
  if (disallowed.length > 0) {
    throw new HttpError(
      403,
      `Cannot grant permissions you do not possess: ${disallowed.join(', ')}.`,
      'PRIVILEGE_ESCALATION_BLOCKED'
    );
  }
}

export async function createCustomRole(params: {
  actor: AuthenticatedRequestUser;
  input: {
    name: string;
    slug?: string;
    description?: string;
    permissions: PermissionKey[];
  };
  ipAddress?: string;
}): Promise<RoleDto> {
  assertNoPrivilegeEscalation(params.actor, params.input.permissions);

  const slug =
    params.input.slug ||
    params.input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/(^_|_$)/g, '');

  if (!slug || ['owner', 'super_admin'].includes(slug)) {
    throw new HttpError(400, 'Reserved or invalid role slug.', 'INVALID_ROLE_SLUG');
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const duplicate = await tx.role.findUnique({ where: { slug } });
    if (duplicate) {
      throw new HttpError(409, `A role with slug "${slug}" already exists.`, 'ROLE_EXISTS');
    }

    const perms = await tx.permission.findMany({
      where: { key: { in: params.input.permissions } },
    });

    const created = await tx.role.create({
      data: {
        slug,
        name: params.input.name,
        description: params.input.description || null,
        isSystem: false,
        isSuperAdmin: false,
        permissions: {
          create: perms.map((p) => ({ permissionId: p.id })),
        },
      },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { staffMembers: true } },
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'ROLE_CREATED',
      entityType: 'Role',
      entityId: created.id,
      metadata: { slug, permissions: params.input.permissions },
      ipAddress: params.ipAddress,
    });

    return mapRoleDto(created);
  });
}

export async function updateRoleDefinition(params: {
  actor: AuthenticatedRequestUser;
  roleId: string;
  input: {
    name?: string;
    description?: string | null;
    permissions?: PermissionKey[];
  };
  ipAddress?: string;
}): Promise<RoleDto> {
  if (params.input.permissions) {
    assertNoPrivilegeEscalation(params.actor, params.input.permissions);
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.role.findUnique({
      where: { id: params.roleId },
      include: { permissions: { include: { permission: true } } },
    });
    if (!existing) {
      throw new HttpError(404, 'Role not found.', 'ROLE_NOT_FOUND');
    }
    if (existing.isSuperAdmin) {
      throw new HttpError(
        403,
        'The Owner / Super Admin role permissions cannot be restricted or modified.',
        'IMMUTABLE_OWNER_ROLE'
      );
    }

    await tx.role.update({
      where: { id: params.roleId },
      data: {
        ...(params.input.name !== undefined ? { name: params.input.name } : {}),
        ...(params.input.description !== undefined ? { description: params.input.description } : {}),
      },
    });

    if (params.input.permissions) {
      const perms = await tx.permission.findMany({
        where: { key: { in: params.input.permissions } },
      });
      await tx.rolePermission.deleteMany({ where: { roleId: params.roleId } });
      if (perms.length > 0) {
        await tx.rolePermission.createMany({
          data: perms.map((p) => ({ roleId: params.roleId, permissionId: p.id })),
          skipDuplicates: true,
        });
      }
    }

    const updated = await tx.role.findUniqueOrThrow({
      where: { id: params.roleId },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { staffMembers: true } },
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'ROLE_UPDATED',
      entityType: 'Role',
      entityId: updated.id,
      metadata: {
        slug: updated.slug,
        permissionsCount: updated.permissions.length,
      },
      ipAddress: params.ipAddress,
    });

    return mapRoleDto(updated);
  });
}

function mapStaffMemberDto(row: {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  department: string | null;
  notes: string | null;
  status: StaffStatus;
  roleId: string;
  branchId?: string | null;
  branch?: { id: string; slug: string; name: string } | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  role: {
    slug: string;
    name: string;
    isSuperAdmin: boolean;
    permissions: Array<{ permission: { key: string } }>;
  };
  overrides: Array<{ effect: PermissionOverrideEffect; permission: { key: string } }>;
}): StaffMemberDto {
  const rolePermissions = row.role.permissions.map((p) => p.permission.key);
  const overrides: StaffPermissionOverrideDto[] = row.overrides.map((ov) => ({
    permissionKey: ov.permission.key as PermissionKey,
    effect: ov.effect as 'ALLOW' | 'DENY',
  }));
  const effectivePermissions = computeEffectivePermissions({
    isSuperAdmin: row.role.isSuperAdmin,
    rolePermissions,
    overrides,
  });

  return {
    id: row.id,
    userId: row.userId,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    department: row.department,
    notes: row.notes,
    status: row.status,
    roleId: row.roleId,
    roleSlug: row.role.slug,
    roleName: row.role.name,
    isSuperAdmin: row.role.isSuperAdmin,
    branchId: row.branchId ?? null,
    branchSlug: row.branch?.slug ?? null,
    branchName: row.branch?.name ?? null,
    overrides,
    effectivePermissions,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listStaffAndInvitations(
  actor: AuthenticatedRequestUser,
  requestedBranchId?: string
): Promise<{
  staff: StaffMemberDto[];
  invitations: StaffInvitationDto[];
}> {
  const branchScope = resolveAuthorizedBranchScope(actor, requestedBranchId);

  return runWithRbacContext(
    actor,
    async (tx) => {
      const now = new Date();
      // Auto-expire overdue pending invitations
      await tx.staffInvitation.updateMany({
        where: {
          status: InvitationStatus.PENDING,
          expiresAt: { lt: now },
          ...(branchScope.branchId ? { branchId: branchScope.branchId } : {}),
        },
        data: { status: InvitationStatus.EXPIRED },
      });

      const staffWhere: Prisma.StaffMemberWhereInput = {
        ...(branchScope.branchId ? { branchId: branchScope.branchId } : {}),
        ...(!branchScope.isSuperAdmin ? { role: { isSuperAdmin: false } } : {}),
      };
      const inviteWhere: Prisma.StaffInvitationWhereInput = {
        ...(branchScope.branchId ? { branchId: branchScope.branchId } : {}),
        ...(!branchScope.isSuperAdmin ? { role: { isSuperAdmin: false } } : {}),
      };

      const [staffRows, inviteRows] = await Promise.all([
        tx.staffMember.findMany({
          where: staffWhere,
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
            branch: { select: { id: true, slug: true, name: true } },
            overrides: { include: { permission: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
        }),
        tx.staffInvitation.findMany({
          where: inviteWhere,
          include: {
            role: true,
            branch: { select: { id: true, slug: true, name: true } },
            invitedBy: { select: { email: true } },
          },
          orderBy: [{ createdAt: 'desc' }],
          take: 100,
        }),
      ]);

      const invitations: StaffInvitationDto[] = inviteRows.map((inv) => ({
        id: inv.id,
        fullName: inv.fullName,
        email: inv.email,
        phone: inv.phone,
        department: inv.department,
        notes: inv.notes,
        roleId: inv.roleId,
        roleSlug: inv.role.slug,
        roleName: inv.role.name,
        branchId: inv.branchId ?? null,
        branchSlug: inv.branch?.slug ?? null,
        branchName: inv.branch?.name ?? null,
        customOverrides: Array.isArray(inv.customOverridesJson)
          ? (inv.customOverridesJson as unknown as StaffPermissionOverrideDto[])
          : [],
        status: inv.status,
        expiresAt: inv.expiresAt.toISOString(),
        invitedByEmail: inv.invitedBy?.email ?? null,
        acceptedAt: inv.acceptedAt?.toISOString() ?? null,
        createdAt: inv.createdAt.toISOString(),
      }));

      return {
        staff: staffRows.map(mapStaffMemberDto),
        invitations,
      };
    },
    branchScope.branchId
  );
}

export async function inviteStaffMember(params: {
  actor: AuthenticatedRequestUser;
  input: {
    fullName: string;
    email: string;
    roleId: string;
    branchId?: string | null;
    phone?: string;
    department?: string;
    notes?: string;
    expiryHours?: number;
    sendEmail?: boolean;
    customOverrides: StaffPermissionOverrideDto[];
  };
  ipAddress?: string;
}): Promise<{ invitation: StaffInvitationDto; emailSent: boolean; fallbackAcceptUrl?: string }> {
  const allowKeys = params.input.customOverrides
    .filter((o) => o.effect === 'ALLOW')
    .map((o) => o.permissionKey);
  assertNoPrivilegeEscalation(params.actor, allowKeys);

  const config = getConfig();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);

  const { created, invSettings } = await runWithRbacContext(params.actor, async (tx) => {
    const targetRole = await tx.role.findUnique({ where: { id: params.input.roleId } });
    if (!targetRole) {
      throw new HttpError(404, 'Selected role does not exist.', 'ROLE_NOT_FOUND');
    }
    if (targetRole.isSuperAdmin && !params.actor.staff?.isSuperAdmin) {
      throw new HttpError(
        403,
        'Only an active Owner / Super Admin can invite another Super Admin.',
        'OWNER_INVITE_FORBIDDEN'
      );
    }

    let resolvedBranchId: string | null = null;
    if (!targetRole.isSuperAdmin) {
      resolvedBranchId = resolveWriteBranchId(params.actor, params.input.branchId);
      const branchRow = await tx.branch.findUnique({ where: { id: resolvedBranchId } });
      if (!branchRow) {
        throw new HttpError(404, 'Selected café branch does not exist.', 'BRANCH_NOT_FOUND');
      }
    } else if (params.input.branchId) {
      const branchRow = await tx.branch.findUnique({ where: { id: params.input.branchId } });
      if (!branchRow) {
        throw new HttpError(404, 'Selected café branch does not exist.', 'BRANCH_NOT_FOUND');
      }
      resolvedBranchId = branchRow.id;
    }

    const existingStaff = await tx.staffMember.findUnique({
      where: { email: params.input.email },
    });
    if (existingStaff && existingStaff.status === StaffStatus.ACTIVE) {
      throw new HttpError(
        409,
        `${params.input.email} is already an active staff member.`,
        'STAFF_ALREADY_EXISTS'
      );
    }

    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    const expiryHours = params.input.expiryHours ?? settings?.invitationExpiryHours ?? 48;
    const expiresAt = new Date(Date.now() + expiryHours * 3600_000);

    // Cancel superseded pending invitations for this email
    await tx.staffInvitation.updateMany({
      where: { email: params.input.email, status: InvitationStatus.PENDING },
      data: { status: InvitationStatus.CANCELLED },
    });

    const invitation = await tx.staffInvitation.create({
      data: {
        fullName: params.input.fullName,
        email: params.input.email,
        phone: params.input.phone || null,
        department: params.input.department || null,
        notes: params.input.notes || null,
        roleId: targetRole.id,
        branchId: resolvedBranchId,
        customOverridesJson: params.input.customOverrides as unknown as object,
        tokenHash,
        status: InvitationStatus.PENDING,
        expiresAt,
        invitedById: params.actor.id,
      },
      include: {
        role: true,
        branch: { select: { id: true, slug: true, name: true } },
        invitedBy: { select: { email: true } },
      },
    });

    return { created: invitation, invSettings: { expiryHours } };
  });

  const shouldSendEmail = params.input.sendEmail !== false;
  const emailRes = shouldSendEmail
    ? await dispatchStaffInvitationEmail({
        fullName: created.fullName,
        email: created.email,
        roleName: created.role.name,
        department: created.department,
        invitedByName: params.actor.name,
        rawToken,
        expiresInHours: invSettings.expiryHours,
      })
    : { recipient: created.email, status: 'SKIPPED' as const, messageId: null };

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'STAFF_INVITATION_SENT',
    entityType: 'StaffInvitation',
    entityId: created.id,
    metadata: {
      inviteeEmail: created.email,
      roleSlug: created.role.slug,
      emailStatus: emailRes.status,
    },
    ipAddress: params.ipAddress,
  });

  const acceptUrl = `${config.frontendUrl}/admin/accept-invite?token=${encodeURIComponent(rawToken)}`;

  return {
    invitation: {
      id: created.id,
      fullName: created.fullName,
      email: created.email,
      phone: created.phone,
      department: created.department,
      notes: created.notes,
      roleId: created.roleId,
      roleSlug: created.role.slug,
      roleName: created.role.name,
      branchId: created.branchId ?? null,
      branchSlug: created.branch?.slug ?? null,
      branchName: created.branch?.name ?? null,
      customOverrides: params.input.customOverrides,
      status: created.status,
      expiresAt: created.expiresAt.toISOString(),
      invitedByEmail: created.invitedBy?.email ?? null,
      acceptedAt: null,
      createdAt: created.createdAt.toISOString(),
    },
    emailSent: emailRes.status === 'SENT',
    // When transactional email isn't configured in dev/staging, surface one-time URL so onboarding isn't blocked
    fallbackAcceptUrl: emailRes.status === 'SENT' ? undefined : acceptUrl,
  };
}

export async function resendStaffInvitation(params: {
  actor: AuthenticatedRequestUser;
  invitationId: string;
  ipAddress?: string;
}): Promise<{ invitation: StaffInvitationDto; emailSent: boolean; fallbackAcceptUrl?: string }> {
  const config = getConfig();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);

  const { updated, expiryHours } = await runWithRbacContext(params.actor, async (tx) => {
    const existing = await tx.staffInvitation.findUnique({
      where: { id: params.invitationId },
      include: { role: true },
    });
    if (!existing) {
      throw new HttpError(404, 'Invitation not found.', 'INVITATION_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, existing.branchId, 'invitation');
    if (existing.status === InvitationStatus.ACCEPTED) {
      throw new HttpError(400, 'This invitation has already been accepted.', 'ALREADY_ACCEPTED');
    }

    const settings = await tx.inventorySetting.findUnique({ where: { key: 'default' } });
    const hours = settings?.invitationExpiryHours ?? 48;
    const newExpiry = new Date(Date.now() + hours * 3600_000);

    const inv = await tx.staffInvitation.update({
      where: { id: existing.id },
      data: {
        tokenHash,
        status: InvitationStatus.PENDING,
        expiresAt: newExpiry,
      },
      include: {
        role: true,
        branch: { select: { id: true, slug: true, name: true } },
        invitedBy: { select: { email: true } },
      },
    });

    return { updated: inv, expiryHours: hours };
  });

  const emailRes = await dispatchStaffInvitationEmail({
    fullName: updated.fullName,
    email: updated.email,
    roleName: updated.role.name,
    department: updated.department,
    invitedByName: params.actor.name,
    rawToken,
    expiresInHours: expiryHours,
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'STAFF_INVITATION_RESENT',
    entityType: 'StaffInvitation',
    entityId: updated.id,
    metadata: { inviteeEmail: updated.email, emailStatus: emailRes.status },
    ipAddress: params.ipAddress,
  });

  const acceptUrl = `${config.frontendUrl}/admin/accept-invite?token=${encodeURIComponent(rawToken)}`;

  return {
    invitation: {
      id: updated.id,
      fullName: updated.fullName,
      email: updated.email,
      phone: updated.phone,
      department: updated.department,
      notes: updated.notes,
      roleId: updated.roleId,
      roleSlug: updated.role.slug,
      roleName: updated.role.name,
      branchId: updated.branchId ?? null,
      branchSlug: updated.branch?.slug ?? null,
      branchName: updated.branch?.name ?? null,
      customOverrides: Array.isArray(updated.customOverridesJson)
        ? (updated.customOverridesJson as unknown as StaffPermissionOverrideDto[])
        : [],
      status: updated.status,
      expiresAt: updated.expiresAt.toISOString(),
      invitedByEmail: updated.invitedBy?.email ?? null,
      acceptedAt: null,
      createdAt: updated.createdAt.toISOString(),
    },
    emailSent: emailRes.status === 'SENT',
    fallbackAcceptUrl: emailRes.status === 'SENT' ? undefined : acceptUrl,
  };
}

export async function cancelStaffInvitation(params: {
  actor: AuthenticatedRequestUser;
  invitationId: string;
  ipAddress?: string;
}) {
  return runWithRbacContext(params.actor, async (tx) => {
    const inv = await tx.staffInvitation.findUnique({ where: { id: params.invitationId } });
    if (!inv) {
      throw new HttpError(404, 'Invitation not found.', 'INVITATION_NOT_FOUND');
    }
    assertRecordBranchAccess(params.actor, inv.branchId, 'invitation');
    if (inv.status !== InvitationStatus.PENDING) {
      throw new HttpError(400, 'Only pending invitations can be cancelled.', 'INVITATION_NOT_PENDING');
    }

    const cancelled = await tx.staffInvitation.update({
      where: { id: inv.id },
      data: { status: InvitationStatus.CANCELLED },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      action: 'STAFF_INVITATION_CANCELLED',
      entityType: 'StaffInvitation',
      entityId: cancelled.id,
      metadata: { inviteeEmail: cancelled.email },
      ipAddress: params.ipAddress,
    });

    return { cancelled: true, id: cancelled.id };
  });
}

export async function verifyInvitationToken(rawToken: string) {
  if (!rawToken || rawToken.length < 16) {
    throw new HttpError(400, 'Invalid invitation link.', 'INVALID_INVITATION_TOKEN');
  }
  const tokenHash = sha256Hex(rawToken);

  return runWithSystemRls(async (tx) => {
    const inv = await tx.staffInvitation.findUnique({
      where: { tokenHash },
      include: { role: true, branch: { select: { name: true } } },
    });
    if (!inv) {
      throw new HttpError(404, 'Invitation link was not found.', 'INVITATION_NOT_FOUND');
    }
    if (inv.status === InvitationStatus.CANCELLED) {
      throw new HttpError(410, 'This staff invitation was cancelled.', 'INVITATION_CANCELLED');
    }
    if (inv.status === InvitationStatus.ACCEPTED) {
      throw new HttpError(410, 'This staff invitation has already been accepted.', 'INVITATION_ACCEPTED');
    }
    if (inv.status === InvitationStatus.EXPIRED || inv.expiresAt.getTime() <= Date.now()) {
      if (inv.status === InvitationStatus.PENDING) {
        await tx.staffInvitation.update({
          where: { id: inv.id },
          data: { status: InvitationStatus.EXPIRED },
        });
      }
      throw new HttpError(
        410,
        'This staff invitation link has expired. Ask the café owner to resend it.',
        'INVITATION_EXPIRED'
      );
    }

    const existingUser = await tx.user.findUnique({
      where: { email: inv.email },
      select: { id: true, passwordHash: true },
    });

    return {
      email: inv.email,
      fullName: inv.fullName,
      phone: inv.phone,
      department: inv.department,
      roleName: inv.role.name,
      branchName: inv.branch?.name ?? null,
      expiresAt: inv.expiresAt.toISOString(),
      hasExistingAccount: Boolean(existingUser?.passwordHash),
    };
  });
}

export async function acceptStaffInvitation(params: {
  token: string;
  fullName: string;
  phone?: string;
  password?: string;
  ipAddress?: string;
}) {
  const tokenHash = sha256Hex(params.token);

  return runWithSystemRls(async (tx) => {
    const inv = await tx.staffInvitation.findUnique({
      where: { tokenHash },
      include: { role: true, branch: { select: { name: true } } },
    });

    if (!inv) {
      throw new HttpError(404, 'Invalid invitation link.', 'INVITATION_NOT_FOUND');
    }
    if (inv.status === InvitationStatus.CANCELLED) {
      throw new HttpError(410, 'This invitation was cancelled.', 'INVITATION_CANCELLED');
    }
    if (inv.status === InvitationStatus.ACCEPTED) {
      throw new HttpError(410, 'This invitation has already been accepted.', 'INVITATION_ACCEPTED');
    }
    if (inv.status === InvitationStatus.EXPIRED || inv.expiresAt.getTime() <= Date.now()) {
      if (inv.status === InvitationStatus.PENDING) {
        await tx.staffInvitation.update({
          where: { id: inv.id },
          data: { status: InvitationStatus.EXPIRED },
        });
      }
      throw new HttpError(410, 'This invitation has expired.', 'INVITATION_EXPIRED');
    }

    const targetRoleType = inv.role.isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF;
    let user = await tx.user.findUnique({ where: { email: inv.email } });

    if (!user) {
      if (!params.password || params.password.length < 8) {
        throw new HttpError(
          400,
          'Please set a password of at least 8 characters to activate your staff account.',
          'PASSWORD_REQUIRED'
        );
      }
      const passwordHash = await bcrypt.hash(params.password, 12);
      user = await tx.user.create({
        data: {
          email: inv.email,
          name: params.fullName,
          phone: params.phone || inv.phone || null,
          passwordHash,
          role: targetRoleType,
          isActive: true,
          emailVerified: true,
          lastLoginAt: new Date(),
        },
      });
    } else {
      const nextPasswordHash =
        params.password && params.password.length >= 8
          ? await bcrypt.hash(params.password, 12)
          : user.passwordHash;

      user = await tx.user.update({
        where: { id: user.id },
        data: {
          name: params.fullName,
          phone: params.phone || inv.phone || user.phone,
          passwordHash: nextPasswordHash,
          role: user.role === UserRole.ADMIN || inv.role.isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
          isActive: true,
          emailVerified: true,
          lastLoginAt: new Date(),
        },
      });
    }

    const staffMember = await tx.staffMember.upsert({
      where: { userId: user.id },
      update: {
        roleId: inv.roleId,
        branchId: inv.branchId ?? null,
        fullName: params.fullName,
        email: inv.email,
        phone: params.phone || inv.phone || null,
        department: inv.department || null,
        notes: inv.notes || null,
        status: StaffStatus.ACTIVE,
        invitedById: inv.invitedById,
        lastLoginAt: new Date(),
      },
      create: {
        userId: user.id,
        roleId: inv.roleId,
        branchId: inv.branchId ?? null,
        fullName: params.fullName,
        email: inv.email,
        phone: params.phone || inv.phone || null,
        department: inv.department || null,
        notes: inv.notes || null,
        status: StaffStatus.ACTIVE,
        invitedById: inv.invitedById,
        lastLoginAt: new Date(),
      },
    });

    // Apply per-employee permission overrides
    const overridesList = Array.isArray(inv.customOverridesJson)
      ? (inv.customOverridesJson as unknown as StaffPermissionOverrideDto[])
      : [];
    await tx.staffPermissionOverride.deleteMany({
      where: { staffMemberId: staffMember.id },
    });

    if (overridesList.length > 0) {
      const perms = await tx.permission.findMany({
        where: { key: { in: overridesList.map((o) => o.permissionKey) } },
      });
      const idByKey = new Map(perms.map((p) => [p.key, p.id]));
      const rows = overridesList
        .map((o) => {
          const pid = idByKey.get(o.permissionKey);
          return pid
            ? {
                staffMemberId: staffMember.id,
                permissionId: pid,
                effect: o.effect as PermissionOverrideEffect,
              }
            : null;
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (rows.length > 0) {
        await tx.staffPermissionOverride.createMany({ data: rows, skipDuplicates: true });
      }
    }

    await tx.staffInvitation.update({
      where: { id: inv.id },
      data: {
        status: InvitationStatus.ACCEPTED,
        acceptedByUserId: user.id,
        acceptedAt: new Date(),
      },
    });

    await recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'STAFF_INVITATION_ACCEPTED',
      entityType: 'StaffMember',
      entityId: staffMember.id,
      metadata: { roleSlug: inv.role.slug },
      ipAddress: params.ipAddress,
    });

    return user;
  });
}

export async function updateStaffMemberRecord(params: {
  actor: AuthenticatedRequestUser;
  staffId: string;
  input: {
    roleId?: string;
    branchId?: string | null;
    department?: string | null;
    phone?: string | null;
    notes?: string | null;
    status?: StaffStatus;
    customOverrides?: StaffPermissionOverrideDto[];
  };
  ipAddress?: string;
}): Promise<StaffMemberDto> {
  if (params.input.customOverrides) {
    const allowKeys = params.input.customOverrides
      .filter((o) => o.effect === 'ALLOW')
      .map((o) => o.permissionKey);
    assertNoPrivilegeEscalation(params.actor, allowKeys);
  }

  return runWithRbacContext(params.actor, async (tx) => {
    const target = await tx.staffMember.findUnique({
      where: { id: params.staffId },
      include: {
        role: true,
        branch: { select: { id: true, slug: true, name: true } },
        overrides: { include: { permission: true } },
      },
    });
    if (!target) {
      throw new HttpError(404, 'Staff member not found.', 'STAFF_NOT_FOUND');
    }

    // Prevent self role / status / permission modification (no self-elevation)
    if (
      target.userId === params.actor.id &&
      (params.input.roleId !== undefined ||
        params.input.status !== undefined ||
        params.input.customOverrides !== undefined)
    ) {
      throw new HttpError(
        403,
        'You cannot modify your own role, status, or permission overrides.',
        'SELF_MODIFICATION_FORBIDDEN'
      );
    }

    assertRecordBranchAccess(params.actor, target.branchId, 'staff member');

    if (
      !params.actor.staff?.isSuperAdmin &&
      params.input.branchId !== undefined &&
      params.input.branchId !== target.branchId
    ) {
      throw new HttpError(
        403,
        'Only Super Admin can reassign staff across branches.',
        'BRANCH_REASSIGN_FORBIDDEN'
      );
    }

    if (target.role.isSuperAdmin && !params.actor.staff?.isSuperAdmin) {
      throw new HttpError(
        403,
        'Only an active Owner / Super Admin can modify an Owner account.',
        'OWNER_PROTECTED'
      );
    }

    let nextRole = target.role;
    if (params.input.roleId && params.input.roleId !== target.roleId) {
      const candidateRole = await tx.role.findUnique({ where: { id: params.input.roleId } });
      if (!candidateRole) {
        throw new HttpError(404, 'Target role not found.', 'ROLE_NOT_FOUND');
      }
      if (candidateRole.isSuperAdmin && !params.actor.staff?.isSuperAdmin) {
        throw new HttpError(
          403,
          'Only an active Owner / Super Admin can promote an account to Super Admin.',
          'OWNER_PROMOTION_FORBIDDEN'
        );
      }
      nextRole = candidateRole;
    }

    const nextStatus = params.input.status ?? target.status;

    // Protect last active Super Admin owner
    if (target.role.isSuperAdmin && (!nextRole.isSuperAdmin || nextStatus !== StaffStatus.ACTIVE)) {
      const otherOwners = await tx.staffMember.count({
        where: {
          id: { not: target.id },
          status: StaffStatus.ACTIVE,
          role: { isSuperAdmin: true },
        },
      });
      if (otherOwners < 1) {
        throw new HttpError(
          400,
          'Cannot demote, suspend, or revoke the last active Super Admin owner.',
          'LAST_OWNER_PROTECTED'
        );
      }
    }

    let resolvedNextBranchId = target.branchId;
    if (params.actor.staff?.isSuperAdmin && params.input.branchId !== undefined) {
      if (params.input.branchId) {
        const b = await tx.branch.findUnique({ where: { id: params.input.branchId } });
        if (!b) {
          throw new HttpError(404, 'Selected café branch not found.', 'BRANCH_NOT_FOUND');
        }
        resolvedNextBranchId = b.id;
      } else {
        if (!nextRole.isSuperAdmin) {
          throw new HttpError(
            400,
            'Non-super-admin staff members must remain assigned to a branch.',
            'BRANCH_REQUIRED'
          );
        }
        resolvedNextBranchId = null;
      }
    }

    await tx.staffMember.update({
      where: { id: target.id },
      data: {
        roleId: nextRole.id,
        branchId: resolvedNextBranchId,
        status: nextStatus,
        ...(params.input.department !== undefined ? { department: params.input.department } : {}),
        ...(params.input.phone !== undefined ? { phone: params.input.phone || null } : {}),
        ...(params.input.notes !== undefined ? { notes: params.input.notes } : {}),
      },
    });

    // Keep base User.role and active sessions synced cleanly
    await tx.user.update({
      where: { id: target.userId },
      data: {
        role: nextStatus === StaffStatus.REVOKED ? UserRole.CUSTOMER : nextRole.isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
      },
    });

    if (nextStatus === StaffStatus.SUSPENDED || nextStatus === StaffStatus.REVOKED) {
      await tx.session.deleteMany({ where: { userId: target.userId } });
    }

    if (params.input.customOverrides !== undefined) {
      await tx.staffPermissionOverride.deleteMany({ where: { staffMemberId: target.id } });
      if (params.input.customOverrides.length > 0) {
        const perms = await tx.permission.findMany({
          where: { key: { in: params.input.customOverrides.map((o) => o.permissionKey) } },
        });
        const idByKey = new Map(perms.map((p) => [p.key, p.id]));
        const rows = params.input.customOverrides
          .map((o) => {
            const pid = idByKey.get(o.permissionKey);
            return pid
              ? {
                  staffMemberId: target.id,
                  permissionId: pid,
                  effect: o.effect as PermissionOverrideEffect,
                }
              : null;
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        if (rows.length > 0) {
          await tx.staffPermissionOverride.createMany({ data: rows, skipDuplicates: true });
        }
      }
    }

    const updated = await tx.staffMember.findUniqueOrThrow({
      where: { id: target.id },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
        branch: { select: { id: true, slug: true, name: true } },
        overrides: { include: { permission: true } },
      },
    });

    await recordAuditLog({
      actorUserId: params.actor.id,
      actorEmail: params.actor.email,
      branchId: updated.branchId,
      branchName: updated.branch?.name ?? null,
      action:
        nextStatus !== target.status
          ? `STAFF_STATUS_${nextStatus}`
          : 'STAFF_MEMBER_UPDATED',
      entityType: 'StaffMember',
      entityId: updated.id,
      metadata: {
        targetEmail: updated.email,
        roleSlug: updated.role.slug,
        status: updated.status,
        branchId: updated.branchId,
      },
      ipAddress: params.ipAddress,
    });

    return mapStaffMemberDto(updated);
  });
}

let catalogV2Synced = false;
export async function syncCatalogV2IfNeeded() {
  if (catalogV2Synced || getConfig().nodeEnv === 'test') return;
  try {
    await runWithSystemRls(async (tx) => {
      const [foodCat, cleaningCat, adminRole, branchCount] = await Promise.all([
        tx.inventoryCategory.findUnique({ where: { slug: 'food-beverages' } }),
        tx.inventoryCategory.findUnique({ where: { slug: 'non-food' } }),
        tx.role.findUnique({ where: { slug: 'admin' } }),
        tx.branch.count(),
      ]);
      if (
        !foodCat ||
        !cleaningCat ||
        cleaningCat.name !== 'Cleaning & Housekeeping' ||
        !adminRole ||
        branchCount < 2
      ) {
        await ensureRbacCatalogSeeded(tx);
      }
    });
    catalogV2Synced = true;
  } catch {
    // Non-fatal fallback
  }
}
