-- ============================================================================
-- RUCHILOKA MULTI-BRANCH ARCHITECTURE, STRICT BRANCH RLS, GALLERY & WORKSHOPS
-- Non-destructive migration preserving all existing production records.
-- ============================================================================

-- 1. Enum Types for Workshops & Notifications
DO $$ BEGIN
  CREATE TYPE "WorkshopStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REGISTRATION_CLOSED', 'COMPLETED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "WorkshopRegistrationSource" AS ENUM ('GOOGLE_FORM_WEBHOOK', 'CSV_IMPORT', 'MANUAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "WorkshopReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "WorkshopPassStatus" AS ENUM ('ACTIVE', 'REVOKED', 'USED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Branches Table + Canonical Seed (Kukatpally + Miyapur)
CREATE TABLE IF NOT EXISTS "branches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "short_name" TEXT NOT NULL,
  "location_label" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "branches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branches_slug_key" UNIQUE ("slug")
);

CREATE INDEX IF NOT EXISTS "branches_is_active_is_default_idx" ON "branches"("is_active", "is_default");

INSERT INTO "branches" ("id", "slug", "name", "short_name", "location_label", "address", "phone", "email", "is_active", "is_default", "created_at", "updated_at")
VALUES
  (
    '00000000-0000-4000-8000-000000000101',
    'kukatpally',
    'Ruchiloka Café — Kukatpally',
    'Kukatpally',
    'Road No. 25, Vivekananda Nagar, Kukatpally, Hyderabad',
    '174, Rd Number 25, Vivekananda Nagar, Kukatpally, Hyderabad, Telangana 500072',
    '+91 91216 78449',
    'ruchiloka.in@gmail.com',
    true,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    'miyapur',
    'Ruchiloka Café — Miyapur',
    'Miyapur',
    'Miyapur, Hyderabad',
    'Miyapur Branch, Hyderabad, Telangana',
    '+91 91216 78449',
    'ruchiloka.in@gmail.com',
    true,
    false,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("slug") DO NOTHING;

-- 3. Add Branch Linkage Columns (Safe Backfill -> Kukatpally)
ALTER TABLE "staff_members"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "staff_members" sm
SET "branch_id" = CASE
  WHEN EXISTS (SELECT 1 FROM "roles" r WHERE r."id" = sm."role_id" AND r."is_super_admin" = true) THEN NULL
  ELSE '00000000-0000-4000-8000-000000000101'
END
WHERE sm."branch_id" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "roles" r WHERE r."id" = sm."role_id" AND r."is_super_admin" = true);
CREATE INDEX IF NOT EXISTS "staff_members_branch_id_status_idx" ON "staff_members"("branch_id", "status");

ALTER TABLE "staff_invitations"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "staff_invitations" SET "branch_id" = '00000000-0000-4000-8000-000000000101' WHERE "branch_id" IS NULL;
CREATE INDEX IF NOT EXISTS "staff_invitations_branch_id_status_idx" ON "staff_invitations"("branch_id", "status");

ALTER TABLE "inventory_categories"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID
  REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_categories_branch_id_is_active_idx" ON "inventory_categories"("branch_id", "is_active");

-- Rename "Non-Food" category label -> "Cleaning & Housekeeping" safely without losing product links
UPDATE "inventory_categories"
SET "name" = 'Cleaning & Housekeeping',
    "description" = 'Lizol, floor cleaners, cleaning liquids, garbage bags, dishwashing products, cleaning cloths, tissues, and hygiene supplies.',
    "updated_at" = CURRENT_TIMESTAMP
WHERE "slug" = 'non-food' OR "name" ILIKE 'Non-Food';

ALTER TABLE "inventory_suppliers"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_suppliers_branch_id_is_active_name_idx" ON "inventory_suppliers"("branch_id", "is_active", "name");

ALTER TABLE "inventory_products"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_products" DROP CONSTRAINT IF EXISTS "inventory_products_sku_key";
DROP INDEX IF EXISTS "inventory_products_sku_key";
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_products_branch_id_sku_key" ON "inventory_products"("branch_id", "sku");
CREATE INDEX IF NOT EXISTS "inventory_products_branch_id_is_active_name_idx" ON "inventory_products"("branch_id", "is_active", "name");

