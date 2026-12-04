-- ============================================================================
-- RUCHILOKA SIMPLE CAFÉ INVENTORY UPGRADE (V2)
-- Hierarchical Categories, Sequential Product Numbers, Partial Purchase Receipts,
-- Custom Stock Reasons, Ambiguous Bulk Row Tracking, Movement Name Snapshots & RLS
-- ============================================================================

-- 1. Expand PurchaseStatus enum safely
ALTER TYPE "PurchaseStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';
ALTER TYPE "PurchaseStatus" ADD VALUE IF NOT EXISTS 'ORDERED';
ALTER TYPE "PurchaseStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_RECEIVED';

-- 2. Hierarchical Categories (Food & Beverages / Non-Food + Subcategories + Archival)
ALTER TABLE "inventory_categories"
  ADD COLUMN IF NOT EXISTS "parent_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "group_kind" TEXT NOT NULL DEFAULT 'CUSTOM',
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "is_system" BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_categories_parent_id_fkey'
  ) THEN
    ALTER TABLE "inventory_categories"
      ADD CONSTRAINT "inventory_categories_parent_id_fkey"
      FOREIGN KEY ("parent_id") REFERENCES "inventory_categories"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "inventory_categories_parent_id_is_active_display_order_idx"
  ON "inventory_categories"("parent_id", "is_active", "display_order");

-- Update categories RLS to also permit settings.manage (for category rename/archive)
DROP POLICY IF EXISTS "inv_categories_mutate" ON "inventory_categories";
CREATE POLICY "inv_categories_mutate" ON "inventory_categories" FOR ALL
  USING (app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('settings.manage'))
  WITH CHECK (app_has_permission('inventory.create') OR app_has_permission('inventory.edit') OR app_has_permission('settings.manage'));

-- 3. Inventory Products: Concurrency-safe Sequential Numeric ID (product_number), Subcategory FK & Restock Target
CREATE SEQUENCE IF NOT EXISTS "inventory_products_product_number_seq" AS INTEGER START WITH 1 INCREMENT BY 1;

ALTER TABLE "inventory_products"
  ADD COLUMN IF NOT EXISTS "product_number" INTEGER,
  ADD COLUMN IF NOT EXISTS "subcategory_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "restock_target" DECIMAL(12,3) NULL;

ALTER TABLE "inventory_products"
  ALTER COLUMN "brand_name" SET DEFAULT '';

UPDATE "inventory_products"
SET "product_number" = nextval('"inventory_products_product_number_seq"')
WHERE "product_number" IS NULL;

ALTER TABLE "inventory_products"
  ALTER COLUMN "product_number" SET NOT NULL,
  ALTER COLUMN "product_number" SET DEFAULT nextval('"inventory_products_product_number_seq"');

ALTER SEQUENCE "inventory_products_product_number_seq" OWNED BY "inventory_products"."product_number";

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_products_product_number_key"
  ON "inventory_products"("product_number");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_products_subcategory_id_fkey'
  ) THEN
    ALTER TABLE "inventory_products"
      ADD CONSTRAINT "inventory_products_subcategory_id_fkey"
      FOREIGN KEY ("subcategory_id") REFERENCES "inventory_categories"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "inventory_products_is_active_subcategory_id_idx"
  ON "inventory_products"("is_active", "subcategory_id");

-- 4. Inventory Purchases & Partial Receiving Support
ALTER TABLE "inventory_purchases"
  ALTER COLUMN "supplier_id" DROP NOT NULL;

ALTER TABLE "inventory_purchases"
  DROP CONSTRAINT IF EXISTS "inventory_purchases_supplier_id_fkey";

