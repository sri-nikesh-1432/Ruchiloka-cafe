import { GallerySourcePlatform } from '@prisma/client';
import {
  AUTHENTIC_GALLERY_ITEMS,
  GALLERY_CATEGORY_LABELS,
  type GalleryCategoryDto,
  type GalleryCategorySlug,
  type GalleryPhotoDto,
  type PublicGalleryPayloadDto,
} from '@ruchiloka/shared';
import { HttpError } from '../../lib/errors';
import { prisma } from '../../lib/prisma';
import { recordAuditLog } from '../audit/audit.service';

function slugifyGalleryText(value: string): string {
  const base = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'gallery-item';
}

function slugifyGalleryTitle(title: string): string {
  return `${slugifyGalleryText(title)}-${Date.now().toString(36).slice(-4)}`;
}

const GALLERY_PHOTO_INCLUDE = {
  categories: {
    include: {
      category: true,
    },
  },
} as const;

export function mapGalleryCategoryToDto(
  row: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    displayOrder: number;
    isActive: boolean;
    createdAt?: Date;
    _count?: { photos: number };
  },
  photoCount?: number
): GalleryCategoryDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    photoCount: photoCount ?? row._count?.photos,
    createdAt: row.createdAt?.toISOString(),
  };
}

export function mapGalleryPhotoToDto(row: {
  id: string;
  slug: string;
  title: string;
  categorySlug: string;
  imageUrl: string;
  width: number;
  height: number;
  caption: string;
  altText: string;
  sourcePlatform: GallerySourcePlatform;
  sourceUrl: string;
  attribution: string;
  isCustomerOrCreator: boolean;
  permissionNote: string | null;
  isFeaturedOnHome: boolean;
  showInInstagramPreview: boolean;
  isPublished: boolean;
  displayOrder: number;
  createdAt: Date;
  categories?: Array<{
    category: {
      id: string;
      slug: string;
      name: string;
      description: string | null;
      displayOrder: number;
      isActive: boolean;
      createdAt?: Date;
    };
  }>;
}): GalleryPhotoDto {
  const categories = (row.categories ?? [])
    .map((l) => l.category)
    .filter(Boolean)
    .map((c) => mapGalleryCategoryToDto(c));

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    categorySlug: row.categorySlug as GalleryCategorySlug,
    categories,
    categoryIds: categories.map((c) => c.id),
    imageUrl: row.imageUrl,
    width: row.width,
    height: row.height,
    caption: row.caption,
    altText: row.altText,
    sourcePlatform: row.sourcePlatform,
    sourceUrl: row.sourceUrl,
    attribution: row.attribution,
    isCustomerOrCreator: row.isCustomerOrCreator,
    permissionNote: row.permissionNote,
    isFeaturedOnHome: row.isFeaturedOnHome,
    showInInstagramPreview: row.showInInstagramPreview,
    isPublished: row.isPublished,
    displayOrder: row.displayOrder,
    createdAt: row.createdAt.toISOString(),
  };
}

async function ensureBaselineGalleryCategories(): Promise<void> {
  const hasCatModel =
    typeof (prisma as unknown as { galleryCategory?: { count?: unknown } }).galleryCategory?.count ===
    'function';
  if (!hasCatModel) return;

  const existingCatCount = await prisma.galleryCategory.count();
  if (existingCatCount === 0) {
    const entries = Object.entries(GALLERY_CATEGORY_LABELS);
    for (let i = 0; i < entries.length; i++) {
      const [slug, name] = entries[i];
      await prisma.galleryCategory.upsert({
        where: { slug },
        update: {},
        create: {
          slug,
          name,
          description: `${name} moments at Ruchiloka Café`,
          displayOrder: i + 1,
          isActive: true,
        },
      });
    }
  }
}

/**
 * Ensures the verified authentic Ruchiloka photo manifest and baseline categories
 * exist in the database on fresh deployments without overwriting admin edits.
 */
