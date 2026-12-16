-- ============================================================================
-- Migration 037: Multi-tenant Composite Unique Constraints
-- Allows each store/vendor to have its own settings keys, courier providers,
-- and customer conversations independently without conflicting with other stores.
-- ============================================================================

-- 1. settings: replace global unique(key) with unique(store_id, key)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_key_key') THEN
        ALTER TABLE settings DROP CONSTRAINT settings_key_key;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settings_pkey' AND conrelid = 'settings'::regclass) THEN
        -- Only drop pkey if key was the primary key (not id)
        IF EXISTS (
            SELECT 1 FROM information_schema.key_column_usage
            WHERE table_name = 'settings' AND constraint_name = 'settings_pkey' AND column_name = 'key'
        ) THEN
            ALTER TABLE settings DROP CONSTRAINT settings_pkey;
        END IF;
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_settings_store_key ON settings(store_id, key);

-- 2. courier_api_settings: replace global unique(provider) with unique(store_id, provider)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courier_api_settings_provider_key') THEN
        ALTER TABLE courier_api_settings DROP CONSTRAINT courier_api_settings_provider_key;
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_courier_settings_store_provider ON courier_api_settings(store_id, provider);

-- 3. conversations: replace global unique(customer_id) with unique(store_id, customer_id)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'conversations_customer_id_key') THEN
        ALTER TABLE conversations DROP CONSTRAINT conversations_customer_id_key;
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_store_customer ON conversations(store_id, customer_id);
