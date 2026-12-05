import { z } from 'zod';

/**
 * Strips potentially dangerous HTML tags, event handlers, and control characters
 * while keeping readable prose & punctuation clean.
 */
export function sanitizePlainText(raw: string): string {
  return raw
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

/**
 * Enforces an explicit allowlist on links and image URLs so executable schemes
 * such as javascript:, vbscript:, or data:text/html can never persist in CMS state.
 */
export function sanitizeSafeHref(
  raw: string | null | undefined,
  options?: { allowRelative?: boolean; allowDataImage?: boolean }
): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (/[\u0000-\u001F\u007F]/.test(value)) {
    return '';
  }

  const lower = value.toLowerCase().replace(/\s+/g, '');
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    (lower.startsWith('data:') && !(options?.allowDataImage && /^data:image\/(png|jpeg|jpg|webp|avif);base64,/i.test(lower)))
  ) {
    return '';
  }

  if (options?.allowRelative !== false && (value.startsWith('/') || value.startsWith('#'))) {
    // Reject protocol-relative //evil.com URLs
    if (value.startsWith('//')) return '';
    return value;
  }

  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:')
  ) {
    return value;
  }

  if (options?.allowDataImage && /^data:image\/(png|jpeg|jpg|webp|avif);base64,/i.test(value)) {
    return value;
  }

  return '';
}

export const CmsPageSlugSchema = z.enum([
  'home',
  'menu',
  'about',
  'gallery',
  'reviews',
  'contact',
]);

export const CmsSectionTypeSchema = z.enum([
  'hero',
  'experiences',
  'cafe_story',
  'signature_menu',
  'menu_cards',
  'gallery_preview',
  'instagram_strip',
  'reviews_preview',
  'location_hours',
  'about_hero',
  'about_pillars',
  'rich_story',
  'custom_banner',
]);

export const CmsLayoutVariantSchema = z.enum([
  'default',
  'split-left',
  'split-right',
  'centered',
  'cards',
]);

export const CmsBackgroundToneSchema = z.enum([
  'cream',
  'ivory',
  'beige',
  'warm-sand',
]);

export const CmsTextAlignmentSchema = z.enum(['left', 'center']);

export const CmsMediaCategorySchema = z.enum([
  'homepage',
  'gallery',
  'menu',
  'about',
  'branding',
  'general',
]);

export const CmsSectionCustomItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(160),
  subtitle: z.string().trim().max(320).optional(),
  meta: z.string().trim().max(120).optional(),
  href: z.string().trim().max(600).optional(),
  imageUrl: z.string().trim().max(1200).optional(),
});

export const AdminCmsSectionInputSchema = z.object({
  id: z.string().trim().max(100).optional(),
  sectionKey: z.string().trim().min(2).max(80).optional(),
  sectionType: CmsSectionTypeSchema.default('rich_story'),
  title: z.string().trim().min(1, 'Section label is required').max(100),
  kicker: z.string().trim().max(100).optional().nullable(),
  heading: z.string().trim().min(1, 'Heading is required').max(220),
  subheading: z.string().trim().max(300).optional().nullable(),
  body: z.string().trim().max(2400).optional().nullable(),
  ctaLabel: z.string().trim().max(80).optional().nullable(),
  ctaHref: z.string().trim().max(500).optional().nullable(),
  secondaryCtaLabel: z.string().trim().max(80).optional().nullable(),
  secondaryCtaHref: z.string().trim().max(500).optional().nullable(),
  imageUrl: z.string().trim().max(1200).optional().nullable(),
  secondaryImageUrl: z.string().trim().max(1200).optional().nullable(),
  imageFocalPoint: z.string().trim().max(40).default('center center'),
  layoutVariant: CmsLayoutVariantSchema.default('default'),
  backgroundTone: CmsBackgroundToneSchema.default('cream'),
  textAlignment: CmsTextAlignmentSchema.default('left'),
  customItems: z.array(CmsSectionCustomItemSchema).max(20).default([]),
  isVisible: z.boolean().default(true),
  displayOrder: z.coerce.number().int().min(0).max(999).default(0),
});

export const AdminCmsPageSaveDraftSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  headline: z.string().trim().min(1).max(220),
  subtitle: z.string().trim().max(600).optional().nullable(),
  sections: z.array(AdminCmsSectionInputSchema).min(1).max(30),
});

export const AdminCmsPublishSchema = z.object({
  summary: z.string().trim().min(2).max(240).default('Published website updates'),
});

export const AdminContactHoursSchema = z.object({
  cafeName: z.string().trim().min(2).max(120),
  cafePhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9\s-]{8,24}$/, 'Enter a valid café contact phone number'),
  cafeEmail: z.string().trim().email('Enter a valid public email address').toLowerCase(),
  cafeAddress: z.string().trim().min(10).max(400),
  mapsUrl: z.string().trim().url('Enter a valid Google Maps link'),
  instagramUrl: z.string().trim().url('Enter a valid Instagram URL'),
  facebookUrl: z.string().trim().url('Enter a valid Facebook URL').optional().nullable().or(z.literal('')),
  holidayNotice: z.string().trim().max(240).optional().nullable().or(z.literal('')),
  holidayNoticeActive: z.boolean().default(false),
  closureNotice: z.string().trim().max(240).optional().nullable().or(z.literal('')),
  operatingHours: z
    .array(
      z.object({
        key: z.enum(['tiffins', 'beverages', 'continental_snacks']),
        label: z.string().trim().min(2).max(80),
        startTime24: z.string().regex(/^\d{2}:\d{2}$/),
        endTime24: z.string().regex(/^\d{2}:\d{2}$/),
        displayHours: z.string().trim().min(3).max(60),
        description: z.string().trim().max(240),
      })
    )
    .min(1)
    .max(6),
});

export const AdminMenuCategoryCreateSchema = z.object({
  name: z.string().trim().min(2, 'Category name is required').max(80),
  slug: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(320).optional().nullable(),
  serviceWindowKey: z.enum(['tiffins', 'beverages', 'continental_snacks']).default('beverages'),
  isVisible: z.boolean().default(true),
  displayOrder: z.coerce.number().int().min(0).max(999).default(0),
});

export const AdminMenuCategoryUpdateSchema = AdminMenuCategoryCreateSchema.partial().refine(
  (o) => Object.keys(o).length > 0,
  'Provide at least one category field to update'
);

export const AdminCreateReviewSchema = z.object({
  customerName: z.string().trim().min(2).max(80),
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().nullable(),
  message: z.string().trim().min(8).max(1500),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).default('APPROVED'),
  isVisible: z.boolean().default(true),
  displayOrder: z.coerce.number().int().min(0).max(9999).default(0),
  adminNote: z.string().trim().max(400).optional().nullable(),
});

export const AdminUpdateReviewSchema = AdminCreateReviewSchema.partial().refine(
  (o) => Object.keys(o).length > 0,
  'Provide at least one review field to update'
);

export const AdminMediaUpdateSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  altText: z.string().trim().min(2).max(300).optional(),
  category: CmsMediaCategorySchema.optional(),
});

export const ReorderUuidIdsSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1).max(300),
});