export async function ensureBaselineGalleryPhotos(): Promise<void> {
  await ensureBaselineGalleryCategories();

  const existingCount = await prisma.galleryPhoto.count();
  if (existingCount === 0) {
    for (const item of AUTHENTIC_GALLERY_ITEMS) {
      await prisma.galleryPhoto.upsert({
        where: { slug: item.slug },
        update: {},
        create: {
          slug: item.slug,
          title: item.title,
          categorySlug: item.categorySlug,
          imageUrl: item.imageUrl,
          width: item.width,
          height: item.height,
          caption: item.caption,
          altText: item.altText,
          sourcePlatform: item.sourcePlatform as GallerySourcePlatform,
          sourceUrl: item.sourceUrl,
          attribution: item.attribution,
          isCustomerOrCreator: item.isCustomerOrCreator,
          permissionNote: item.permissionNote ?? null,
          isFeaturedOnHome: item.isFeaturedOnHome,
          showInInstagramPreview: item.showInInstagramPreview,
          isPublished: true,
          displayOrder: item.displayOrder,
        },
      });
    }
  }

  // Ensure photos with matching categorySlug are linked in gallery_photo_categories cleanly
  const hasJoin =
    typeof (prisma as unknown as { galleryPhotoCategory?: { createMany?: unknown } })
      .galleryPhotoCategory?.createMany === 'function';
  if (hasJoin) {
    const [cats, photos] = await Promise.all([
      prisma.galleryCategory.findMany(),
      prisma.galleryPhoto.findMany({
        include: { categories: { select: { categoryId: true } } },
      }),
    ]);
    const catBySlug = new Map(cats.map((c) => [c.slug, c.id]));
    const linksToCreate: Array<{ photoId: string; categoryId: string }> = [];
    for (const p of photos) {
      if ((p.categories?.length ?? 0) === 0) {
        const cid = catBySlug.get(p.categorySlug);
        if (cid) linksToCreate.push({ photoId: p.id, categoryId: cid });
      }
    }
    if (linksToCreate.length > 0) {
      await prisma.galleryPhotoCategory.createMany({
        data: linksToCreate,
        skipDuplicates: true,
      });
    }
  }
}

