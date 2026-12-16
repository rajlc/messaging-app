-- ============================================================================
-- Migration 039: Add Unique Product ID (product_code) per Store
-- Guarantees every product in a store has a unique, scannable Product ID
-- ============================================================================

ALTER TABLE shop_products ADD COLUMN IF NOT EXISTS product_code TEXT;

-- Backfill existing products with sequential PRD-XXXX codes per store
WITH numbered AS (
    SELECT id, store_id, ROW_NUMBER() OVER (PARTITION BY store_id ORDER BY created_at, id) AS rn
    FROM shop_products
    WHERE product_code IS NULL OR product_code = ''
)
UPDATE shop_products p
SET product_code = 'PRD-' || LPAD((1000 + n.rn)::text, 4, '0')
FROM numbered n
WHERE p.id = n.id;

-- Enforce uniqueness of product_code within each store (no duplicates)
CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_products_store_product_code
ON shop_products(store_id, product_code)
WHERE product_code IS NOT NULL AND product_code <> '';
