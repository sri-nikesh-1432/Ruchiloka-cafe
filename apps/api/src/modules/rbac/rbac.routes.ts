import { Router } from 'express';
import { z } from 'zod';
import {
  AcceptStaffInviteSchema,
  AdminForgotPasswordSchema,
  AdminResetPasswordSchema,
  CreateRoleSchema,
  InviteStaffSchema,
  LoginSchema,
  OwnerBootstrapSchema,
  UpdateRoleSchema,
  UpdateStaffMemberSchema,
} from '@ruchiloka/shared';
import { asyncHandler, HttpError } from '../../lib/errors';
import { validateBody } from '../../middleware/validate';
import {
  loadStaffAccessForUser,
  requireAnyPermission,
  requirePermission,
  SESSION_COOKIE_NAME,
} from '../../middleware/auth';
import {
  completeStaffPasswordReset,
  createUserSession,
  getSessionCookieOptions,
  loginWithEmail,
  requestStaffPasswordReset,
  toAuthUserDto,
} from '../auth/auth.service';
import {
  acceptStaffInvitation,
  bootstrapInitialOwner,
  cancelStaffInvitation,
  createCustomRole,
  getOwnerBootstrapStatus,
  inviteStaffMember,
  listAllRoles,
  listPermissionsCatalog,
  listStaffAndInvitations,
  resendStaffInvitation,
  syncCatalogV2IfNeeded,
  updateRoleDefinition,
  updateStaffMemberRecord,
  verifyInvitationToken,
} from './rbac.service';

export const adminAuthRouter = Router();
export const rbacRouter = Router();

// ---------------------------------------------------------------------------
// Admin Authentication & First-Owner Onboarding (/api/v1/admin/auth/*)
// ---------------------------------------------------------------------------
adminAuthRouter.get(
  '/bootstrap-status',
  asyncHandler(async (_req, res) => {
    const status = await getOwnerBootstrapStatus();
    res.json({ success: true, data: status });
  })
);

