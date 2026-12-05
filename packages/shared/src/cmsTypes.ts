import type { OperatingWindow } from './business';

export type CmsPageSlug = 'home' | 'menu' | 'about' | 'gallery' | 'reviews' | 'contact';

export type CmsSectionType =
  | 'hero'
  | 'experiences'
  | 'cafe_story'
  | 'signature_menu'
  | 'menu_cards'
  | 'gallery_preview'
  | 'instagram_strip'
  | 'reviews_preview'
  | 'location_hours'
  | 'about_hero'
  | 'about_pillars'
  | 'rich_story'
  | 'custom_banner';

export type CmsLayoutVariant =
  | 'default'
  | 'split-left'
  | 'split-right'
  | 'centered'
  | 'cards';

export type CmsBackgroundTone = 'cream' | 'ivory' | 'beige' | 'warm-sand';
export type CmsTextAlignment = 'left' | 'center';

export interface CmsSectionCustomItem {
  id: string;
  label?: string;
  title: string;
  subtitle?: string;
  meta?: string;
  href?: string;
  imageUrl?: string;
}

export interface CmsSectionDto {
  id: string;
  pageSlug: CmsPageSlug;
  sectionKey: string;
  sectionType: CmsSectionType;
  title: string;
  kicker: string | null;
  heading: string;
  subheading: string | null;
  body: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaHref: string | null;
  imageUrl: string | null;
  secondaryImageUrl: string | null;
  imageFocalPoint: string;
  layoutVariant: CmsLayoutVariant;
  backgroundTone: CmsBackgroundTone;
  textAlignment: CmsTextAlignment;
  customItems: CmsSectionCustomItem[];
  displayOrder: number;
  isVisible: boolean;
  updatedAt: string;
}

export interface CmsPageContentDto {
  slug: CmsPageSlug;
  title: string;
  headline: string;
  subtitle: string | null;
  sections: CmsSectionDto[];
  updatedAt: string;
}

export interface CmsContactHoursDto {
  cafeName: string;
  cafePhone: string;
  cafeEmail: string;
  cafeAddress: string;
  mapsUrl: string;
  instagramUrl: string;
  facebookUrl: string | null;
  holidayNotice: string | null;
  holidayNoticeActive: boolean;
  closureNotice: string | null;
  operatingHours: OperatingWindow[];
}

export interface CmsSnapshotDto {
  pages: Record<CmsPageSlug, CmsPageContentDto>;
  contactHours: CmsContactHoursDto;
}

export interface CmsVersionDto {
  id: string;
  versionNumber: number;
  status: 'PUBLISHED' | 'ARCHIVED';
  summary: string;
  createdByEmail: string;
  createdByName: string | null;
  publishedAt: string;
  createdAt: string;
  snapshot?: CmsSnapshotDto;
}

export type CmsMediaCategory =
  | 'homepage'
  | 'gallery'
  | 'menu'
  | 'about'
  | 'branding'
  | 'general';

export interface CmsMediaAssetDto {
  id: string;
  title: string;
  altText: string;
  category: CmsMediaCategory;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  url: string;
  storageProvider: string;
  uploadedByEmail: string | null;
  usagePlaces: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CmsWorkspaceSummaryDto {
  hasUnpublishedChanges: boolean;
  latestPublishedVersion: number | null;
  lastPublishedAt: string | null;
  lastPublishedBy: string | null;
  lastEditedAt: string | null;
  lastEditedBy: string | null;
  draftSectionCount: number;
  publishedSectionCount: number;
  mediaCount: number;
  galleryCount: number;
  menuCategoryCount: number;
  menuItemCount: number;
  approvedReviewsCount: number;
  pendingReviewsCount: number;
  recentCmsAudit: Array<{
    id: string;
    action: string;
    entityType: string;
    actorEmail: string | null;
    summary: string;
    createdAt: string;
  }>;
}