ALTER TABLE "inventory_batches"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_batches_branch_id_product_id_expiry_date_idx" ON "inventory_batches"("branch_id", "product_id", "expiry_date");

ALTER TABLE "inventory_purchases"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_purchases_branch_id_status_purchase_date_idx" ON "inventory_purchases"("branch_id", "status", "purchase_date");

ALTER TABLE "inventory_uploads"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_uploads_branch_id_status_created_at_idx" ON "inventory_uploads"("branch_id", "status", "created_at");

ALTER TABLE "inventory_stock_movements"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_stock_movements_branch_id_created_at_idx" ON "inventory_stock_movements"("branch_id", "created_at");

ALTER TABLE "inventory_alerts"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000101'
  REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "inventory_alerts_branch_id_status_created_at_idx" ON "inventory_alerts"("branch_id", "status", "created_at");

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "branch_id" UUID REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN IF NOT EXISTS "branch_name" TEXT,
  ADD COLUMN IF NOT EXISTS "before_json" JSONB,
  ADD COLUMN IF NOT EXISTS "after_json" JSONB;
CREATE INDEX IF NOT EXISTS "audit_logs_branch_id_created_at_idx" ON "audit_logs"("branch_id", "created_at");

-- 4. Gallery Categories & Multi-Category Relationships
CREATE TABLE IF NOT EXISTS "gallery_categories" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gallery_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "gallery_categories_slug_key" UNIQUE ("slug")
);

CREATE INDEX IF NOT EXISTS "gallery_categories_is_active_display_order_idx" ON "gallery_categories"("is_active", "display_order");

CREATE TABLE IF NOT EXISTS "gallery_photo_categories" (
  "photo_id" UUID NOT NULL REFERENCES "gallery_photos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "category_id" UUID NOT NULL REFERENCES "gallery_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gallery_photo_categories_pkey" PRIMARY KEY ("photo_id", "category_id")
);

CREATE INDEX IF NOT EXISTS "gallery_photo_categories_category_id_idx" ON "gallery_photo_categories"("category_id");

INSERT INTO "gallery_categories" ("slug", "name", "description", "display_order", "is_active")
VALUES
  ('cafe-ambience', 'Café Ambience', 'Warm courtyard seating, brass accents, and Ruchiloka hospitality.', 1, true),
  ('outdoor-seating', 'Outdoor Seating', 'Fresh open-air tables and lush green corners.', 2, true),
  ('breakfast', 'Morning Tiffins', 'Idli, dosa, vada, and traditional morning breakfast platters.', 3, true),
  ('food', 'Food & Beverages', 'Filter coffee, teas, artisanal pizzas, pastas, and cafe plates.', 4, true),
  ('milkshakes', 'Milkshakes & Drinks', 'Signature shakes, cold brews, and chilled specialties.', 5, true),
  ('evening-experience', 'Evening Experience', 'Dusk ambience, games, and evening bites.', 6, true),
  ('cafe-exterior', 'Café Exterior', 'Storefront signage, entrance, and Vivekananda Nagar street view.', 7, true),
  ('community-activities', 'Workshops & Celebrations', 'Workshops, community gatherings, events, and special moments.', 8, true)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "gallery_photo_categories" ("photo_id", "category_id")
SELECT gp."id", gc."id"
FROM "gallery_photos" gp
JOIN "gallery_categories" gc ON gc."slug" = gp."category_slug"
ON CONFLICT DO NOTHING;

