-- CreateEnum
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "PermissionOverrideEffect" AS ENUM ('ALLOW', 'DENY');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('OPENING_STOCK', 'PURCHASE_RECEIVED', 'MANUAL_INCREASE', 'MANUAL_DECREASE', 'EXACT_CORRECTION', 'EXCEL_REPLACEMENT', 'EXCEL_ADDITION', 'WASTAGE', 'DAMAGE', 'EXPIRY', 'SALE_DEDUCTION', 'RETURN');

-- CreateEnum
CREATE TYPE "BulkUploadMode" AS ENUM ('REPLACEMENT', 'ADDITION');

-- CreateEnum
CREATE TYPE "BulkUploadStatus" AS ENUM ('PREVIEWED', 'CONFIRMED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockAlertType" AS ENUM ('LOW_STOCK', 'CRITICAL_STOCK', 'OUT_OF_STOCK', 'EXPIRING_SOON', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('ACTIVE', 'REVIEWED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('DRAFT', 'RECEIVED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'STAFF';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "last_login_at" TIMESTAMP(3),
ADD COLUMN     "password_reset_expires_at" TIMESTAMP(3),
ADD COLUMN     "password_reset_token_hash" TEXT;

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_super_admin" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "staff_members" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "department" TEXT,
    "notes" TEXT,
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "invited_by_id" UUID,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_permission_overrides" (
    "staff_member_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "effect" "PermissionOverrideEffect" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_permission_overrides_pkey" PRIMARY KEY ("staff_member_id","permission_id")
);

-- CreateTable
CREATE TABLE "staff_invitations" (
    "id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "department" TEXT,
    "notes" TEXT,
    "role_id" UUID NOT NULL,
    "custom_overrides_json" JSONB,
    "token_hash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "accepted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_categories" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_units" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "abbreviation" TEXT NOT NULL,
    "allow_decimal" BOOLEAN NOT NULL DEFAULT false,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_suppliers" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "gstin" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_products" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "barcode" TEXT,
    "description" TEXT,
    "image_url" TEXT,
    "category_id" UUID NOT NULL,
    "subcategory" TEXT,
    "product_type" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "company_name" TEXT NOT NULL,
    "brand_name" TEXT NOT NULL,
    "variant" TEXT,
    "manufacturer_ref" TEXT,
    "purchase_cost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "selling_price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "last_purchase_price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "average_purchase_cost" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tax_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "opening_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "current_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "minimum_stock" DECIMAL(12,3) NOT NULL DEFAULT 5,
    "critical_stock" DECIMAL(12,3) NOT NULL DEFAULT 2,
    "maximum_stock" DECIMAL(12,3),
    "reorder_quantity" DECIMAL(12,3) NOT NULL DEFAULT 10,
    "unit_id" UUID NOT NULL,
    "primary_supplier_id" UUID,
    "storage_location" TEXT,
    "track_batch_expiry" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "last_stock_updated_at" TIMESTAMP(3),
    "last_edited_by_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_batches" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "supplier_id" UUID,
    "purchase_id" UUID,
    "batch_number" TEXT,
    "invoice_number" TEXT,
    "purchase_date" TIMESTAMP(3),
    "manufacturing_date" TIMESTAMP(3),
    "expiry_date" TIMESTAMP(3),
    "quantity_received" DECIMAL(12,3) NOT NULL,
    "quantity_remaining" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_purchases" (
    "id" UUID NOT NULL,
    "purchase_number" TEXT NOT NULL,
    "supplier_id" UUID NOT NULL,
    "invoice_number" TEXT,
    "purchase_date" TIMESTAMP(3) NOT NULL,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "total_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "received_by_id" UUID,
    "received_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_purchase_items" (
    "id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(12,2) NOT NULL,
    "line_total" DECIMAL(12,2) NOT NULL,
    "batch_number" TEXT,
    "manufacturing_date" TIMESTAMP(3),
    "expiry_date" TIMESTAMP(3),

    CONSTRAINT "inventory_purchase_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_uploads" (
    "id" UUID NOT NULL,
    "upload_code" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "upload_mode" "BulkUploadMode" NOT NULL,
    "status" "BulkUploadStatus" NOT NULL DEFAULT 'PREVIEWED',
    "total_rows" INTEGER NOT NULL,
    "matched_rows" INTEGER NOT NULL,
    "unmatched_rows" INTEGER NOT NULL,
    "successful_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "stock_increases_count" INTEGER NOT NULL DEFAULT 0,
    "stock_decreases_count" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "confirmed_at" TIMESTAMP(3),
    "error_summary" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_upload_rows" (
    "id" UUID NOT NULL,
    "upload_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw_sku" TEXT,
    "raw_name" TEXT,
    "matched_product_id" UUID,
    "existing_quantity" DECIMAL(12,3),
    "uploaded_quantity" DECIMAL(12,3),
    "proposed_quantity" DECIMAL(12,3),
    "delta_quantity" DECIMAL(12,3),
    "match_status" TEXT NOT NULL,
    "validation_error" TEXT,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "raw_row_json" JSONB NOT NULL,

    CONSTRAINT "inventory_upload_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_stock_movements" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "movement_type" "StockMovementType" NOT NULL,
    "previous_quantity" DECIMAL(12,3) NOT NULL,
    "quantity_change" DECIMAL(12,3) NOT NULL,
    "final_quantity" DECIMAL(12,3) NOT NULL,
    "unit_cost_at_time" DECIMAL(12,2),
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "upload_id" UUID,
    "purchase_id" UUID,
    "employee_id" UUID NOT NULL,
    "employee_email" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_alerts" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "alert_type" "StockAlertType" NOT NULL,
    "threshold_value" DECIMAL(12,3),
    "current_quantity" DECIMAL(12,3) NOT NULL,
    "message" TEXT NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'ACTIVE',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'default',
    "default_minimum_stock" DECIMAL(12,3) NOT NULL DEFAULT 5,
    "default_critical_stock" DECIMAL(12,3) NOT NULL DEFAULT 2,
    "expiry_warning_days" INTEGER NOT NULL DEFAULT 14,
    "invitation_expiry_hours" INTEGER NOT NULL DEFAULT 48,
    "require_reason_for_manual_adjust" BOOLEAN NOT NULL DEFAULT true,
    "allow_waiter_view_stock_qty" BOOLEAN NOT NULL DEFAULT true,
    "enable_expiry_alerts" BOOLEAN NOT NULL DEFAULT true,
    "currency_code" TEXT NOT NULL DEFAULT 'INR',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_slug_key" ON "roles"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE UNIQUE INDEX "staff_members_user_id_key" ON "staff_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_members_email_key" ON "staff_members"("email");

-- CreateIndex
CREATE INDEX "staff_members_status_role_id_idx" ON "staff_members"("status", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_invitations_token_hash_key" ON "staff_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "staff_invitations_email_status_idx" ON "staff_invitations"("email", "status");

-- CreateIndex
CREATE INDEX "staff_invitations_expires_at_idx" ON "staff_invitations"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_categories_slug_key" ON "inventory_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_units_code_key" ON "inventory_units"("code");

-- CreateIndex
CREATE INDEX "inventory_suppliers_is_active_name_idx" ON "inventory_suppliers"("is_active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_products_sku_key" ON "inventory_products"("sku");

-- CreateIndex
CREATE INDEX "inventory_products_is_active_category_id_name_idx" ON "inventory_products"("is_active", "category_id", "name");

-- CreateIndex
CREATE INDEX "inventory_products_barcode_idx" ON "inventory_products"("barcode");

-- CreateIndex
CREATE INDEX "inventory_products_company_name_brand_name_idx" ON "inventory_products"("company_name", "brand_name");

-- CreateIndex
CREATE INDEX "inventory_batches_product_id_expiry_date_idx" ON "inventory_batches"("product_id", "expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_purchases_purchase_number_key" ON "inventory_purchases"("purchase_number");

-- CreateIndex
CREATE INDEX "inventory_purchases_status_purchase_date_idx" ON "inventory_purchases"("status", "purchase_date");

-- CreateIndex
CREATE INDEX "inventory_purchases_supplier_id_idx" ON "inventory_purchases"("supplier_id");

-- CreateIndex
CREATE INDEX "inventory_purchase_items_purchase_id_idx" ON "inventory_purchase_items"("purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_uploads_upload_code_key" ON "inventory_uploads"("upload_code");

-- CreateIndex
CREATE INDEX "inventory_uploads_status_created_at_idx" ON "inventory_uploads"("status", "created_at");

-- CreateIndex
CREATE INDEX "inventory_uploads_file_hash_idx" ON "inventory_uploads"("file_hash");

-- CreateIndex
CREATE INDEX "inventory_upload_rows_upload_id_row_number_idx" ON "inventory_upload_rows"("upload_id", "row_number");

-- CreateIndex
CREATE INDEX "inventory_stock_movements_product_id_created_at_idx" ON "inventory_stock_movements"("product_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_stock_movements_movement_type_created_at_idx" ON "inventory_stock_movements"("movement_type", "created_at");

-- CreateIndex
CREATE INDEX "inventory_stock_movements_created_at_idx" ON "inventory_stock_movements"("created_at");

-- CreateIndex
CREATE INDEX "inventory_alerts_status_alert_type_created_at_idx" ON "inventory_alerts"("status", "alert_type", "created_at");

-- CreateIndex
CREATE INDEX "inventory_alerts_product_id_status_idx" ON "inventory_alerts"("product_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_settings_key_key" ON "inventory_settings"("key");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_staff_member_id_fkey" FOREIGN KEY ("staff_member_id") REFERENCES "staff_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_permission_overrides" ADD CONSTRAINT "staff_permission_overrides_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_invitations" ADD CONSTRAINT "staff_invitations_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_invitations" ADD CONSTRAINT "staff_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_products" ADD CONSTRAINT "inventory_products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "inventory_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_products" ADD CONSTRAINT "inventory_products_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "inventory_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_products" ADD CONSTRAINT "inventory_products_primary_supplier_id_fkey" FOREIGN KEY ("primary_supplier_id") REFERENCES "inventory_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "inventory_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "inventory_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "inventory_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_purchase_items" ADD CONSTRAINT "inventory_purchase_items_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "inventory_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_purchase_items" ADD CONSTRAINT "inventory_purchase_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_uploads" ADD CONSTRAINT "inventory_uploads_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_uploads" ADD CONSTRAINT "inventory_uploads_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_upload_rows" ADD CONSTRAINT "inventory_upload_rows_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "inventory_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_upload_rows" ADD CONSTRAINT "inventory_upload_rows_matched_product_id_fkey" FOREIGN KEY ("matched_product_id") REFERENCES "inventory_products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_movements" ADD CONSTRAINT "inventory_stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_movements" ADD CONSTRAINT "inventory_stock_movements_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "inventory_uploads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_movements" ADD CONSTRAINT "inventory_stock_movements_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "inventory_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_stock_movements" ADD CONSTRAINT "inventory_stock_movements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_alerts" ADD CONSTRAINT "inventory_alerts_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================================================================
-- CHECK CONSTRAINTS (FIXED-POINT NON-NEGATIVE INVARIANTS)
-- ============================================================================
ALTER TABLE "inventory_products"
  ADD CONSTRAINT "chk_inventory_products_non_neg_qty" CHECK ("current_quantity" >= 0 AND "opening_quantity" >= 0 AND "minimum_stock" >= 0 AND "critical_stock" >= 0 AND "reorder_quantity" >= 0),
  ADD CONSTRAINT "chk_inventory_products_non_neg_money" CHECK ("purchase_cost" >= 0 AND "selling_price" >= 0 AND "last_purchase_price" >= 0 AND "average_purchase_cost" >= 0),
  ADD CONSTRAINT "chk_inventory_products_tax_range" CHECK ("tax_rate_percent" >= 0 AND "tax_rate_percent" <= 100);

ALTER TABLE "inventory_batches"
  ADD CONSTRAINT "chk_inventory_batches_non_neg" CHECK ("quantity_received" >= 0 AND "quantity_remaining" >= 0 AND "unit_cost" >= 0);

ALTER TABLE "inventory_purchase_items"
  ADD CONSTRAINT "chk_inventory_purchase_items_pos" CHECK ("quantity" > 0 AND "unit_cost" >= 0 AND "line_total" >= 0);

ALTER TABLE "inventory_stock_movements"
  ADD CONSTRAINT "chk_inventory_movements_non_neg" CHECK ("previous_quantity" >= 0 AND "final_quantity" >= 0);

-- ============================================================================
-- IMMUTABLE STOCK MOVEMENT LEDGER TRIGGER
-- ============================================================================
CREATE OR REPLACE FUNCTION prevent_stock_movement_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Stock movement ledger records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_immutable_stock_movements"
BEFORE UPDATE OR DELETE ON "inventory_stock_movements"
FOR EACH ROW EXECUTE FUNCTION prevent_stock_movement_mutation();

-- ============================================================================
-- LAST SUPER-ADMIN OWNER PROTECTION TRIGGER
-- ============================================================================
CREATE OR REPLACE FUNCTION prevent_last_owner_removal()
RETURNS TRIGGER AS $$
DECLARE
  old_is_super BOOLEAN := false;
  new_is_super BOOLEAN := false;
  remaining_active_owners INTEGER := 0;
BEGIN
  SELECT is_super_admin INTO old_is_super FROM roles WHERE id = OLD.role_id;

  IF TG_OP = 'UPDATE' THEN
    SELECT is_super_admin INTO new_is_super FROM roles WHERE id = NEW.role_id;
    IF old_is_super AND (NOT new_is_super OR NEW.status <> 'ACTIVE') THEN
      SELECT COUNT(*) INTO remaining_active_owners
      FROM staff_members sm
      JOIN roles r ON r.id = sm.role_id
      WHERE r.is_super_admin = true AND sm.status = 'ACTIVE' AND sm.id <> OLD.id;

      IF remaining_active_owners < 1 THEN
        RAISE EXCEPTION 'Cannot demote, suspend, or revoke the last active Super Admin owner.';
      END IF;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF old_is_super AND OLD.status = 'ACTIVE' THEN
      SELECT COUNT(*) INTO remaining_active_owners
      FROM staff_members sm
      JOIN roles r ON r.id = sm.role_id
      WHERE r.is_super_admin = true AND sm.status = 'ACTIVE' AND sm.id <> OLD.id;

      IF remaining_active_owners < 1 THEN
        RAISE EXCEPTION 'Cannot delete the last active Super Admin owner.';
      END IF;
    END IF;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_protect_last_owner"
BEFORE UPDATE OR DELETE ON "staff_members"
FOR EACH ROW EXECUTE FUNCTION prevent_last_owner_removal();

-- ============================================================================
-- POSTGRESQL ROW LEVEL SECURITY (RLS) HELPER FUNCTIONS
-- ============================================================================
CREATE OR REPLACE FUNCTION app_rls_bypass()
RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.rls_bypass', true), 'false') = 'true';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_super_admin()
RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.is_super_admin', true), 'false') = 'true';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_has_permission(perm_key TEXT)
RETURNS BOOLEAN AS $$
  SELECT
    app_rls_bypass()
    OR app_is_super_admin()
    OR (
      perm_key = ANY(string_to_array(COALESCE(current_setting('app.permissions', true), ''), ','))
    );
$$ LANGUAGE sql STABLE;

-- ============================================================================
-- ENABLE & FORCE ROW LEVEL SECURITY ON RBAC & INVENTORY TABLES
-- ============================================================================
ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "roles" FORCE ROW LEVEL SECURITY;
ALTER TABLE "permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "permissions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "role_permissions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "staff_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_members" FORCE ROW LEVEL SECURITY;
ALTER TABLE "staff_permission_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_permission_overrides" FORCE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_invitations" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_categories" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_units" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_units" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_suppliers" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_products" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_batches" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchases" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchase_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchase_items" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_uploads" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_uploads" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_upload_rows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_upload_rows" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_stock_movements" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_alerts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_alerts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_settings" FORCE ROW LEVEL SECURITY;

-- Policies: RBAC Tables
CREATE POLICY "roles_select_policy" ON "roles" FOR SELECT
  USING (app_has_permission('roles.view') OR app_has_permission('roles.manage') OR app_has_permission('staff.view') OR app_has_permission('staff.invite'));
CREATE POLICY "roles_mutate_policy" ON "roles" FOR ALL
  USING (app_has_permission('roles.manage'))
  WITH CHECK (app_has_permission('roles.manage'));

CREATE POLICY "permissions_select_policy" ON "permissions" FOR SELECT
  USING (app_has_permission('roles.view') OR app_has_permission('roles.manage') OR app_has_permission('staff.view') OR app_has_permission('staff.invite'));
CREATE POLICY "permissions_mutate_policy" ON "permissions" FOR ALL
  USING (app_rls_bypass() OR app_is_super_admin())
  WITH CHECK (app_rls_bypass() OR app_is_super_admin());

CREATE POLICY "role_permissions_select_policy" ON "role_permissions" FOR SELECT
  USING (app_has_permission('roles.view') OR app_has_permission('roles.manage') OR app_has_permission('staff.view') OR app_has_permission('staff.invite'));
CREATE POLICY "role_permissions_mutate_policy" ON "role_permissions" FOR ALL
  USING (app_has_permission('roles.manage'))
  WITH CHECK (app_has_permission('roles.manage'));

CREATE POLICY "staff_members_select_policy" ON "staff_members" FOR SELECT
  USING (user_id = app_current_user_id() OR app_has_permission('staff.view') OR app_has_permission('staff.edit') OR app_has_permission('staff.suspend') OR app_has_permission('staff.invite'));
CREATE POLICY "staff_members_insert_policy" ON "staff_members" FOR INSERT
  WITH CHECK (app_rls_bypass() OR app_has_permission('staff.invite'));
CREATE POLICY "staff_members_update_policy" ON "staff_members" FOR UPDATE
  USING (app_rls_bypass() OR app_has_permission('staff.edit') OR app_has_permission('staff.suspend'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('staff.edit') OR app_has_permission('staff.suspend'));
CREATE POLICY "staff_members_delete_policy" ON "staff_members" FOR DELETE
  USING (app_is_super_admin() OR app_rls_bypass());

CREATE POLICY "staff_overrides_select_policy" ON "staff_permission_overrides" FOR SELECT
  USING (app_has_permission('staff.view') OR app_has_permission('staff.edit') OR app_has_permission('staff.invite'));
CREATE POLICY "staff_overrides_mutate_policy" ON "staff_permission_overrides" FOR ALL
  USING (app_rls_bypass() OR app_has_permission('staff.edit') OR app_has_permission('staff.invite'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('staff.edit') OR app_has_permission('staff.invite'));

CREATE POLICY "staff_invitations_select_policy" ON "staff_invitations" FOR SELECT
  USING (app_rls_bypass() OR app_has_permission('staff.view') OR app_has_permission('staff.invite'));
CREATE POLICY "staff_invitations_insert_policy" ON "staff_invitations" FOR INSERT
  WITH CHECK (app_rls_bypass() OR app_has_permission('staff.invite'));
CREATE POLICY "staff_invitations_update_policy" ON "staff_invitations" FOR UPDATE
  USING (app_rls_bypass() OR app_has_permission('staff.invite'))
  WITH CHECK (app_rls_bypass() OR app_has_permission('staff.invite'));

-- Policies: Inventory Reference & Product Tables
CREATE POLICY "inv_categories_select" ON "inventory_categories" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_categories_mutate" ON "inventory_categories" FOR ALL
  USING (app_has_permission('inventory.create') OR app_has_permission('inventory.edit'))
  WITH CHECK (app_has_permission('inventory.create') OR app_has_permission('inventory.edit'));

CREATE POLICY "inv_units_select" ON "inventory_units" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_units_mutate" ON "inventory_units" FOR ALL
  USING (app_has_permission('inventory.create') OR app_has_permission('settings.manage'))
  WITH CHECK (app_has_permission('inventory.create') OR app_has_permission('settings.manage'));

CREATE POLICY "inv_suppliers_select" ON "inventory_suppliers" FOR SELECT
  USING (app_has_permission('inventory.suppliers.view') OR app_has_permission('inventory.suppliers.manage') OR app_has_permission('inventory.view') OR app_has_permission('inventory.purchases.manage'));
CREATE POLICY "inv_suppliers_mutate" ON "inventory_suppliers" FOR ALL
  USING (app_has_permission('inventory.suppliers.manage'))
  WITH CHECK (app_has_permission('inventory.suppliers.manage'));

CREATE POLICY "inv_products_select" ON "inventory_products" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_products_insert" ON "inventory_products" FOR INSERT
  WITH CHECK (app_has_permission('inventory.create') OR app_has_permission('inventory.upload.approve'));
CREATE POLICY "inv_products_update" ON "inventory_products" FOR UPDATE
  USING (app_has_permission('inventory.edit') OR app_has_permission('inventory.archive') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.edit') OR app_has_permission('inventory.archive') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_batches_select" ON "inventory_batches" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_batches_mutate" ON "inventory_batches" FOR ALL
  USING (app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_purchases_select" ON "inventory_purchases" FOR SELECT
  USING (app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_purchases_mutate" ON "inventory_purchases" FOR ALL
  USING (app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_purchase_items_select" ON "inventory_purchase_items" FOR SELECT
  USING (app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_purchase_items_mutate" ON "inventory_purchase_items" FOR ALL
  USING (app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_uploads_select" ON "inventory_uploads" FOR SELECT
  USING (app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.view') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_uploads_insert" ON "inventory_uploads" FOR INSERT
  WITH CHECK (app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve'));
CREATE POLICY "inv_uploads_update" ON "inventory_uploads" FOR UPDATE
  USING (app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.upload'))
  WITH CHECK (app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.upload'));

CREATE POLICY "inv_upload_rows_select" ON "inventory_upload_rows" FOR SELECT
  USING (app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_upload_rows_mutate" ON "inventory_upload_rows" FOR ALL
  USING (app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve'))
  WITH CHECK (app_has_permission('inventory.upload') OR app_has_permission('inventory.upload.approve'));

CREATE POLICY "inv_movements_select" ON "inventory_stock_movements" FOR SELECT
  USING (app_has_permission('inventory.history.view') OR app_has_permission('inventory.view') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_movements_insert" ON "inventory_stock_movements" FOR INSERT
  WITH CHECK (app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_alerts_select" ON "inventory_alerts" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.reports.view'));
CREATE POLICY "inv_alerts_mutate" ON "inventory_alerts" FOR ALL
  USING (app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.alerts.review') OR app_has_permission('inventory.adjust') OR app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('inventory.upload.approve') OR app_has_permission('inventory.purchases.manage'));

CREATE POLICY "inv_settings_select" ON "inventory_settings" FOR SELECT
  USING (app_has_permission('settings.view') OR app_has_permission('inventory.view') OR app_has_permission('staff.invite'));
CREATE POLICY "inv_settings_mutate" ON "inventory_settings" FOR ALL
  USING (app_has_permission('settings.manage'))
  WITH CHECK (app_has_permission('settings.manage'));