adminAuthRouter.post(
  '/bootstrap-owner',
  validateBody(OwnerBootstrapSchema),
  asyncHandler(async (req, res) => {
    const owner = await bootstrapInitialOwner({
      setupToken: req.body.setupToken,
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      password: req.body.password,
      ipAddress: req.ip,
    });

    const { staff } = await loadStaffAccessForUser({ id: owner.id, role: owner.role });
    const { rawToken } = await createUserSession({
      userId: owner.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());
    res.status(201).json({
      success: true,
      data: { user: toAuthUserDto({ ...owner, staff }) },
    });
  })
);

adminAuthRouter.post(
  '/login',
  validateBody(LoginSchema),
  asyncHandler(async (req, res) => {
    await syncCatalogV2IfNeeded();
    const user = await loginWithEmail({
      email: req.body.email,
      password: req.body.password,
      requireStaffAccess: true,
    });

    const { rawToken } = await createUserSession({
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());
    res.json({ success: true, data: { user } });
  })
);

adminAuthRouter.post(
  '/forgot-password',
  validateBody(AdminForgotPasswordSchema),
  asyncHandler(async (req, res) => {
    await requestStaffPasswordReset({
      email: req.body.email,
      ipAddress: req.ip,
    });
    res.json({
      success: true,
      data: {
        message:
          'If an active staff account matches this email, password reset instructions have been sent.',
      },
    });
  })
);

adminAuthRouter.post(
  '/reset-password',
  validateBody(AdminResetPasswordSchema),
  asyncHandler(async (req, res) => {
    await completeStaffPasswordReset({
      token: req.body.token,
      password: req.body.password,
      ipAddress: req.ip,
    });
    res.json({
      success: true,
      data: {
        message: 'Your password has been updated cleanly. Please sign in with your new credentials.',
      },
    });
  })
);

// ---------------------------------------------------------------------------
// Staff Invitations (/api/v1/admin/invitations/*)
// ---------------------------------------------------------------------------
rbacRouter.get(
  '/invitations/verify',
  asyncHandler(async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const info = await verifyInvitationToken(token);
    res.json({ success: true, data: info });
  })
);

rbacRouter.post(
  '/invitations/accept',
  validateBody(AcceptStaffInviteSchema),
  asyncHandler(async (req, res) => {
    const user = await acceptStaffInvitation({
      token: req.body.token,
      fullName: req.body.fullName,
      phone: req.body.phone,
      password: req.body.password,
      ipAddress: req.ip,
    });

    const { staff } = await loadStaffAccessForUser({ id: user.id, role: user.role });
    const { rawToken } = await createUserSession({
      userId: user.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions());
    res.json({
      success: true,
      data: { user: toAuthUserDto({ ...user, staff }) },
    });
  })
);

rbacRouter.post(
  '/invitations',
  requirePermission('staff.invite'),
  validateBody(InviteStaffSchema),
  asyncHandler(async (req, res) => {
    const result = await inviteStaffMember({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: result });
  })
);

rbacRouter.post(
  '/invitations/:id/resend',
  requirePermission('staff.invite'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid invitation ID.', 'INVALID_ID');
    }
    const result = await resendStaffInvitation({
      actor: req.currentUser!,
      invitationId: id,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  })
);

rbacRouter.post(
  '/invitations/:id/cancel',
  requirePermission('staff.invite'),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid invitation ID.', 'INVALID_ID');
    }
    const result = await cancelStaffInvitation({
      actor: req.currentUser!,
      invitationId: id,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  })
);

// ---------------------------------------------------------------------------
// Staff Directory & Status Control (/api/v1/admin/staff/*)
// ---------------------------------------------------------------------------
rbacRouter.get(
  '/staff',
  requirePermission('staff.view'),
  asyncHandler(async (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const data = await listStaffAndInvitations(req.currentUser!, branchId);
    res.json({ success: true, data });
  })
);

rbacRouter.patch(
  '/staff/:id',
  requireAnyPermission('staff.edit', 'staff.suspend'),
  validateBody(UpdateStaffMemberSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid staff ID.', 'INVALID_ID');
    }

    const perms = req.currentUser!.staff?.permissions ?? [];
    const isSuper = Boolean(req.currentUser!.staff?.isSuperAdmin);

    const wantsEdit =
      req.body.roleId !== undefined ||
      req.body.customOverrides !== undefined ||
      req.body.department !== undefined ||
      req.body.phone !== undefined ||
      req.body.notes !== undefined;
    const wantsSuspend = req.body.status !== undefined;

    if (!isSuper && wantsEdit && !perms.includes('staff.edit')) {
      throw new HttpError(403, 'Missing staff.edit permission.', 'MISSING_PERMISSION');
    }
    if (!isSuper && wantsSuspend && !perms.includes('staff.suspend')) {
      throw new HttpError(403, 'Missing staff.suspend permission.', 'MISSING_PERMISSION');
    }

    const updated = await updateStaffMemberRecord({
      actor: req.currentUser!,
      staffId: id,
      input: req.body,
      ipAddress: req.ip,
    });

    res.json({ success: true, data: updated });
  })
);

// ---------------------------------------------------------------------------
// Roles & Permission Matrix (/api/v1/admin/roles/*)
// ---------------------------------------------------------------------------
rbacRouter.get(
  '/roles/permissions',
  requireAnyPermission('roles.view', 'roles.manage', 'staff.view', 'staff.invite', 'staff.edit'),
  asyncHandler(async (req, res) => {
    const perms = await listPermissionsCatalog(req.currentUser!);
    res.json({ success: true, data: perms });
  })
);

rbacRouter.get(
  '/roles',
  requireAnyPermission('roles.view', 'roles.manage', 'staff.view', 'staff.invite', 'staff.edit'),
  asyncHandler(async (req, res) => {
    const roles = await listAllRoles(req.currentUser!);
    res.json({ success: true, data: roles });
  })
);

rbacRouter.post(
  '/roles',
  requirePermission('roles.manage'),
  validateBody(CreateRoleSchema),
  asyncHandler(async (req, res) => {
    const created = await createCustomRole({
      actor: req.currentUser!,
      input: req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: created });
  })
);

rbacRouter.patch(
  '/roles/:id',
  requirePermission('roles.manage'),
  validateBody(UpdateRoleSchema),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!z.string().uuid().safeParse(id).success) {
      throw new HttpError(400, 'Invalid role ID.', 'INVALID_ID');
    }
    const updated = await updateRoleDefinition({
      actor: req.currentUser!,
      roleId: id,
      input: req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  })
);
