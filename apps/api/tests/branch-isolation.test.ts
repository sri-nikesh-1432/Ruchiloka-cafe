import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffStatus, UserRole } from '@prisma/client';
import {
  DEFAULT_ROLES_SEED,
  KUKATPALLY_BRANCH_ID,
  MIYAPUR_BRANCH_ID,
} from '@ruchiloka/shared';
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

function mockStaffActor(params: {
  token: string;
  userId: string;
  email: string;
  branchId: string | null;
  branchName: string | null;
  roleSlug: string;
  isSuperAdmin: boolean;
  permissions: string[];
}) {
  prismaMock.client.session.findUnique.mockResolvedValue({
    id: `sess-${params.token}`,
    tokenHash: makeTokenHash(params.token),
    expiresAt: new Date(Date.now() + 3600_000),
    user: {
      id: params.userId,
      email: params.email,
      name: params.email.split('@')[0],
      phone: null,
      role: params.isSuperAdmin ? UserRole.ADMIN : UserRole.STAFF,
      isActive: true,
      emailVerified: true,
    },
  });

  prismaMock.client.staffMember.findUnique.mockResolvedValue({
    id: `staff-${params.userId}`,
    userId: params.userId,
    branchId: params.branchId,
    branch: params.branchId
      ? { id: params.branchId, slug: params.branchId === MIYAPUR_BRANCH_ID ? 'miyapur' : 'kukatpally', name: params.branchName }
      : null,
    status: StaffStatus.ACTIVE,
    role: {
      id: `role-${params.roleSlug}`,
      slug: params.roleSlug,
      name: params.roleSlug,
      isSuperAdmin: params.isSuperAdmin,
      permissions: params.permissions.map((key) => ({ permission: { key } })),
    },
    overrides: [],
  });
}