ALTER TABLE "inventory_purchases"
  ADD CONSTRAINT "inventory_purchases_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "inventory_suppliers"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "inventory_purchases"
  ADD COLUMN IF NOT EXISTS "purchase_title" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "confirmed_by_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMP(3) NULL,
  ADD COLUMN IF NOT EXISTS "ordered_by_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "ordered_at" TIMESTAMP(3) NULL,
  ADD COLUMN IF NOT EXISTS "cancelled_by_id" UUID NULL,
  ADD COLUMN IF NOT EXISTS "cancelled_at" TIMESTAMP(3) NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_purchases_confirmed_by_id_fkey') THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_confirmed_by_id_fkey"
      FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_purchases_ordered_by_id_fkey') THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_ordered_by_id_fkey"
      FOREIGN KEY ("ordered_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_purchases_cancelled_by_id_fkey') THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_cancelled_by_id_fkey"
      FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "inventory_purchase_items"
  ADD COLUMN IF NOT EXISTS "received_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "rejected_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "notes" TEXT NULL;

CREATE TABLE IF NOT EXISTS "inventory_purchase_receipts" (
  "id" UUID NOT NULL,
  "purchase_id" UUID NOT NULL,
  "receipt_number" TEXT NOT NULL,
  "idempotency_key" TEXT NULL,
  "notes" TEXT NULL,
  "received_by_id" UUID NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_purchase_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_purchase_receipts_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "inventory_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inventory_purchase_receipts_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_purchase_receipts_receipt_number_key"
  ON "inventory_purchase_receipts"("receipt_number");
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_purchase_receipts_idempotency_key_key"
  ON "inventory_purchase_receipts"("idempotency_key");
CREATE INDEX IF NOT EXISTS "inventory_purchase_receipts_purchase_id_received_at_idx"
  ON "inventory_purchase_receipts"("purchase_id", "received_at");

CREATE TABLE IF NOT EXISTS "inventory_purchase_receipt_items" (
  "id" UUID NOT NULL,
  "receipt_id" UUID NOT NULL,
  "purchase_item_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "quantity_received" DECIMAL(12,3) NOT NULL,
  "quantity_rejected" DECIMAL(12,3) NOT NULL DEFAULT 0,
  "rejection_reason" TEXT NULL,
  "unit_cost" DECIMAL(12,2) NULL,
  CONSTRAINT "inventory_purchase_receipt_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_purchase_receipt_items_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "inventory_purchase_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inventory_purchase_receipt_items_purchase_item_id_fkey" FOREIGN KEY ("purchase_item_id") REFERENCES "inventory_purchase_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inventory_purchase_receipt_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "inventory_purchase_receipt_items_receipt_id_idx"
  ON "inventory_purchase_receipt_items"("receipt_id");
CREATE INDEX IF NOT EXISTS "inventory_purchase_receipt_items_purchase_item_id_idx"
  ON "inventory_purchase_receipt_items"("purchase_item_id");

-- 5. Adjustment Reasons (10 Mandatory System + Owner Custom Reasons)
CREATE TABLE IF NOT EXISTS "inventory_adjustment_reasons" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "description" TEXT NULL,
  "default_direction" TEXT NOT NULL DEFAULT 'ANY',
  "requires_explanation" BOOLEAN NOT NULL DEFAULT false,
  "is_system" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_adjustment_reasons_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_adjustment_reasons_code_key"
  ON "inventory_adjustment_reasons"("code");
CREATE INDEX IF NOT EXISTS "inventory_adjustment_reasons_is_active_display_order_idx"
  ON "inventory_adjustment_reasons"("is_active", "display_order");

-- 6. Bulk Upload Company/Category/Ambiguous Candidates + Immutable Movement Name Snapshots
ALTER TABLE "inventory_upload_rows"
  ADD COLUMN IF NOT EXISTS "raw_company" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "raw_category" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "raw_subcategory" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "candidate_ids_json" JSONB NULL;

ALTER TABLE "inventory_stock_movements"
  ADD COLUMN IF NOT EXISTS "product_name_snapshot" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "company_name_snapshot" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "product_number_snapshot" INTEGER NULL;

-- 7. Enforce Row-Level Security on new tables
ALTER TABLE "inventory_purchase_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchase_receipts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchase_receipt_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_purchase_receipt_items" FORCE ROW LEVEL SECURITY;
ALTER TABLE "inventory_adjustment_reasons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_adjustment_reasons" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inv_purchase_receipts_select" ON "inventory_purchase_receipts";
CREATE POLICY "inv_purchase_receipts_select" ON "inventory_purchase_receipts" FOR SELECT
  USING (app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
DROP POLICY IF EXISTS "inv_purchase_receipts_mutate" ON "inventory_purchase_receipts";
CREATE POLICY "inv_purchase_receipts_mutate" ON "inventory_purchase_receipts" FOR ALL
  USING (app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.purchases.manage'));

DROP POLICY IF EXISTS "inv_purchase_receipt_items_select" ON "inventory_purchase_receipt_items";
CREATE POLICY "inv_purchase_receipt_items_select" ON "inventory_purchase_receipt_items" FOR SELECT
  USING (app_has_permission('inventory.purchases.manage') OR app_has_permission('inventory.reports.view'));
DROP POLICY IF EXISTS "inv_purchase_receipt_items_mutate" ON "inventory_purchase_receipt_items";
CREATE POLICY "inv_purchase_receipt_items_mutate" ON "inventory_purchase_receipt_items" FOR ALL
  USING (app_has_permission('inventory.purchases.manage'))
  WITH CHECK (app_has_permission('inventory.purchases.manage'));

DROP POLICY IF EXISTS "inv_reasons_select" ON "inventory_adjustment_reasons";
CREATE POLICY "inv_reasons_select" ON "inventory_adjustment_reasons" FOR SELECT
  USING (app_has_permission('inventory.view') OR app_has_permission('inventory.adjust') OR app_has_permission('settings.view') OR app_has_permission('settings.manage'));
DROP POLICY IF EXISTS "inv_reasons_mutate" ON "inventory_adjustment_reasons";
CREATE POLICY "inv_reasons_mutate" ON "inventory_adjustment_reasons" FOR ALL
  USING (app_has_permission('settings.manage') OR app_has_permission('inventory.edit'))
  WITH CHECK (app_has_permission('settings.manage') OR app_has_permission('inventory.edit'));