-- 5. Workshops, Registrations, Passes & Notification Logs
CREATE TABLE IF NOT EXISTS "workshops" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "branch_id" UUID REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "short_description" TEXT NOT NULL,
  "full_description" TEXT NOT NULL,
  "banner_image_url" TEXT,
  "workshop_date" TEXT NOT NULL,
  "start_time" TEXT NOT NULL,
  "end_time" TEXT NOT NULL,
  "venue" TEXT NOT NULL,
  "fee_inr" DECIMAL(10, 2) NOT NULL DEFAULT 0,
  "capacity" INTEGER NOT NULL DEFAULT 25,
  "reserve_pending_seats" BOOLEAN NOT NULL DEFAULT false,
  "registration_deadline" TIMESTAMP(3),
  "terms_and_conditions" TEXT,
  "google_form_url" TEXT,
  "google_sheet_id" TEXT,
  "is_featured" BOOLEAN NOT NULL DEFAULT false,
  "status" "WorkshopStatus" NOT NULL DEFAULT 'DRAFT',
  "created_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workshops_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workshops_slug_key" UNIQUE ("slug")
);

CREATE INDEX IF NOT EXISTS "workshops_status_workshop_date_idx" ON "workshops"("status", "workshop_date");
CREATE INDEX IF NOT EXISTS "workshops_branch_id_status_idx" ON "workshops"("branch_id", "status");

CREATE TABLE IF NOT EXISTS "workshop_registrations" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workshop_id" UUID NOT NULL REFERENCES "workshops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "branch_id" UUID REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "customer_name" TEXT NOT NULL,
  "customer_email" TEXT NOT NULL,
  "customer_phone" TEXT NOT NULL,
  "google_form_response_id" TEXT,
  "source" "WorkshopRegistrationSource" NOT NULL DEFAULT 'MANUAL',
  "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payment_method" TEXT,
  "payment_reference" TEXT,
  "payment_proof_storage_key" TEXT,
  "payment_proof_url" TEXT,
  "payment_proof_mime" TEXT,
  "review_status" "WorkshopReviewStatus" NOT NULL DEFAULT 'PENDING',
  "reviewed_by_id" UUID,
  "reviewed_by_name" TEXT,
  "reviewed_at" TIMESTAMP(3),
  "rejection_reason" TEXT,
  "notes" TEXT,
  "raw_payload_json" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workshop_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workshop_registrations_workshop_id_google_form_response_id_key" UNIQUE ("workshop_id", "google_form_response_id")
);

CREATE INDEX IF NOT EXISTS "workshop_registrations_workshop_id_review_status_created_at_idx" ON "workshop_registrations"("workshop_id", "review_status", "created_at");
CREATE INDEX IF NOT EXISTS "workshop_registrations_branch_id_review_status_idx" ON "workshop_registrations"("branch_id", "review_status");

CREATE TABLE IF NOT EXISTS "workshop_passes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "registration_id" UUID NOT NULL REFERENCES "workshop_registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "workshop_id" UUID NOT NULL REFERENCES "workshops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "branch_id" UUID REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "pass_code" TEXT NOT NULL,
  "verification_token" TEXT NOT NULL,
  "status" "WorkshopPassStatus" NOT NULL DEFAULT 'ACTIVE',
  "revoked_reason" TEXT,
  "revoked_at" TIMESTAMP(3),
  "issued_by_id" UUID,
  "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "email_status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "email_sent_at" TIMESTAMP(3),
  "email_error" TEXT,
  "whatsapp_status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "whatsapp_sent_at" TIMESTAMP(3),
  "whatsapp_error" TEXT,
  CONSTRAINT "workshop_passes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workshop_passes_registration_id_key" UNIQUE ("registration_id"),
  CONSTRAINT "workshop_passes_pass_code_key" UNIQUE ("pass_code"),
  CONSTRAINT "workshop_passes_verification_token_key" UNIQUE ("verification_token")
);

CREATE INDEX IF NOT EXISTS "workshop_passes_workshop_id_status_idx" ON "workshop_passes"("workshop_id", "status");

CREATE TABLE IF NOT EXISTS "workshop_notification_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "pass_id" UUID NOT NULL REFERENCES "workshop_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "channel" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" "NotificationDeliveryStatus" NOT NULL,
  "provider" TEXT NOT NULL,
  "provider_message_id" TEXT,
  "error_message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workshop_notification_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "workshop_notification_logs_pass_id_created_at_idx" ON "workshop_notification_logs"("pass_id", "created_at");

