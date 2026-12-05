-- ============================================================================
-- RUCHILOKA WEBSITE CMS, CENTRAL MEDIA LIBRARY, DECIMAL MENU PRICING & RLS
-- ============================================================================

-- AlterTable: MenuCategory
ALTER TABLE "menu_categories"
  ADD COLUMN IF NOT EXISTS "is_visible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable: MenuItem (optional image, visibility toggle, decimal monetary pricing)
ALTER TABLE "menu_items"
  ADD COLUMN IF NOT EXISTS "is_visible" BOOLEAN NOT NULL DEFAULT true,
  ALTER COLUMN "image_url" DROP NOT NULL,
  ALTER COLUMN "price_inr" TYPE DECIMAL(10, 2) USING "price_inr"::DECIMAL(10, 2);

-- AlterTable: AdminSetting (unified public contact & holiday notices)
ALTER TABLE "admin_settings"
  ADD COLUMN IF NOT EXISTS "cafe_email" TEXT NOT NULL DEFAULT 'ruchiloka.in@gmail.com',
  ADD COLUMN IF NOT EXISTS "maps_url" TEXT,
  ADD COLUMN IF NOT EXISTS "holiday_notice" TEXT,
  ADD COLUMN IF NOT EXISTS "holiday_notice_active" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "closure_notice" TEXT;

-- AlterTable: WebsiteReview
ALTER TABLE "website_reviews"
  ADD COLUMN IF NOT EXISTS "is_visible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "display_order" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "website_reviews_status_visible_order_idx"
  ON "website_reviews"("status", "is_visible", "display_order", "created_at");

-- CreateEnum
CREATE TYPE "CmsStage" AS ENUM ('DRAFT', 'PUBLISHED');
CREATE TYPE "CmsVersionStatus" AS ENUM ('PUBLISHED', 'ARCHIVED');

