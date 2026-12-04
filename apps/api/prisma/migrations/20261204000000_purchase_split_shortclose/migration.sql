-- ============================================================================
-- RUCHILOKA DELIVERY SPLIT & SHORT-CLOSE TRACKING
-- Allows partial vendor drops to keep waiting, split missing items cleanly
-- into a fresh purchase run, or close short without breaking historical order records.
-- ============================================================================

ALTER TABLE "inventory_purchases"
  ADD COLUMN IF NOT EXISTS "split_from_purchase_id" UUID NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_purchases_split_from_purchase_id_fkey'
  ) THEN
    ALTER TABLE "inventory_purchases"
      ADD CONSTRAINT "inventory_purchases_split_from_purchase_id_fkey"
      FOREIGN KEY ("split_from_purchase_id") REFERENCES "inventory_purchases"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "inventory_purchase_items"
  ADD COLUMN IF NOT EXISTS "short_closed_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0;