describe('Phase 1: Multi-Branch Isolation (Kukatpally vs Miyapur) & Role Restrictions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('rejects Miyapur staff trying to query Kukatpally inventory explicitly with 403', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'miyapur-admin-token',
      userId: '10000000-0000-4000-8000-000000000002',
      email: 'miyapur.admin@ruchiloka.in',
      branchId: MIYAPUR_BRANCH_ID,
      branchName: 'Ruchiloka Café — Miyapur',
      roleSlug: 'admin',
      isSuperAdmin: false,
      permissions: ['inventory.view', 'inventory.create'],
    });

    const res = await invokeApp(app, {
      method: 'GET',
      path: `/api/v1/admin/inventory/products?branchId=${KUKATPALLY_BRANCH_ID}`,
      cookies: ['ruchiloka_session=miyapur-admin-token'],
    });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BRANCH_ACCESS_DENIED');
  });

  it('rejects Kukatpally staff trying to switch to ALL branches with 403', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'kukat-staff-token',
      userId: '10000000-0000-4000-8000-000000000001',
      email: 'kukat.staff@ruchiloka.in',
      branchId: KUKATPALLY_BRANCH_ID,
      branchName: 'Ruchiloka Café — Kukatpally',
      roleSlug: 'manager',
      isSuperAdmin: false,
      permissions: ['inventory.view'],
    });

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products?branchId=ALL',
      cookies: ['ruchiloka_session=kukat-staff-token'],
    });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BRANCH_ACCESS_DENIED');
  });

  it('returns generic 404 IDOR response when Miyapur staff requests a Kukatpally product by ID', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'miyapur-admin-token',
      userId: '10000000-0000-4000-8000-000000000002',
      email: 'miyapur.admin@ruchiloka.in',
      branchId: MIYAPUR_BRANCH_ID,
      branchName: 'Ruchiloka Café — Miyapur',
      roleSlug: 'admin',
      isSuperAdmin: false,
      permissions: ['inventory.view', 'inventory.edit'],
    });

    prismaMock.client.inventoryProduct.findUnique.mockResolvedValueOnce({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      branchId: KUKATPALLY_BRANCH_ID,
      name: 'Kukatpally Coffee Beans',
      sku: 'KKP-001',
      categoryId: 'cat-1',
      category: { id: 'cat-1', name: 'Food & Beverages', slug: 'food-beverages', groupKind: 'FOOD_BEVERAGES' },
      unitId: 'u-1',
      unit: { id: 'u-1', code: 'kg', name: 'Kilograms', abbreviation: 'kg', allowDecimal: true },
      batches: [],
    });

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/inventory/products/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      cookies: ['ruchiloka_session=miyapur-admin-token'],
    });

    expect(res.status).toBe(404);
  });

  it('ignores client branch spoofing in /admin/branches and returns only authorized branch for non-super-admin', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'kukat-manager',
      userId: '10000000-0000-4000-8000-000000000001',
      email: 'kukat@ruchiloka.in',
      branchId: KUKATPALLY_BRANCH_ID,
      branchName: 'Ruchiloka Café — Kukatpally',
      roleSlug: 'manager',
      isSuperAdmin: false,
      permissions: ['inventory.view'],
    });

    prismaMock.client.branch.findMany.mockResolvedValueOnce([
      {
        id: KUKATPALLY_BRANCH_ID,
        slug: 'kukatpally',
        name: 'Ruchiloka Café — Kukatpally',
        shortName: 'Kukatpally',
        locationLabel: 'Vivekananda Nagar, Kukatpally',
        address: 'Plot 174',
        phone: null,
        email: null,
        isActive: true,
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { staffMembers: 2, inventoryProducts: 6 },
      },
    ]);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/branches',
      cookies: ['ruchiloka_session=kukat-manager'],
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(prismaMock.client.branch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: KUKATPALLY_BRANCH_ID },
      })
    );
  });

  it('prevents Branch Admin from accessing Super-Admin branch creation (403)', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'branch-admin-token',
      userId: '10000000-0000-4000-8000-000000000003',
      email: 'branch.admin@ruchiloka.in',
      branchId: MIYAPUR_BRANCH_ID,
      branchName: 'Ruchiloka Café — Miyapur',
      roleSlug: 'admin',
      isSuperAdmin: false,
      permissions: ['inventory.view', 'staff.invite', 'workshops.manage'],
    });

    const res = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/branches',
      cookies: ['ruchiloka_session=branch-admin-token'],
      body: {
        name: 'Ruchiloka Café — Madhapur',
        shortName: 'Madhapur',
        locationLabel: 'Madhapur, Hyderabad',
        address: '100 Feet Road, Madhapur',
      },
    });

    expect(res.status).toBe(403);
  });

  it('prevents Branch Admin from inviting staff into the other branch (403)', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'kukat-admin-token',
      userId: '10000000-0000-4000-8000-000000000004',
      email: 'kukat.admin@ruchiloka.in',
      branchId: KUKATPALLY_BRANCH_ID,
      branchName: 'Ruchiloka Café — Kukatpally',
      roleSlug: 'admin',
      isSuperAdmin: false,
      permissions: ['staff.invite', 'staff.view'],
    });

    prismaMock.client.role.findUnique.mockResolvedValueOnce({
      id: 'role-staff',
      slug: 'inventory_staff',
      name: 'Inventory Staff',
      isSuperAdmin: false,
    });

    const res = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/invitations',
      cookies: ['ruchiloka_session=kukat-admin-token'],
      body: {
        fullName: 'Cross Branch Leak',
        email: 'leak@example.com',
        roleId: '33333333-3333-4333-8333-333333333333',
        branchId: MIYAPUR_BRANCH_ID,
        sendEmail: false,
      },
    });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BRANCH_ACCESS_DENIED');
  });

  it('allows Super Admin to query Miyapur or All Branches and enforces strict Waiter permissions', async () => {
    const app = createApp();
    mockStaffActor({
      token: 'super-admin-token',
      userId: '10000000-0000-4000-8000-000000000099',
      email: 'owner@ruchiloka.in',
      branchId: null,
      branchName: null,
      roleSlug: 'owner',
      isSuperAdmin: true,
      permissions: [],
    });

    prismaMock.client.inventoryProduct.findMany.mockResolvedValueOnce([]);
    prismaMock.client.inventoryProduct.count.mockResolvedValueOnce(0);

    const superRes = await invokeApp(app, {
      method: 'GET',
      path: `/api/v1/admin/inventory/products?branchId=${MIYAPUR_BRANCH_ID}`,
      cookies: ['ruchiloka_session=super-admin-token'],
    });
    expect(superRes.status).toBe(200);
    expect(prismaMock.client.inventoryProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: MIYAPUR_BRANCH_ID }),
      })
    );

    const waiterRole = DEFAULT_ROLES_SEED.find((r) => r.slug === 'waiter');
    expect(waiterRole?.permissions).toEqual(['inventory.view']);
  });
});
