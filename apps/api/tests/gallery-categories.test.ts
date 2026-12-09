import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GallerySourcePlatform, StaffStatus, UserRole } from '@prisma/client';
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

function mockGalleryAdmin(token: string) {
  prismaMock.client.session.findUnique.mockResolvedValue({
    id: 'sess-gal',
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 3600_000),
    user: {
      id: '22222222-0000-4000-8000-000000000001',
      email: 'owner@ruchiloka.in',
      name: 'Owner',
      phone: null,
      role: UserRole.ADMIN,
      isActive: true,
      emailVerified: true,
    },
  });
  prismaMock.client.staffMember.findUnique.mockResolvedValue({
    id: 'staff-gal',
    userId: '22222222-0000-4000-8000-000000000001',
    branchId: null,
    branch: null,
    status: StaffStatus.ACTIVE,
    role: {
      id: 'role-owner',
      slug: 'owner',
      name: 'Owner',
      isSuperAdmin: true,
      permissions: [{ permission: { key: 'cafe.gallery.manage' } }],
    },
    overrides: [],
  });
}

describe('Phase 3: Gallery Categories Management & Public Filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetConfigCacheForTests();
    applyTestEnvDefaults();
  });

  it('filters public gallery photos by category slug smoothly', async () => {
    const app = createApp();
    prismaMock.client.galleryCategory.count.mockResolvedValueOnce(2);
    prismaMock.client.galleryPhoto.count.mockResolvedValueOnce(2);
    prismaMock.client.galleryCategory.findMany
      .mockResolvedValueOnce([
        { id: 'cat-1', slug: 'breakfast', name: 'Breakfast', description: null, displayOrder: 1, isActive: true },
        { id: 'cat-2', slug: 'workshops', name: 'Workshops', description: null, displayOrder: 2, isActive: true },
      ])
      .mockResolvedValueOnce([
        { id: 'cat-1', slug: 'breakfast', name: 'Breakfast', description: null, displayOrder: 1, isActive: true },
        { id: 'cat-2', slug: 'workshops', name: 'Workshops', description: null, displayOrder: 2, isActive: true },
      ]);

    const photoA = {
      id: 'ph-1',
      slug: 'idli-plate',
      title: 'Ghee Podi Idli',
      categorySlug: 'breakfast',
      imageUrl: '/images/gallery-idli-coffee.webp',
      width: 1200,
      height: 900,
      caption: 'Morning tiffins',
      altText: 'Idli',
      sourcePlatform: GallerySourcePlatform.OWNER_UPLOAD,
      sourceUrl: '/gallery',
      attribution: 'Ruchiloka Café',
      isCustomerOrCreator: false,
      permissionNote: null,
      isFeaturedOnHome: true,
      showInInstagramPreview: false,
      isPublished: true,
      displayOrder: 1,
      createdAt: new Date(),
      categories: [{ category: { id: 'cat-1', slug: 'breakfast', name: 'Breakfast', description: null, displayOrder: 1, isActive: true } }],
    };
    const photoB = {
      ...photoA,
      id: 'ph-2',
      slug: 'latte-art',
      title: 'Latte Art Session',
      categorySlug: 'workshops',
      categories: [{ category: { id: 'cat-2', slug: 'workshops', name: 'Workshops', description: null, displayOrder: 2, isActive: true } }],
    };

    prismaMock.client.galleryPhoto.findMany
      .mockResolvedValueOnce([photoA, photoB])
      .mockResolvedValueOnce([photoA, photoB]);

    const res = await invokeApp(app, {
      method: 'GET',
      path: '/api/v1/gallery?category=workshops',
    });

    expect(res.status).toBe(200);
    expect(res.body.data.photos).toHaveLength(1);
    expect(res.body.data.photos[0].title).toBe('Latte Art Session');
    expect(res.body.data.categories).toHaveLength(2);
  });

  it('safely deletes a gallery category without deleting photos', async () => {
    const app = createApp();
    mockGalleryAdmin('gal-token');

    const catId = '44444444-4444-4444-8444-444444444444';
    prismaMock.client.galleryCategory.findUnique.mockResolvedValueOnce({
      id: catId,
      slug: 'temporary-popups',
      name: 'Temporary Popups',
    });
    prismaMock.client.galleryPhotoCategory.findMany.mockResolvedValueOnce([{ photoId: 'ph-1' }]);
    prismaMock.client.galleryPhoto.findMany.mockResolvedValueOnce([]);
    prismaMock.client.galleryCategory.findFirst.mockResolvedValueOnce({
      id: 'cat-1',
      slug: 'breakfast',
    });

    const res = await invokeApp(app, {
      method: 'DELETE',
      path: `/api/v1/admin/gallery/categories/${catId}`,
      cookies: ['ruchiloka_session=gal-token'],
    });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ deleted: true, unlinkedPhotosCount: 1 });
    expect(prismaMock.client.galleryPhotoCategory.deleteMany).toHaveBeenCalledWith({
      where: { categoryId: catId },
    });
    expect(prismaMock.client.galleryCategory.delete).toHaveBeenCalledWith({
      where: { id: catId },
    });
    expect(prismaMock.client.galleryPhoto.delete).not.toHaveBeenCalled();
  });
});
