-- ============================================================================
-- Migration 040: Store Staff & Owners (Store Management)
-- Strictly Multi-Tenant (isolated by store_id)
-- ============================================================================

CREATE TABLE IF NOT EXISTS shop_staff (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    location_id UUID REFERENCES shop_locations(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'manager', 'cashier', 'staff')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shop_staff_store ON shop_staff(store_id);
