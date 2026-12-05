import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@prisma/client';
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

describe('Authentication surface and Role-Based Access Control', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('no longer exposes public customer registration, login or Google OAuth', async () => {
    const app = createApp();

    const register = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/auth/register',
      body: {
        name: 'Karthik Sharma',
        email: 'karthik@example.com',
        password: 'StrongPassword123',
      },
    });
    expect(register.status).toBe(404);

    const login = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { email: 'karthik@example.com', password: 'StrongPassword123' },
    });
    expect(login.status).toBe(404);

    const google = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/auth/google',
    });
    expect(google.status).toBe(404);

    const callback = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/auth/google/callback?code=auth-code&state=state',
    });
    expect(callback.status).toBe(404);
  });

  it('enforces RBAC: blocks unauthenticated (401) and CUSTOMER (403), allows ADMIN (200) on /admin routes', async () => {
    const app = createApp();

    const unauthRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/dashboard',
    });
    expect(unauthRes.status).toBe(401);

    const customerToken = 'cust-raw-token';
    prismaMock.client.session.findUnique.mockImplementation(
      async ({ where }: { where: { tokenHash: string } }) => {
        if (where.tokenHash === makeTokenHash(customerToken)) {
          return {
            id: 'sess-cust',
            expiresAt: new Date(Date.now() + 3600_000),
            user: {
              id: 'cust-1',
              email: 'customer@example.com',
              name: 'Customer User',
              phone: null,
              role: UserRole.CUSTOMER,
              avatarUrl: null,
              emailVerified: true,
              createdAt: new Date(),
            },
          };
        }
        if (where.tokenHash === makeTokenHash('admin-raw-token')) {
          return {
            id: 'sess-admin',
            expiresAt: new Date(Date.now() + 3600_000),
            user: {
              id: 'admin-1',
              email: 'owner@ruchilokacafe.com',
              name: 'Owner',
              phone: null,
              role: UserRole.ADMIN,
              avatarUrl: null,
              emailVerified: true,
              createdAt: new Date(),
            },
          };
        }
        return null;
      }
    );

    const forbiddenDash = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/dashboard',
      cookies: [`ruchiloka_session=${customerToken}`],
    });
    expect(forbiddenDash.status).toBe(403);

    const forbiddenMenu = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/admin/menu',
      cookies: [`ruchiloka_session=${customerToken}`],
      body: { name: 'Injected Dish' },
    });
    expect(forbiddenMenu.status).toBe(403);

    const adminRes = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/admin/dashboard',
      cookies: ['ruchiloka_session=admin-raw-token'],
    });
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.data.metrics).toBeDefined();
  });
});
