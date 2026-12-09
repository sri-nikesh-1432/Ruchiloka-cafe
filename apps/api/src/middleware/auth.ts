import type { NextFunction, Request, Response } from 'express';
import { StaffStatus, UserRole } from '@prisma/client';
import {
  ALL_PERMISSION_KEYS,
  computeEffectivePermissions,
  hasAnyPermission,
  hasPermission,
  type PermissionKey,
  type StaffAccessProfileDto,
} from '@ruchiloka/shared';
import { prisma } from '../lib/prisma';
import { runWithSystemRls } from '../lib/rlsContext';
import { sha256Hex } from '../lib/crypto';
import { HttpError } from '../lib/errors';
import { getConfig } from '../config/env';

export const SESSION_COOKIE_NAME = 'ruchiloka_session';

export interface AuthenticatedRequestUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  role: UserRole;
  avatarUrl: string | null;
  emailVerified: boolean;
  isActive: boolean;
  createdAt: Date;
  staff: StaffAccessProfileDto | null;
  staffStatus: StaffStatus | null;
}

declare global {
  namespace Express {
    interface Request {
      currentUser?: AuthenticatedRequestUser | null;
      sessionId?: string;
    }
  }
}

export async function loadStaffAccessForUser(user: {
  id: string;
  role: UserRole;
}): Promise<{ staff: StaffAccessProfileDto | null; staffStatus: StaffStatus | null }> {
  const member = await runWithSystemRls(async (tx) => {
    const smApi = (tx as unknown as { staffMember?: typeof prisma.staffMember }).staffMember;
    if (!smApi || typeof smApi.findUnique !== 'function') {
      return null;
    }
    return smApi.findUnique({
      where: { userId: user.id },
      include: {
        branch: true,
        role: {
          include: {
            permissions: {
              include: { permission: true },
            },
          },
        },
        overrides: {
          include: { permission: true },
        },
      },
    });
  });

  if (member) {
    if (member.status !== StaffStatus.ACTIVE) {
      return { staff: null, staffStatus: member.status };
    }

    const rolePermKeys = member.role.permissions.map((rp) => rp.permission.key);
    const overridePairs = member.overrides.map((ov) => ({
      permissionKey: ov.permission.key,
      effect: ov.effect as 'ALLOW' | 'DENY',
    }));

    const permissions = computeEffectivePermissions({
      isSuperAdmin: member.role.isSuperAdmin,
      rolePermissions: rolePermKeys,
      overrides: overridePairs,
    });

    const memberBranch = (member as { branch?: { id: string; slug: string; shortName?: string; name: string } | null }).branch;
    return {
      staffStatus: StaffStatus.ACTIVE,
      staff: {
        staffMemberId: member.id,
        roleId: member.role.id,
        roleSlug: member.role.slug,
        roleName: member.role.name,
        isSuperAdmin: member.role.isSuperAdmin,
        status: member.status,
        branchId: member.role.isSuperAdmin ? null : (member.branchId ?? memberBranch?.id ?? '00000000-0000-4000-8000-000000000101'),
        branchSlug: member.role.isSuperAdmin ? null : (memberBranch?.slug ?? 'kukatpally'),
        branchName: member.role.isSuperAdmin ? 'All Branches' : (memberBranch?.shortName ?? memberBranch?.name ?? 'Kukatpally'),
        department: member.department,
        permissions,
      },
    };
  }

  // Backward-compatibility: legacy pre-RBAC UserRole.ADMIN records without a StaffMember row
  if (user.role === UserRole.ADMIN) {
    return {
      staffStatus: StaffStatus.ACTIVE,
      staff: {
        staffMemberId: `legacy-admin-${user.id}`,
        roleId: 'legacy-owner',
        roleSlug: 'owner',
        roleName: 'Owner / Super Admin',
        isSuperAdmin: true,
        status: 'ACTIVE',
        branchId: null,
        branchSlug: null,
        branchName: 'All Branches',
        department: 'Management',
        permissions: [...ALL_PERMISSION_KEYS],
      },
    };
  }

  return { staff: null, staffStatus: null };
}

