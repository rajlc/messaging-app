-- ============================================================================
-- Migration 036: Multivendor Stores & Superadmin Setup
-- NOTE: Run 036a_add_superadmin_enum.sql FIRST in Supabase SQL Editor,
--       then run this file.
-- ============================================================================

-- 1. Create stores (vendors) table
CREATE TABLE IF NOT EXISTS stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected', 'suspended')),
    plan TEXT NOT NULL DEFAULT 'basic',
    max_users INTEGER NOT NULL DEFAULT 10,
    max_pages INTEGER NOT NULL DEFAULT 5,
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stores_status ON stores(status);
CREATE INDEX IF NOT EXISTS idx_stores_store_code ON stores(store_code);

-- 3. Add store_id and created_by to users table
ALTER TABLE users ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES stores(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_users_store_id ON users(store_id);

-- 4. Add store_id column to all existing tenant tables (only if each table exists)
DO $$
DECLARE
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'pages',
        'conversations',
        'messages',
        'orders',
        'order_items',
        'order_status_history',
        'order_changelogs',
        'settings',
        'courier_api_settings',
        'auto_reply_rules',
        'message_templates',
        'quick_reply_templates',
        'post_comments',
        'page_post_configs',
        'ads_campaigns',
        'ads_spends',
        'boosting_costs',
        'product_ads_metrics',
        'rider_inventory',
        'rider_settlements',
        'logistic_cod_settlements',
        'social_posts',
        'social_post_targets',
        'daraz_orders',
        'marketplace_products',
        'ecommerce_products'
    ];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = tbl
        ) THEN
            EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES stores(id) ON DELETE CASCADE;', tbl);
            EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%I_store_id ON %I(store_id);', tbl, tbl);
        END IF;
    END LOOP;
END $$;

-- 5. Create default store for existing admin "test@123.com" & assign all existing data to it
DO $$
DECLARE
    existing_admin_id UUID;
    default_store_id UUID;
    tbl TEXT;
    tables TEXT[] := ARRAY[
        'pages',
        'conversations',
        'messages',
        'orders',
        'order_items',
        'order_status_history',
        'order_changelogs',
        'settings',
        'courier_api_settings',
        'auto_reply_rules',
        'message_templates',
        'quick_reply_templates',
        'post_comments',
        'page_post_configs',
        'ads_campaigns',
        'ads_spends',
        'boosting_costs',
        'product_ads_metrics',
        'rider_inventory',
        'rider_settlements',
        'logistic_cod_settlements',
        'social_posts',
        'social_post_targets',
        'daraz_orders',
        'marketplace_products',
        'ecommerce_products'
    ];
BEGIN
    -- Find existing admin test@123.com
    SELECT id INTO existing_admin_id FROM users WHERE email = 'test@123.com' LIMIT 1;

    -- Find or create default store STR-0001
    SELECT id INTO default_store_id FROM stores WHERE store_code = 'STR-0001' LIMIT 1;

    IF default_store_id IS NULL THEN
        INSERT INTO stores (store_code, name, owner_user_id, status, plan)
        VALUES ('STR-0001', 'Main Store', existing_admin_id, 'active', 'enterprise')
        RETURNING id INTO default_store_id;
    ELSE
        UPDATE stores
        SET owner_user_id = COALESCE(owner_user_id, existing_admin_id),
            status = 'active',
            updated_at = now()
        WHERE id = default_store_id;
    END IF;

    -- Assign test@123.com and all existing non-superadmin users (without a store) to this default store
    UPDATE users
    SET store_id = default_store_id
    WHERE store_id IS NULL
      AND email <> 'kapillc3@gmail.com'
      AND role::text <> 'superadmin';

    -- Assign all existing rows in every tenant table to this default store
    FOREACH tbl IN ARRAY tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = tbl
        ) THEN
            EXECUTE format('UPDATE %I SET store_id = $1 WHERE store_id IS NULL;', tbl) USING default_store_id;
        END IF;
    END LOOP;
END $$;

-- 6. Seed Superadmin account: kapillc3@gmail.com / Superadmin@123
INSERT INTO users (
    email,
    password_hash,
    full_name,
    phone,
    role,
    status,
    platforms,
    accounts,
    is_delivery_person,
    store_id
)
VALUES (
    'kapillc3@gmail.com',
    '$2b$10$nEO8xPYPKBhAY3DsBvpbieRNOcS7sao96BmHN3xKkgXEzNIV67uFe',
    'Super Admin',
    '',
    'superadmin',
    'active',
    '[]'::jsonb,
    '[]'::jsonb,
    false,
    NULL
)
ON CONFLICT (email) DO UPDATE SET
    password_hash = EXCLUDED.password_hash,
    role = 'superadmin',
    status = 'active',
    store_id = NULL;
