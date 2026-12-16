-- ============================================================================
-- Migration 038: Shopkeeper & Supermarket Inventory Management System (IMS + POS)
-- Multi-Branch + Main Warehouse + Fast POS + Stock Ledger + Khata + Expenses + Shifts
-- Strictly Multi-Tenant (every table is isolated by store_id)
-- ============================================================================

-- 1. Locations (1 Main Warehouse + Multiple Shop Branches per Store)
CREATE TABLE IF NOT EXISTS shop_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'branch' CHECK (type IN ('warehouse', 'branch')),
    address TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_locations_store ON shop_locations(store_id);

-- Optional: Assign a staff/cashier user to a specific shop branch
ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_branch_id UUID REFERENCES shop_locations(id) ON DELETE SET NULL;

-- 2. Products Master (per Store)
CREATE TABLE IF NOT EXISTS shop_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sku TEXT DEFAULT '',
    barcode TEXT DEFAULT '',
    category TEXT DEFAULT 'General',
    brand TEXT DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'pcs',
    cost_price NUMERIC(12,2) NOT NULL DEFAULT 0,
    selling_price NUMERIC(12,2) NOT NULL DEFAULT 0,
    wholesale_price NUMERIC(12,2) DEFAULT 0,
    tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
    min_stock_alert NUMERIC(12,3) NOT NULL DEFAULT 5,
    expiry_date DATE DEFAULT NULL,
    image_url TEXT DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_products_store ON shop_products(store_id);
CREATE INDEX IF NOT EXISTS idx_shop_products_barcode ON shop_products(store_id, barcode);

-- 3. Real-Time Multi-Location Stock Levels
CREATE TABLE IF NOT EXISTS shop_stock_levels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE CASCADE,
    quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE (store_id, product_id, location_id)
);
CREATE INDEX IF NOT EXISTS idx_shop_stock_levels_store ON shop_stock_levels(store_id);
CREATE INDEX IF NOT EXISTS idx_shop_stock_levels_product ON shop_stock_levels(product_id);
CREATE INDEX IF NOT EXISTS idx_shop_stock_levels_location ON shop_stock_levels(location_id);

