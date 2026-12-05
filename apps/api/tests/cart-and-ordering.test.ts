import { beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('Removed customer ordering, cart and reservation surface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('does not expose cart or ordering endpoints', async () => {
    const app = createApp();

    const cart = await invokeApp(app, { method: 'GET', path: '/api/v1/cart' });
    expect(cart.status).toBe(404);

    const addItem = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/cart/items',
      body: {},
    });
    expect(addItem.status).toBe(404);

    const providers = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/ordering/providers',
    });
    expect(providers.status).toBe(404);

    const prepare = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/ordering/prepare',
      body: {},
    });
    expect(prepare.status).toBe(404);
  });

  it('does not expose public customer registration or reservations', async () => {
    const app = createApp();

    const register = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/auth/register',
      body: {
        name: 'Guest',
        email: 'guest@example.com',
        password: 'password123',
      },
    });
    expect(register.status).toBe(404);

    const reserve = await invokeApp(app, {
      method: 'POST',
      path: '/api/v1/reservations',
      body: {},
    });
    expect(reserve.status).toBe(404);
  });
});
