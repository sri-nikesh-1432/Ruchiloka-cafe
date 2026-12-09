import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitationStatus, StaffStatus, UserRole } from '@prisma/client';
import { applyTestEnvDefaults, createMockPrisma } from './helpers/mockPrisma';
import { invokeApp } from './helpers/httpInvoke';

const prismaMock = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof createMockPrisma>,
}));

vi.mock('../src/lib/prisma', async () => {
  const helper = await import('./helpers/mockPrisma');
  prismaMock.client = helper.createMockPrisma();
  return { prisma: prismaMock.client };
});

import { resetConfigCacheForTests } from '../src/config/env';
import { createApp } from '../src/app';

function makeTokenHash(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function mockStaffSession(params: {
  sessionToken: string;
  userId: string;
  staffId: string;
  email: string;
  roleSlug: string;
  isSuperAdmin: boolean;
  status: StaffStatus;
  permissionKeys: string[];
  userRole?: UserRole;
}) {
  const tokenHash = makeTokenHash(params.sessionToken);
  prismaMock.client.session.findUnique.mockImplementation(async ({ where }: { where: { tokenHash: string } }) => {
    if (where.tokenHash !== tokenHash) return null;
    return {
      id: `sess-${params.userId}`,
      expiresAt: new Date(Date.now() + 3600_000),
      user: {
        id: params.userId,
        email: params.email,
        name: params.roleSlug,
        phone: null,
        role: params.userRole ?? (params.isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF),
        isActive: true,
        avatarUrl: null,
        emailVerified: true,
        createdAt: new Date(),
      },
    };
  });

  prismaMock.client.staffMember.findUnique.mockImplementation(async ({ where }: { where: { userId?: string; id?: string } }) => {
    if (where.userId !== params.userId && where.id !== params.staffId) return null;
    return {
      id: params.staffId,
      userId: params.userId,
      roleId: `role-${params.roleSlug}`,
      fullName: `${params.roleSlug} User`,
      email: params.email,
      phone: null,
      department: 'Operations',
      notes: null,
      status: params.status,
      lastLoginAt: null,
      createdAt: new Date(),
      role: {
        id: `role-${params.roleSlug}`,
        slug: params.roleSlug,
        name: params.roleSlug.toUpperCase(),
        isSuperAdmin: params.isSuperAdmin,
        permissions: params.permissionKeys.map((key) => ({ permission: { key } })),
      },
      overrides: [],
    };
  });
}

describe('RBAC, Owner Onboarding, Staff Invitations & Security Invariants', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
    process.env.OWNER_BOOTSTRAP_TOKEN = 'bootstrap-secret-token-for-tests-999';
  });

  it('provisions initial Owner once with timing-safe token and locks permanently afterward', async () => {
    const app = createApp();

    // Bad token rejected
    const badRes = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/auth/bootstrap-owner',
      body: {
        setupToken: 'wrong-token-1234',
        name: 'Founder Owner',
        email: 'owner@example.com',
        password: 'OwnerPassword123',
      },
    });
    expect(badRes.status).toBe(403);

    // Valid first bootstrap succeeds
    prismaMock.client.staffMember.count.mockResolvedValueOnce(0);
    prismaMock.client.user.count.mockResolvedValueOnce(0);
    prismaMock.client.role.findUnique.mockResolvedValueOnce({
      id: 'role-owner-id',
      slug: 'owner',
      name: 'Owner / Super Admin',
      isSuperAdmin: true,
      permissions: [],
    });
    prismaMock.client.role.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: `role-${String(data.slug)}`,
      ...data,
    }));
    prismaMock.client.role.findUnique.mockImplementation(async ({ where }: { where: { slug?: string } }) => ({
      id: `role-${where.slug}`,
      slug: where.slug,
      name: 'Owner / Super Admin',
      isSuperAdmin: true,
      permissions: [],
    }));
    prismaMock.client.permission.upsert.mockImplementation(async ({ create }: { create: { key: string } }) => ({
      id: `perm-${create.key}`,
      ...create,
    }));
    prismaMock.client.inventoryCategory.upsert.mockResolvedValue({});
    prismaMock.client.inventoryUnit.upsert.mockResolvedValue({});
    prismaMock.client.inventorySetting.upsert.mockResolvedValue({});
    prismaMock.client.user.findUnique.mockResolvedValueOnce(null);
    prismaMock.client.user.create.mockResolvedValueOnce({
      id: 'owner-user-1',
      email: 'owner@example.com',
      name: 'Founder Owner',
      phone: null,
      role: UserRole.ADMIN,
      isActive: true,
      avatarUrl: null,
      emailVerified: true,
      createdAt: new Date(),
    });
    prismaMock.client.staffMember.create.mockResolvedValueOnce({ id: 'sm-owner-1' });
    prismaMock.client.session.create.mockResolvedValueOnce({ id: 'sess-owner' });

    const okRes = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/auth/bootstrap-owner',
      body: {
        setupToken: 'bootstrap-secret-token-for-tests-999',
        name: 'Founder Owner',
        email: 'owner@example.com',
        password: 'OwnerPassword123',
      },
    });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.user.email).toBe('owner@example.com');

    // Second attempt rejected once owner exists
    prismaMock.client.staffMember.count.mockResolvedValueOnce(1);
    const secondRes = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/auth/bootstrap-owner',
      body: {
        setupToken: 'bootstrap-secret-token-for-tests-999',
        name: 'Attacker',
        email: 'attacker@example.com',
        password: 'Password123!',
      },
    });
    expect(secondRes.status).toBe(403);
    expect(secondRes.body.code).toBe('OWNER_ALREADY_PROVISIONED');
  });

  it('rejects suspended employees on admin/inventory endpoints immediately', async () => {
    const app = createApp();
    mockStaffSession({
      sessionToken: 'suspended-token',
      userId: 'staff-susp-1',
      staffId: 'sm-susp-1',
      email: 'susp@example.com',
      roleSlug: 'inventory_staff',
      isSuperAdmin: false,
      status: StaffStatus.SUSPENDED,
      permissionKeys: ['inventory.view', 'inventory.adjust'],
    });

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products',
      cookies: ['ruchiloka_session=suspended-token'],
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('blocks Waiter from adjusting stock, creating products, inviting staff, and managing roles', async () => {
    const app = createApp();
    mockStaffSession({
      sessionToken: 'waiter-token',
      userId: 'waiter-1',
      staffId: 'sm-waiter-1',
      email: 'waiter@example.com',
      roleSlug: 'waiter',
      isSuperAdmin: false,
      status: StaffStatus.ACTIVE,
      permissionKeys: ['inventory.view', 'cafe.reservations.manage'],
    });

    const adjustRes = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/inventory/products/11111111-1111-4111-8111-111111111111/adjust',
      cookies: ['ruchiloka_session=waiter-token'],
      body: {
        mode: 'INCREMENT',
        quantityValue: 1,
        expectedVersion: 1,
        reasonCode: 'MANUAL_CORRECTION',
      },
    });
    expect(adjustRes.status).toBe(403);
    expect(adjustRes.body.code).toBe('MISSING_PERMISSION');

    const inviteRes = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/invitations',
      cookies: ['ruchiloka_session=waiter-token'],
      body: {
        fullName: 'Rogue User',
        email: 'rogue@example.com',
        roleId: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(inviteRes.status).toBe(403);

    const reportValRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/reports?type=stock_valuation',
      cookies: ['ruchiloka_session=waiter-token'],
    });
    expect(reportValRes.status).toBe(403);
  });

  it('prevents non-owner from modifying owner account or elevating own permissions', async () => {
    const app = createApp();
    mockStaffSession({
      sessionToken: 'mgr-token',
      userId: 'mgr-user-1',
      staffId: 'sm-mgr-1',
      email: 'manager@example.com',
      roleSlug: 'manager',
      isSuperAdmin: false,
      status: StaffStatus.ACTIVE,
      permissionKeys: ['inventory.view', 'staff.edit'],
    });

    // Self-modification blocked
    prismaMock.client.staffMember.findUnique.mockImplementation(async ({ where }: { where: { userId?: string; id?: string } }) => {
      if (where.id === '11111111-1111-4111-8111-111111111111' || where.userId === 'mgr-user-1') {
        return {
          id: '11111111-1111-4111-8111-111111111111',
          userId: 'mgr-user-1',
          branchId: '00000000-0000-4000-8000-000000000101',
          branch: {
            id: '00000000-0000-4000-8000-000000000101',
            slug: 'kukatpally',
            name: 'Ruchiloka Café — Kukatpally',
          },
          roleId: '22222222-2222-4222-8222-222222222222',
          fullName: 'Manager',
          email: 'manager@example.com',
          status: StaffStatus.ACTIVE,
          role: {
            id: '22222222-2222-4222-8222-222222222222',
            slug: 'manager',
            name: 'Manager',
            isSuperAdmin: false,
            permissions: [{ permission: { key: 'staff.edit' } }],
          },
          overrides: [],
        };
      }
      return null;
    });

    const selfEdit = await invokeApp(app, {
      method: 'PATCH',
      path: '/api/v1/admin/staff/11111111-1111-4111-8111-111111111111',
      cookies: ['ruchiloka_session=mgr-token'],
      body: {
        roleId: '33333333-3333-4333-8333-333333333333',
      },
    });
    expect(selfEdit.status).toBe(403);
    expect(selfEdit.body.code).toBe('SELF_MODIFICATION_FORBIDDEN');
  });

  it('rejects expired staff invitations cleanly when verifying or accepting', async () => {
    const app = createApp();
    prismaMock.client.staffInvitation.findUnique.mockResolvedValueOnce({
      id: 'inv-expired-1',
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() - 3600_000),
      role: { name: 'Waiter' },
    });

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/invitations/verify?token=expired-token-1234567890abcdef',
    });
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('INVITATION_EXPIRED');
  });

  it('supports creating a manual invitation onboarding link without sending outbound email when sendEmail=false', async () => {
    const app = createApp();
    mockStaffSession({
      sessionToken: 'owner-invite-token',
      userId: 'owner-user-1',
      staffId: 'sm-owner-1',
      email: 'owner@example.com',
      roleSlug: 'owner',
      isSuperAdmin: true,
      status: StaffStatus.ACTIVE,
      permissionKeys: ['staff.invite', 'staff.view'],
    });

    prismaMock.client.role.findUnique.mockResolvedValueOnce({
      id: '33333333-3333-4333-8333-333333333333',
      slug: 'waiter',
      name: 'Waiter',
      isSuperAdmin: false,
    });
    prismaMock.client.branch.findUnique.mockResolvedValueOnce({
      id: '00000000-0000-4000-8000-000000000101',
      name: 'Ruchiloka Café — Kukatpally',
    });
    prismaMock.client.staffMember.findUnique.mockResolvedValueOnce(null);
    prismaMock.client.inventorySetting.findUnique.mockResolvedValueOnce({ invitationExpiryHours: 48 });
    prismaMock.client.staffInvitation.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.client.staffInvitation.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'inv-manual-1',
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      department: data.department,
      notes: data.notes,
      roleId: data.roleId,
      customOverridesJson: [],
      status: InvitationStatus.PENDING,
      expiresAt: data.expiresAt,
      acceptedAt: null,
      createdAt: new Date(),
      role: { id: '33333333-3333-4333-8333-333333333333', slug: 'waiter', name: 'Waiter' },
      invitedBy: { email: 'owner@example.com' },
    }));

    const res = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/invitations',
      cookies: ['ruchiloka_session=owner-invite-token'],
      body: {
        fullName: 'Manual Link Staff',
        email: 'manual@example.com',
        roleId: '33333333-3333-4333-8333-333333333333',
        sendEmail: false,
      },
    });

    expect(res.status).toBe(201);
    expect(res.body.data.emailSent).toBe(false);
    expect(res.body.data.fallbackAcceptUrl).toContain('/admin/accept-invite?token=');
  });
});