-- 6. Strict Multi-Branch PostgreSQL Row-Level Security (RLS) Functions & Policies
CREATE OR REPLACE FUNCTION "app_current_branch_id"() RETURNS UUID AS $$
DECLARE
  v TEXT;
BEGIN
  v := NULLIF(current_setting('app.branch_id', true), '');
  IF v IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN v::uuid;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION "app_branch_matches"(row_branch_id UUID) RETURNS BOOLEAN AS $$
  SELECT
    app_rls_bypass()
    OR app_is_super_admin()
    OR (
      row_branch_id IS NOT NULL
      AND app_current_branch_id() IS NOT NULL
      AND row_branch_id = app_current_branch_id()
    );
$$ LANGUAGE sql STABLE;

ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "branches_select_policy" ON "branches";
DROP POLICY IF EXISTS "branches_mutate_policy" ON "branches";
CREATE POLICY "branches_select_policy" ON "branches" FOR SELECT
  USING (app_rls_bypass() OR app_is_super_admin() OR "id" = app_current_branch_id());
CREATE POLICY "branches_mutate_policy" ON "branches" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin() OR app_has_permission('branches.manage'))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR app_has_permission('branches.manage'));

-- Replace inventory & staff policies with strict branch isolation
DROP POLICY IF EXISTS "staff_members_select_policy" ON "staff_members";
DROP POLICY IF EXISTS "staff_members_insert_policy" ON "staff_members";
DROP POLICY IF EXISTS "staff_members_update_policy" ON "staff_members";
CREATE POLICY "staff_members_select_policy" ON "staff_members" FOR SELECT
  USING (
    "user_id" = app_current_user_id()
    OR app_rls_bypass()
    OR app_is_super_admin()
    OR (
      ("branch_id" IS NOT NULL AND "branch_id" = app_current_branch_id())
      AND (app_has_permission('staff.view') OR app_has_permission('staff.edit') OR app_has_permission('staff.suspend') OR app_has_permission('staff.invite'))
    )
  );
CREATE POLICY "staff_members_insert_policy" ON "staff_members" FOR INSERT
  WITH CHECK (
    app_rls_bypass()
    OR app_is_super_admin()
    OR (app_has_permission('staff.invite') AND "branch_id" = app_current_branch_id())
  );
CREATE POLICY "staff_members_update_policy" ON "staff_members" FOR UPDATE
  USING (
    app_rls_bypass()
    OR app_is_super_admin()
    OR ((app_has_permission('staff.edit') OR app_has_permission('staff.suspend')) AND "branch_id" = app_current_branch_id())
  )
  WITH CHECK (
    app_rls_bypass()
    OR app_is_super_admin()
    OR ((app_has_permission('staff.edit') OR app_has_permission('staff.suspend')) AND "branch_id" = app_current_branch_id())
  );

DROP POLICY IF EXISTS "staff_invitations_select_policy" ON "staff_invitations";
DROP POLICY IF EXISTS "staff_invitations_insert_policy" ON "staff_invitations";
DROP POLICY IF EXISTS "staff_invitations_update_policy" ON "staff_invitations";
CREATE POLICY "staff_invitations_select_policy" ON "staff_invitations" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_is_super_admin()
    OR (("branch_id" = app_current_branch_id()) AND (app_has_permission('staff.view') OR app_has_permission('staff.invite')))
  );
CREATE POLICY "staff_invitations_insert_policy" ON "staff_invitations" FOR INSERT
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('staff.invite') AND "branch_id" = app_current_branch_id()));
CREATE POLICY "staff_invitations_update_policy" ON "staff_invitations" FOR UPDATE
  USING (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('staff.invite') AND "branch_id" = app_current_branch_id()))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('staff.invite') AND "branch_id" = app_current_branch_id()));