export async function listPublicGallery(category?: string): Promise<PublicGalleryPayloadDto> {
  await ensureBaselineGalleryPhotos();

  const hasCatModel =
    typeof (prisma as unknown as { galleryCategory?: { findMany?: unknown } }).galleryCategory
      ?.findMany === 'function';

  const [publishedRows, dbCategories] = await Promise.all([
    prisma.galleryPhoto.findMany({
      where: { isPublished: true },
      include: GALLERY_PHOTO_INCLUDE,
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    hasCatModel
      ? prisma.galleryCategory.findMany({
          where: { isActive: true },
          orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        })
      : Promise.resolve([]),
  ]);

  const dtos = publishedRows.map(mapGalleryPhotoToDto);

  const countBySlug = new Map<string, number>();
  for (const photo of dtos) {
    const slugs = new Set<string>();
    if (photo.categories && photo.categories.length > 0) {
      for (const cat of photo.categories) {
        if (cat.isActive) slugs.add(cat.slug);
      }
    } else if (photo.categorySlug) {
      slugs.add(photo.categorySlug);
    }
    for (const slug of slugs) {
      countBySlug.set(slug, (countBySlug.get(slug) ?? 0) + 1);
    }
  }

  const activeCategories =
    dbCategories.length > 0
      ? dbCategories.map((c) => ({
          id: c.id,
          slug: c.slug,
          label: c.name,
          description: c.description,
          count: countBySlug.get(c.slug) ?? 0,
        }))
      : (Object.keys(GALLERY_CATEGORY_LABELS) as GalleryCategorySlug[])
          .filter((slug) => (countBySlug.get(slug) ?? 0) > 0)
          .map((slug) => ({
            slug,
            label: GALLERY_CATEGORY_LABELS[slug],
            count: countBySlug.get(slug) ?? 0,
          }));

  const filtered =
    category && category !== 'all'
      ? dtos.filter(
          (p) =>
            p.categorySlug === category ||
            Boolean(p.categories?.some((c) => c.slug === category))
        )
      : dtos;

  return {
    photos: filtered,
    categories: activeCategories,
  };
}

export async function listAdminGalleryCategories(): Promise<GalleryCategoryDto[]> {
  await ensureBaselineGalleryCategories();
  const rows = await prisma.galleryCategory.findMany({
    include: { _count: { select: { photos: true } } },
    orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
  });
  return rows.map((r) => mapGalleryCategoryToDto(r));
}

export async function createAdminGalleryCategory(params: {
  input: {
    name: string;
    slug?: string;
    description?: string | null;
    displayOrder?: number;
    isActive?: boolean;
  };
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<GalleryCategoryDto> {
  const cleanName = params.input.name.trim();
  const resolvedSlug = params.input.slug?.trim() || slugifyGalleryText(cleanName);

  const existing = await prisma.galleryCategory.findFirst({
    where: {
      OR: [{ slug: resolvedSlug }, { name: { equals: cleanName, mode: 'insensitive' } }],
    },
  });
  if (existing) {
    throw new HttpError(
      409,
      `A gallery category matching "${cleanName}" (${existing.slug}) already exists.`,
      'DUPLICATE_CATEGORY'
    );
  }

  const created = await prisma.galleryCategory.create({
    data: {
      name: cleanName,
      slug: resolvedSlug,
      description: params.input.description?.trim() || null,
      displayOrder: params.input.displayOrder ?? 0,
      isActive: params.input.isActive ?? true,
    },
    include: { _count: { select: { photos: true } } },
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_CATEGORY_CREATED',
    entityType: 'GalleryCategory',
    entityId: created.id,
    metadata: { name: created.name, slug: created.slug },
    ipAddress: params.ipAddress,
  });

  return mapGalleryCategoryToDto(created);
}

export async function updateAdminGalleryCategory(params: {
  id: string;
  input: {
    name?: string;
    slug?: string;
    description?: string | null;
    displayOrder?: number;
    isActive?: boolean;
  };
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<GalleryCategoryDto> {
  const existing = await prisma.galleryCategory.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new HttpError(404, 'Gallery category not found.', 'CATEGORY_NOT_FOUND');
  }

  const nextName = params.input.name !== undefined ? params.input.name.trim() : existing.name;
  const nextSlug =
    params.input.slug !== undefined ? params.input.slug.trim() : existing.slug;

  if (nextSlug !== existing.slug || nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const conflict = await prisma.galleryCategory.findFirst({
      where: {
        id: { not: existing.id },
        OR: [
          { slug: nextSlug },
          { name: { equals: nextName, mode: 'insensitive' } },
        ],
      },
    });
    if (conflict) {
      throw new HttpError(
        409,
        `Another gallery category already uses "${conflict.name}" (${conflict.slug}).`,
        'DUPLICATE_CATEGORY'
      );
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.galleryCategory.update({
      where: { id: existing.id },
      data: {
        name: nextName,
        slug: nextSlug,
        ...(params.input.description !== undefined
          ? { description: params.input.description?.trim() || null }
          : {}),
        ...(params.input.displayOrder !== undefined ? { displayOrder: params.input.displayOrder } : {}),
        ...(params.input.isActive !== undefined ? { isActive: params.input.isActive } : {}),
      },
      include: { _count: { select: { photos: true } } },
    });

    if (nextSlug !== existing.slug) {
      await tx.galleryPhoto.updateMany({
        where: { categorySlug: existing.slug },
        data: { categorySlug: nextSlug },
      });
    }

    return row;
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_CATEGORY_UPDATED',
    entityType: 'GalleryCategory',
    entityId: updated.id,
    metadata: { name: updated.name, slug: updated.slug },
    ipAddress: params.ipAddress,
  });

  return mapGalleryCategoryToDto(updated);
}

/**
 * Safely deletes a gallery category without deleting any unrelated or shared photos.
 * Photos lose only this category association and retain remaining categories.
 */
export async function deleteAdminGalleryCategory(params: {
  id: string;
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<{ deleted: boolean; unlinkedPhotosCount: number }> {
  const existing = await prisma.galleryCategory.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new HttpError(404, 'Gallery category not found.', 'CATEGORY_NOT_FOUND');
  }

  const unlinkedPhotosCount = await prisma.$transaction(async (tx) => {
    const links = await tx.galleryPhotoCategory.findMany({
      where: { categoryId: existing.id },
      select: { photoId: true },
    });

    await tx.galleryPhotoCategory.deleteMany({
      where: { categoryId: existing.id },
    });

    await tx.galleryCategory.delete({
      where: { id: existing.id },
    });

    // Reassign primary categorySlug for any photo whose primary slug was the deleted category
    const affectedPhotos = await tx.galleryPhoto.findMany({
      where: { categorySlug: existing.slug },
      include: { categories: { include: { category: true } } },
    });

    const fallbackCat = await tx.galleryCategory.findFirst({
      where: { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });

    for (const p of affectedPhotos) {
      const nextPrimarySlug =
        p.categories?.[0]?.category?.slug ?? fallbackCat?.slug ?? 'uncategorized';
      await tx.galleryPhoto.update({
        where: { id: p.id },
        data: { categorySlug: nextPrimarySlug },
      });
    }

    return links.length;
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_CATEGORY_DELETED',
    entityType: 'GalleryCategory',
    entityId: existing.id,
    metadata: { name: existing.name, slug: existing.slug, unlinkedPhotosCount },
    ipAddress: params.ipAddress,
  });

  return { deleted: true, unlinkedPhotosCount };
}

export async function listAdminGalleryPhotos(): Promise<GalleryPhotoDto[]> {
  await ensureBaselineGalleryPhotos();
  const rows = await prisma.galleryPhoto.findMany({
    include: GALLERY_PHOTO_INCLUDE,
    orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
  });
  return rows.map(mapGalleryPhotoToDto);
}

async function resolveGalleryCategoryAssignments(
  categoryIds: string[] | undefined,
  categorySlug: string | undefined
): Promise<{ primarySlug: string; resolvedCategoryIds: string[] }> {
  const allCats = await prisma.galleryCategory.findMany();
  const byId = new Map(allCats.map((c) => [c.id, c]));
  const bySlug = new Map(allCats.map((c) => [c.slug, c]));

  const resolvedIds: string[] = [];
  if (categoryIds && categoryIds.length > 0) {
    for (const id of categoryIds) {
      const found = byId.get(id);
      if (!found) {
        throw new HttpError(404, 'One or more selected gallery categories do not exist.', 'CATEGORY_NOT_FOUND');
      }
      if (!resolvedIds.includes(found.id)) resolvedIds.push(found.id);
    }
  }

  let primarySlug = categorySlug?.trim() || '';
  if (primarySlug && bySlug.has(primarySlug)) {
    const matching = bySlug.get(primarySlug)!;
    if (!resolvedIds.includes(matching.id)) {
      resolvedIds.unshift(matching.id);
    }
  } else if (resolvedIds.length > 0) {
    primarySlug = byId.get(resolvedIds[0])!.slug;
  }

  if (!primarySlug) {
    primarySlug = allCats[0]?.slug ?? 'cafe-ambience';
  }

  return { primarySlug, resolvedCategoryIds: resolvedIds };
}

export async function createAdminGalleryPhoto(params: {
  input: {
    title: string;
    categorySlug: string;
    categoryIds?: string[];
    imageUrl: string;
    width: number;
    height: number;
    caption: string;
    altText: string;
    sourcePlatform: GallerySourcePlatform;
    sourceUrl: string;
    attribution: string;
    isCustomerOrCreator: boolean;
    permissionNote?: string | null;
    isFeaturedOnHome: boolean;
    showInInstagramPreview: boolean;
    isPublished: boolean;
    displayOrder: number;
  };
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<GalleryPhotoDto> {
  await ensureBaselineGalleryCategories();
  const slug = slugifyGalleryTitle(params.input.title);
  const { primarySlug, resolvedCategoryIds } = await resolveGalleryCategoryAssignments(
    params.input.categoryIds,
    params.input.categorySlug
  );

  const created = await prisma.$transaction(async (tx) => {
    const photo = await tx.galleryPhoto.create({
      data: {
        slug,
        title: params.input.title,
        categorySlug: primarySlug,
        imageUrl: params.input.imageUrl,
        width: params.input.width,
        height: params.input.height,
        caption: params.input.caption,
        altText: params.input.altText,
        sourcePlatform: params.input.sourcePlatform,
        sourceUrl: params.input.sourceUrl,
        attribution: params.input.attribution,
        isCustomerOrCreator: params.input.isCustomerOrCreator,
        permissionNote: params.input.permissionNote ?? null,
        isFeaturedOnHome: params.input.isFeaturedOnHome,
        showInInstagramPreview: params.input.showInInstagramPreview,
        isPublished: params.input.isPublished,
        displayOrder: params.input.displayOrder,
      },
    });

    if (resolvedCategoryIds.length > 0) {
      await tx.galleryPhotoCategory.createMany({
        data: resolvedCategoryIds.map((categoryId) => ({
          photoId: photo.id,
          categoryId,
        })),
        skipDuplicates: true,
      });
    }

    return tx.galleryPhoto.findUniqueOrThrow({
      where: { id: photo.id },
      include: GALLERY_PHOTO_INCLUDE,
    });
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_PHOTO_CREATED',
    entityType: 'GalleryPhoto',
    entityId: created.id,
    metadata: { title: created.title, categorySlug: created.categorySlug, categoryIds: resolvedCategoryIds },
    ipAddress: params.ipAddress,
  });

  return mapGalleryPhotoToDto(created);
}

export async function updateAdminGalleryPhoto(params: {
  id: string;
  input: Record<string, unknown>;
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<GalleryPhotoDto> {
  const existing = await prisma.galleryPhoto.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new HttpError(404, 'Gallery photo not found.', 'GALLERY_PHOTO_NOT_FOUND');
  }

  const incomingCategoryIds = Array.isArray(params.input.categoryIds)
    ? (params.input.categoryIds as string[])
    : undefined;
  const incomingSlug =
    typeof params.input.categorySlug === 'string' ? params.input.categorySlug : undefined;

  let nextPrimarySlug = incomingSlug;
  let nextCategoryIds = incomingCategoryIds;

  if (incomingCategoryIds !== undefined || incomingSlug !== undefined) {
    const resolved = await resolveGalleryCategoryAssignments(
      incomingCategoryIds,
      incomingSlug ?? existing.categorySlug
    );
    nextPrimarySlug = resolved.primarySlug;
    nextCategoryIds = incomingCategoryIds !== undefined ? resolved.resolvedCategoryIds : undefined;
  }

  const { categoryIds: _omitCatIds, ...scalarFields } = params.input;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.galleryPhoto.update({
      where: { id: params.id },
      data: {
        ...scalarFields,
        ...(nextPrimarySlug ? { categorySlug: nextPrimarySlug } : {}),
      },
    });

    if (nextCategoryIds !== undefined) {
      await tx.galleryPhotoCategory.deleteMany({ where: { photoId: params.id } });
      if (nextCategoryIds.length > 0) {
        await tx.galleryPhotoCategory.createMany({
          data: nextCategoryIds.map((categoryId) => ({ photoId: params.id, categoryId })),
          skipDuplicates: true,
        });
      }
    }

    return tx.galleryPhoto.findUniqueOrThrow({
      where: { id: params.id },
      include: GALLERY_PHOTO_INCLUDE,
    });
  });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_PHOTO_UPDATED',
    entityType: 'GalleryPhoto',
    entityId: updated.id,
    metadata: { title: updated.title, isPublished: updated.isPublished },
    ipAddress: params.ipAddress,
  });

  return mapGalleryPhotoToDto(updated);
}

export async function reorderGalleryPhotos(params: {
  ids: string[];
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<{ reordered: number }> {
  await prisma.$transaction(
    params.ids.map((id, idx) =>
      prisma.galleryPhoto.updateMany({
        where: { id },
        data: { displayOrder: idx + 1 },
      })
    )
  );

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_PHOTOS_REORDERED',
    entityType: 'GalleryPhoto',
    metadata: { count: params.ids.length },
    ipAddress: params.ipAddress,
  });

  return { reordered: params.ids.length };
}

export async function deleteAdminGalleryPhoto(params: {
  id: string;
  actor: { id: string; email: string };
  ipAddress?: string;
}): Promise<{ deleted: boolean }> {
  const existing = await prisma.galleryPhoto.findUnique({ where: { id: params.id } });
  if (!existing) {
    throw new HttpError(404, 'Gallery photo not found.', 'GALLERY_PHOTO_NOT_FOUND');
  }

  await prisma.galleryPhoto.delete({ where: { id: params.id } });

  await recordAuditLog({
    actorUserId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'ADMIN_GALLERY_PHOTO_DELETED',
    entityType: 'GalleryPhoto',
    entityId: params.id,
    metadata: { title: existing.title },
    ipAddress: params.ipAddress,
  });

  return { deleted: true };
}