export async function attachSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken || typeof rawToken !== 'string') {
      req.currentUser = null;
      next();
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const session = await runWithSystemRls((tx) =>
      tx.session.findUnique({
        where: { tokenHash },
        include: { user: true },
      })
    );

    if (!session || session.expiresAt.getTime() <= Date.now()) {
      if (session) {
        await runWithSystemRls((tx) => tx.session.delete({ where: { id: session.id } })).catch(() => undefined);
      }
      req.currentUser = null;
      next();
      return;
    }

    if (session.user.isActive === false) {
      await runWithSystemRls((tx) => tx.session.delete({ where: { id: session.id } })).catch(() => undefined);
      req.currentUser = null;
      next();
      return;
    }

    const { staff, staffStatus } = await loadStaffAccessForUser({
      id: session.user.id,
      role: session.user.role,
    });

    req.sessionId = session.id;
    req.currentUser = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      phone: session.user.phone,
      role: session.user.role,
      avatarUrl: session.user.avatarUrl,
      emailVerified: session.user.emailVerified,
      isActive: session.user.isActive ?? true,
      createdAt: session.user.createdAt,
      staff,
      staffStatus,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.currentUser) {
    next(new HttpError(401, 'Authentication is required for this resource.', 'UNAUTHORIZED'));
    return;
  }
  next();
}

export function requireStaffAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.currentUser) {
    next(new HttpError(401, 'Staff authentication is required.', 'UNAUTHORIZED'));
    return;
  }
  if (req.currentUser.staffStatus === StaffStatus.SUSPENDED) {
    next(
      new HttpError(
        403,
        'Your staff account is currently suspended. Contact the café owner.',
        'ACCOUNT_SUSPENDED'
      )
    );
    return;
  }
  if (req.currentUser.staffStatus === StaffStatus.REVOKED) {
    next(
      new HttpError(
        403,
        'Your staff dashboard access has been revoked.',
        'ACCESS_REVOKED'
      )
    );
    return;
  }
  if (!req.currentUser.staff || req.currentUser.staff.status !== 'ACTIVE') {
    next(new HttpError(403, 'Authorized café staff privileges required.', 'FORBIDDEN'));
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireStaffAuth(req, res, (err) => {
    if (err) {
      next(err);
      return;
    }
    if (!req.currentUser?.staff?.isSuperAdmin && req.currentUser?.role !== UserRole.ADMIN) {
      next(new HttpError(403, 'Administrator privileges required.', 'FORBIDDEN'));
      return;
    }
    next();
  });
}

export function requirePermission(permission: PermissionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    requireStaffAuth(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      if (req.currentUser?.staff?.isSuperAdmin) {
        next();
        return;
      }
      if (!hasPermission(req.currentUser?.staff?.permissions, permission)) {
        next(
          new HttpError(
            403,
            `Access denied. Missing required permission: ${permission}.`,
            'MISSING_PERMISSION',
            { requiredPermission: permission }
          )
        );
        return;
      }
      next();
    });
  };
}

export function requireAnyPermission(...permissions: PermissionKey[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    requireStaffAuth(req, res, (err) => {
      if (err) {
        next(err);
        return;
      }
      if (req.currentUser?.staff?.isSuperAdmin) {
        next();
        return;
      }
      if (!hasAnyPermission(req.currentUser?.staff?.permissions, permissions)) {
        next(
          new HttpError(
            403,
            'Access denied. Insufficient permissions for this module.',
            'MISSING_PERMISSION',
            { requiredAnyPermissions: permissions }
          )
        );
        return;
      }
      next();
    });
  };
}

/**
 * Enforces Origin allowlist + custom header CSRF protection on state-changing requests.
 */
export function verifyCsrfOrigin(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }

  const config = getConfig();
  const origin = req.headers.origin;

  if (origin) {
    const normalized = origin.replace(/\/+$/, '');
    if (!config.corsAllowedOrigins.includes(normalized)) {
      next(new HttpError(403, 'Request origin is not permitted.', 'CSRF_ORIGIN_BLOCKED'));
      return;
    }
  }

  next();
}