DROP POLICY IF EXISTS "inv_categories_select" ON "inventory_categories";
DROP POLICY IF EXISTS "inv_categories_mutate" ON "inventory_categories";
CREATE POLICY "inv_categories_select" ON "inventory_categories" FOR SELECT
  USING (
    (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.reports.view'))
    AND ("branch_id" IS NULL OR app_branch_matches("branch_id"))
  );
CREATE POLICY "inv_categories_mutate" ON "inventory_categories" FOR ALL
  USING ((app_has_permission('inventory.create') OR app_has_permission('inventory.edit')) AND ("branch_id" IS NULL AND app_is_super_admin() OR app_branch_matches("branch_id")))
  WITH CHECK ((app_has_permission('inventory.create') OR app_has_permission('inventory.edit')) AND ("branch_id" IS NULL AND app_is_super_admin() OR app_branch_matches("branch_id")));

DROP POLICY IF EXISTS "inv_suppliers_select" ON "inventory_suppliers";
DROP POLICY IF EXISTS "inv_suppliers_mutate" ON "inventory_suppliers";
CREATE POLICY "inv_suppliers_select" ON "inventory_suppliers" FOR SELECT
  USING (
    (app_has_permission('inventory.suppliers.view') OR app_has_permission('inventory.suppliers.manage') OR app_has_permission('inventory.view') OR app_has_permission('inventory.purchases.manage'))
    AND app_branch_matches("branch_id")
  );
CREATE POLICY "inv_suppliers_mutate" ON "inventory_suppliers" FOR ALL
  USING (app_has_permission('inventory.suppliers.manage') AND app_branch_matches("branch_id"))
  WITH CHECK (app_has_permission('inventory.suppliers.manage') AND app_branch_matches("branch_id"));

DROP POLICY IF EXISTS "inv_products_select" ON "inventory_products";
DROP POLICY IF EXISTS "inv_products_insert" ON "inventory_products";
DROP POLICY IF EXISTS "inv_products_update" ON "inventory_products";
CREATE POLICY "inv_products_select" ON "inventory_products" FOR SELECT
  USING (
    (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'))
    AND app_branch_matches("branch_id")
  );
CREATE POLICY "inv_products_insert" ON "inventory_products" FOR INSERT
  WITH CHECK (
    (app_has_permission('inventory.create') OR app_has_permission('inventory.upload.approve'))
    AND app_branch_matches("branch_id")
  );
CREATE POLICY "inv_products_update" ON "inventory_products" FOR UPDATE
  USING (
    (app_has_permission('inventory.edit') OR app_has_permission('inventory.archive') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'))
    AND app_branch_matches("branch_id")
  )
  WITH CHECK (
    (app_has_permission('inventory.edit') OR app_has_permission('inventory.archive') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'))
    AND app_branch_matches("branch_id")
  );

DROP POLICY IF EXISTS "inv_batches_select" ON "inventory_batches";
DROP POLICY IF EXISTS "inv_batches_mutate" ON "inventory_batches";
CREATE POLICY "inv_batches_select" ON "inventory_batches" FOR SELECT
  USING (
    (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'))
    AND app_branch_matches("branch_id")
  );
CREATE POLICY "inv_batches_mutate" ON "inventory_batches" FOR ALL
  USING ((app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage')) AND app_branch_matches("branch_id"))
  WITH CHECK ((app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage')) AND app_branch_matches("branch_id"));

DROP POLICY IF EXISTS "inv_purchases_select" ON "inventory_purchases";
DROP POLICY IF EXISTS "inv_purchases_mutate" ON "inventory_purchases";
CREATE POLICY "inv_purchases_select" ON "inventory_purchases" FOR SELECT
  USING ((app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view')) AND app_branch_matches("branch_id"));
CREATE POLICY "inv_purchases_mutate" ON "inventory_purchases" FOR ALL
  USING (app_has_permission('inventory.purchases.manage') AND app_branch_matches("branch_id"))
  WITH CHECK (app_has_permission('inventory.purchases.manage') AND app_branch_matches("branch_id"));

DROP POLICY IF EXISTS "inv_uploads_select" ON "inventory_uploads";
DROP POLICY IF EXISTS "inv_uploads_insert" ON "inventory_uploads";
DROP POLICY IF EXISTS "inv_uploads_update" ON "inventory_uploads";
CREATE POLICY "inv_uploads_select" ON "inventory_uploads" FOR SELECT
  USING ((app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.view') OR app_has_permission('inventory.reports.view')) AND app_branch_matches("branch_id"));
CREATE POLICY "inv_uploads_insert" ON "inventory_uploads" FOR INSERT
  WITH CHECK ((app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve')) AND app_branch_matches("branch_id"));
CREATE POLICY "inv_uploads_update" ON "inventory_uploads" FOR UPDATE
  USING ((app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.upload')) AND app_branch_matches("branch_id"))
  WITH CHECK ((app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.upload')) AND app_branch_matches("branch_id"));

DROP POLICY IF EXISTS "inv_movements_select" ON "inventory_stock_movements";
DROP POLICY IF EXISTS "inv_movements_insert" ON "inventory_stock_movements";
CREATE POLICY "inv_movements_select" ON "inventory_stock_movements" FOR SELECT
  USING ((app_has_permission('inventory.history.view') OR app_has_permission('inventory.view') OR app_has_permission('inventory.reports.view')) AND app_branch_matches("branch_id"));
CREATE POLICY "inv_movements_insert" ON "inventory_stock_movements" FOR INSERT
  WITH CHECK ((app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage')) AND app_branch_matches("branch_id"));

DROP POLICY IF EXISTS "inv_alerts_select" ON "inventory_alerts";
DROP POLICY IF EXISTS "inv_alerts_mutate" ON "inventory_alerts";
CREATE POLICY "inv_alerts_select" ON "inventory_alerts" FOR SELECT
  USING ((app_has_permission('inventory.view') OR app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.reports.view')) AND app_branch_matches("branch_id"));
CREATE POLICY "inv_alerts_mutate" ON "inventory_alerts" FOR ALL
  USING ((app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage')) AND app_branch_matches("branch_id"))
  WITH CHECK ((app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage')) AND app_branch_matches("branch_id"));

-- Workshop & Proof Privacy RLS
ALTER TABLE "workshops" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workshops" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workshops_select_policy" ON "workshops" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_is_super_admin()
    OR ("status" <> 'DRAFT' AND "branch_id" IS NULL)
    OR (app_has_permission('workshops.view') AND ("branch_id" IS NULL OR app_branch_matches("branch_id")))
  );
CREATE POLICY "workshops_mutate_policy" ON "workshops" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('workshops.manage') AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('workshops.manage') AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))));

ALTER TABLE "workshop_registrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workshop_registrations" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workshop_registrations_select_policy" ON "workshop_registrations" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_is_super_admin()
    OR ((app_has_permission('workshops.registrations.review') OR app_has_permission('workshops.passes.issue')) AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id")))
  );
CREATE POLICY "workshop_registrations_mutate_policy" ON "workshop_registrations" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin() OR ((app_has_permission('workshops.registrations.review') OR app_has_permission('workshops.passes.issue')) AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR ((app_has_permission('workshops.registrations.review') OR app_has_permission('workshops.passes.issue')) AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))));

ALTER TABLE "workshop_passes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workshop_passes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workshop_passes_select_policy" ON "workshop_passes" FOR SELECT
  USING (
    app_rls_bypass()
    OR app_is_super_admin()
    OR ((app_has_permission('workshops.passes.issue') OR app_has_permission('workshops.registrations.review')) AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id")))
  );
CREATE POLICY "workshop_passes_mutate_policy" ON "workshop_passes" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('workshops.passes.issue') AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR (app_has_permission('workshops.passes.issue') AND ("branch_id" IS NOT NULL AND app_branch_matches("branch_id"))));

ALTER TABLE "workshop_notification_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workshop_notification_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workshop_notif_select_policy" ON "workshop_notification_logs" FOR SELECT
  USING (app_rls_bypass() OR app_is_super_admin() OR app_has_permission('workshops.passes.issue'));
CREATE POLICY "workshop_notif_mutate_policy" ON "workshop_notification_logs" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin() OR app_has_permission('workshops.passes.issue'))
  WITH CHECK (app_rls_bypass() OR app_is_super_admin() OR app_has_permission('workshops.passes.issue'));