-- 4. Immutable Stock Movement Ledger (Full Tracking History)
CREATE TABLE IF NOT EXISTS shop_stock_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (movement_type IN (
        'OPENING_STOCK', 'PURCHASE', 'POS_SALE', 'SALE_RETURN',
        'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'DAMAGE', 'ONLINE_ORDER'
    )),
    quantity_change NUMERIC(12,3) NOT NULL,
    qty_before NUMERIC(12,3) NOT NULL DEFAULT 0,
    qty_after NUMERIC(12,3) NOT NULL DEFAULT 0,
    unit_cost NUMERIC(12,2) DEFAULT 0,
    reference_type TEXT DEFAULT '',
    reference_id TEXT DEFAULT '',
    reference_code TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by_name TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_ledger_store ON shop_stock_ledger(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_ledger_product ON shop_stock_ledger(product_id);
CREATE INDEX IF NOT EXISTS idx_shop_ledger_location ON shop_stock_ledger(location_id);

-- 5. Suppliers (Wholesalers)
CREATE TABLE IF NOT EXISTS shop_suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    pan_vat TEXT DEFAULT '',
    due_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_suppliers_store ON shop_suppliers(store_id);

-- 6. Purchases (Stock-In Bills)
CREATE TABLE IF NOT EXISTS shop_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE RESTRICT,
    supplier_id UUID REFERENCES shop_suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT DEFAULT '',
    bill_number TEXT NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    due_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    payment_method TEXT DEFAULT 'cash',
    notes TEXT DEFAULT '',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by_name TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_purchases_store ON shop_purchases(store_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shop_purchase_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    purchase_id UUID NOT NULL REFERENCES shop_purchases(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES shop_products(id) ON DELETE RESTRICT,
    product_name TEXT NOT NULL,
    quantity NUMERIC(12,3) NOT NULL,
    unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    expiry_date DATE DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_shop_purchase_items_purchase ON shop_purchase_items(purchase_id);

-- 7. Customers & Khata (Udharo / Credit Book)
CREATE TABLE IF NOT EXISTS shop_customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT DEFAULT '',
    address TEXT DEFAULT '',
    credit_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_customers_store ON shop_customers(store_id);

CREATE TABLE IF NOT EXISTS shop_customer_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES shop_customers(id) ON DELETE CASCADE,
    amount NUMERIC(12,2) NOT NULL,
    payment_method TEXT DEFAULT 'cash',
    notes TEXT DEFAULT '',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by_name TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_cust_payments_store ON shop_customer_payments(store_id, customer_id);

-- 8. POS Sales & Sale Items
CREATE TABLE IF NOT EXISTS shop_sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE RESTRICT,
    invoice_number TEXT NOT NULL,
    customer_id UUID REFERENCES shop_customers(id) ON DELETE SET NULL,
    customer_name TEXT DEFAULT 'Walk-in Customer',
    customer_phone TEXT DEFAULT '',
    subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_profit NUMERIC(12,2) NOT NULL DEFAULT 0,
    cash_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
    qr_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
    credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    payment_method TEXT NOT NULL DEFAULT 'cash',
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'returned', 'partial_return')),
    notes TEXT DEFAULT '',
    cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
    cashier_name TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_sales_store ON shop_sales(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_sales_location ON shop_sales(location_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shop_sale_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    sale_id UUID NOT NULL REFERENCES shop_sales(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES shop_products(id) ON DELETE RESTRICT,
    product_name TEXT NOT NULL,
    quantity NUMERIC(12,3) NOT NULL,
    unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
    unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_profit NUMERIC(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_shop_sale_items_sale ON shop_sale_items(sale_id);

-- 9. Stock Transfers (Main Warehouse <-> Branches)
CREATE TABLE IF NOT EXISTS shop_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    transfer_code TEXT NOT NULL,
    from_location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE RESTRICT,
    to_location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE RESTRICT,
    status TEXT NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit', 'received', 'cancelled')),
    notes TEXT DEFAULT '',
    sent_by UUID REFERENCES users(id) ON DELETE SET NULL,
    sent_by_name TEXT DEFAULT '',
    received_by UUID REFERENCES users(id) ON DELETE SET NULL,
    received_by_name TEXT DEFAULT '',
    received_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_transfers_store ON shop_transfers(store_id, created_at DESC);

CREATE TABLE IF NOT EXISTS shop_transfer_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    transfer_id UUID NOT NULL REFERENCES shop_transfers(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES shop_products(id) ON DELETE RESTRICT,
    product_name TEXT NOT NULL,
    quantity NUMERIC(12,3) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shop_transfer_items_transfer ON shop_transfer_items(transfer_id);

-- 10. Daily Shop Expenses
CREATE TABLE IF NOT EXISTS shop_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    location_id UUID REFERENCES shop_locations(id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT 'General',
    amount NUMERIC(12,2) NOT NULL,
    payment_method TEXT DEFAULT 'cash',
    notes TEXT DEFAULT '',
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_by_name TEXT DEFAULT '',
    created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_expenses_store ON shop_expenses(store_id, expense_date DESC);

-- 11. Cashier Shifts & Day Closing (Cash-in-Drawer Audit)
CREATE TABLE IF NOT EXISTS shop_shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES shop_locations(id) ON DELETE RESTRICT,
    cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
    cashier_name TEXT DEFAULT '',
    opening_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
    expected_cash NUMERIC(12,2) DEFAULT 0,
    actual_cash NUMERIC(12,2) DEFAULT NULL,
    cash_difference NUMERIC(12,2) DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    notes TEXT DEFAULT '',
    opened_at TIMESTAMPTZ DEFAULT now(),
    closed_at TIMESTAMPTZ DEFAULT NULL
);
CREATE INDEX IF NOT EXISTS idx_shop_shifts_store ON shop_shifts(store_id, opened_at DESC);

-- 12. Auto-seed a default "Main Warehouse" for every existing store that has no locations yet
INSERT INTO shop_locations (store_id, name, type, is_default, is_active)
SELECT s.id, 'Main Warehouse', 'warehouse', true, true
FROM stores s
WHERE NOT EXISTS (
    SELECT 1 FROM shop_locations l WHERE l.store_id = s.id
);