-- CreateTable: cms_pages
CREATE TABLE "cms_pages" (
  "id" UUID NOT NULL,
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "draft_headline" TEXT NOT NULL,
  "draft_subtitle" TEXT,
  "published_headline" TEXT NOT NULL,
  "published_subtitle" TEXT,
  "draft_updated_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "cms_pages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cms_pages_slug_key" ON "cms_pages"("slug");

-- CreateTable: cms_page_sections
CREATE TABLE "cms_page_sections" (
  "id" UUID NOT NULL,
  "page_id" UUID NOT NULL,
  "stage" "CmsStage" NOT NULL,
  "section_key" TEXT NOT NULL,
  "section_type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kicker" TEXT,
  "heading" TEXT NOT NULL,
  "subheading" TEXT,
  "body" TEXT,
  "cta_label" TEXT,
  "cta_href" TEXT,
  "secondary_cta_label" TEXT,
  "secondary_cta_href" TEXT,
  "image_url" TEXT,
  "secondary_image_url" TEXT,
  "image_focal_point" TEXT NOT NULL DEFAULT 'center center',
  "layout_variant" TEXT NOT NULL DEFAULT 'default',
  "background_tone" TEXT NOT NULL DEFAULT 'cream',
  "text_alignment" TEXT NOT NULL DEFAULT 'left',
  "custom_items_json" JSONB NOT NULL DEFAULT '[]',
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_visible" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "cms_page_sections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cms_page_sections_page_id_fkey" FOREIGN KEY ("page_id") REFERENCES "cms_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "cms_page_sections_page_stage_key_idx" ON "cms_page_sections"("page_id", "stage", "section_key");
CREATE INDEX "cms_page_sections_page_stage_order_idx" ON "cms_page_sections"("page_id", "stage", "display_order");

-- CreateTable: cms_versions
CREATE TABLE "cms_versions" (
  "id" UUID NOT NULL,
  "version_number" INTEGER NOT NULL,
  "status" "CmsVersionStatus" NOT NULL DEFAULT 'PUBLISHED',
  "summary" TEXT NOT NULL,
  "snapshot_json" JSONB NOT NULL,
  "created_by_id" UUID,
  "created_by_email" TEXT NOT NULL,
  "created_by_name" TEXT,
  "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "cms_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cms_versions_version_number_key" ON "cms_versions"("version_number");
CREATE INDEX "cms_versions_version_desc_idx" ON "cms_versions"("version_number" DESC);

-- CreateTable: cms_media_assets
CREATE TABLE "cms_media_assets" (
  "id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "alt_text" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'general',
  "mime_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "width" INTEGER NOT NULL DEFAULT 1200,
  "height" INTEGER NOT NULL DEFAULT 900,
  "image_url" TEXT NOT NULL,
  "storage_provider" TEXT NOT NULL DEFAULT 'postgres',
  "data_bytes" BYTEA,
  "uploaded_by_id" UUID,
  "uploaded_by_email" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "cms_media_assets_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cms_media_assets_cat_created_idx" ON "cms_media_assets"("category", "created_at");

-- ============================================================================
-- IMMUTABLE SECURITY AUDIT LOGS (BLOCK UPDATE / DELETE EVEN BY ADMIN CODE)
-- ============================================================================
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Security audit log records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_immutable_audit_logs" ON "audit_logs";
CREATE TRIGGER "trg_immutable_audit_logs"
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- ============================================================================
-- FORCE ROW LEVEL SECURITY ON CMS, MEDIA, AUDIT, AND PRIVATE AUTH TABLES
-- ============================================================================
ALTER TABLE "cms_pages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cms_pages" FORCE ROW LEVEL SECURITY;
ALTER TABLE "cms_page_sections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cms_page_sections" FORCE ROW LEVEL SECURITY;
ALTER TABLE "cms_versions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cms_versions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "cms_media_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cms_media_assets" FORCE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;

-- Policies: CMS Pages (public reads allowed for published page metadata; edits restricted)
CREATE POLICY "cms_pages_select" ON "cms_pages" FOR SELECT
  USING (true);
CREATE POLICY "cms_pages_mutate" ON "cms_pages" FOR ALL
  USING (app_rls_bypass() OR app_has_permission('website.edit') OR app_has_permission('website.publish') OR app_has_permission('website.rollback'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('website.edit') OR app_has_permission('website.publish') OR app_has_permission('website.rollback'));

-- Policies: CMS Sections (PUBLIC ONLY SEES PUBLISHED SECTIONS! Drafts strictly restricted!)
CREATE POLICY "cms_sections_select" ON "cms_page_sections" FOR SELECT
  USING (
    "stage" = 'PUBLISHED'::"CmsStage"
    OR app_rls_bypass()
    OR app_has_permission('website.view')
    OR app_has_permission('website.edit')
    OR app_has_permission('website.publish')
    OR app_has_permission('website.rollback')
  );
CREATE POLICY "cms_sections_mutate" ON "cms_page_sections" FOR ALL
  USING (app_rls_bypass() OR app_has_permission('website.edit') OR app_has_permission('website.publish') OR app_has_permission('website.rollback'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('website.edit') OR app_has_permission('website.publish') OR app_has_permission('website.rollback'));

-- Policies: CMS Versions (strictly private admin)
CREATE POLICY "cms_versions_select" ON "cms_versions" FOR SELECT
  USING (app_rls_bypass() OR app_has_permission('website.view') OR app_has_permission('website.edit') OR app_has_permission('website.publish') OR app_has_permission('website.rollback'));
CREATE POLICY "cms_versions_mutate" ON "cms_versions" FOR ALL
  USING (app_rls_bypass() OR app_has_permission('website.publish') OR app_has_permission('website.rollback'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('website.publish') OR app_has_permission('website.rollback'));

-- Policies: Central Media Assets
CREATE POLICY "cms_media_select" ON "cms_media_assets" FOR SELECT
  USING (app_rls_bypass() OR app_has_permission('cms.media.manage') OR app_has_permission('website.view') OR app_has_permission('website.edit') OR app_has_permission('cafe.gallery.manage') OR app_has_permission('cafe.menu.manage'));
CREATE POLICY "cms_media_mutate" ON "cms_media_assets" FOR ALL
  USING (app_rls_bypass() OR app_has_permission('cms.media.manage') OR app_has_permission('cafe.gallery.manage') OR app_has_permission('cafe.menu.manage'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('cms.media.manage') OR app_has_permission('cafe.gallery.manage') OR app_has_permission('cafe.menu.manage'));

-- Policies: Audit Logs
CREATE POLICY "audit_logs_select" ON "audit_logs" FOR SELECT
  USING (app_rls_bypass() OR app_has_permission('audit.view') OR app_has_permission('website.view'));
CREATE POLICY "audit_logs_insert" ON "audit_logs" FOR INSERT
  WITH CHECK (true);

-- Policies: Private Users & Sessions (enforced cleanly via runWithSystemRls / actor self)
CREATE POLICY "users_select" ON "users" FOR SELECT
  USING (app_rls_bypass() OR id = app_current_user_id() OR app_has_permission('staff.view'));
CREATE POLICY "users_mutate" ON "users" FOR ALL
  USING (app_rls_bypass() OR id = app_current_user_id())
  WITH CHECK (app_rls_bypass() OR id = app_current_user_id());

CREATE POLICY "sessions_all" ON "sessions" FOR ALL
  USING (app_rls_bypass() OR user_id = app_current_user_id())
  WITH CHECK (app_rls_bypass() OR user_id = app_current_user_id());
