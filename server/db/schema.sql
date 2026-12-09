-- MarketPulse Web PostgreSQL Schema (v2.0)
-- Normalized with products_dim from day 1, plus Purchasing read-only views.

CREATE TABLE IF NOT EXISTS products_dim (
  id   SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
INSERT INTO products_dim (name) VALUES ('') ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS customers (
  id                  SERIAL PRIMARY KEY,
  -- One row per buyer per brand per marketplace. The key
  -- UNIQUE (username, marketplace, brand) is added by server/db/brandSplit.js,
  -- which also moves databases made with the old UNIQUE (username) key.
  username            TEXT NOT NULL,
  recipient_name      TEXT,
  phone               TEXT,
  city                TEXT,
  province            TEXT,
  marketplace         TEXT,
  brand               TEXT,
  total_orders        INTEGER DEFAULT 0,
  total_spend         BIGINT DEFAULT 0,
  last_order_date     TEXT,
  created_at          TEXT DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  followup_status     TEXT DEFAULT 'Belum Di Follow Up',
  followup_notes      TEXT DEFAULT '',
  followup_updated_by TEXT,
  followup_updated_at TEXT,
  last_contacted      TEXT,
  sales_initiative    TEXT DEFAULT 'Hard Selling',
  last_contact_source TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id                    SERIAL PRIMARY KEY,
  order_id              TEXT UNIQUE NOT NULL,
  customer_id           INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  order_date            TEXT,
  delivered_date        TEXT,
  amount                BIGINT,
  status                TEXT,
  product_id            INTEGER REFERENCES products_dim(id),
  sku                   TEXT,
  marketplace           TEXT,
  brand                 TEXT,
  payment_method        TEXT,
  warehouse             TEXT,
  is_repeat_ours        INTEGER,
  is_repeat_marketplace INTEGER,
  order_day             TEXT GENERATED ALWAYS AS (
    CASE WHEN order_date IS NOT NULL AND LENGTH(order_date) >= 10
         THEN LEFT(order_date, 10) ELSE NULL END
  ) STORED,
  seller_voucher        BIGINT
);

CREATE TABLE IF NOT EXISTS order_items (
  id              SERIAL PRIMARY KEY,
  order_id        TEXT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
  product_id      INTEGER NOT NULL REFERENCES products_dim(id),
  sku             TEXT NOT NULL DEFAULT '',
  quantity        INTEGER,
  estimated       INTEGER NOT NULL DEFAULT 0,
  seller_discount BIGINT,
  UNIQUE(order_id, product_id, sku)
);

CREATE TABLE IF NOT EXISTS rfm_scores (
  customer_id   INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  recency       INTEGER,
  frequency     INTEGER,
  monetary      BIGINT,
  segment       TEXT,
  calculated_at TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'Staff',
  created_at    TEXT DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS remember_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS upload_log (
  id           SERIAL PRIMARY KEY,
  imported_at  TEXT,
  brand        TEXT,
  marketplace  TEXT,
  rows_added   INTEGER,
  rows_skipped INTEGER,
  imported_by  TEXT,
  duration_ms  INTEGER,
  action       TEXT
);

CREATE TABLE IF NOT EXISTS column_mappings (
  id            SERIAL PRIMARY KEY,
  platform      TEXT NOT NULL,
  field_name    TEXT NOT NULL,
  column_header TEXT NOT NULL,
  updated_at    TEXT,
  UNIQUE(platform, field_name)
);

CREATE TABLE IF NOT EXISTS onboarding_journey (
  id                       SERIAL PRIMARY KEY,
  customer_id              INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  order_id                 TEXT UNIQUE REFERENCES orders(order_id) ON DELETE CASCADE,
  is_new                   INTEGER NOT NULL DEFAULT 0,
  delivered_date           TEXT,
  delivered_date_estimated INTEGER DEFAULT 0,
  cp2_due_date             TEXT,
  cp3_due_date             TEXT,
  cp1_status               TEXT DEFAULT 'Pending',
  cp1_contacted_at         TEXT,
  cp1_notes                TEXT,
  cp1_updated_by           TEXT,
  cp2_status               TEXT DEFAULT 'Pending',
  cp2_contacted_at         TEXT,
  cp2_notes                TEXT,
  cp2_updated_by           TEXT,
  cp3_status               TEXT DEFAULT 'Pending',
  cp3_contacted_at         TEXT,
  cp3_notes                TEXT,
  cp3_updated_by           TEXT,
  journey_status           TEXT DEFAULT 'Active',
  graduated_at             TEXT,
  graduated_reason         TEXT,
  legacy_note              TEXT,
  updated_at               TEXT
);

CREATE TABLE IF NOT EXISTS segments (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  description          TEXT DEFAULT '',
  logic                TEXT NOT NULL DEFAULT 'AND',
  conditions_json      TEXT NOT NULL DEFAULT '[]',
  created_by           TEXT,
  created_at           TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  updated_at           TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  last_used_at         TEXT,
  customer_count_cache INTEGER DEFAULT 0,
  is_preset            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS voucher_entries (
  id               SERIAL PRIMARY KEY,
  date             TEXT NOT NULL,
  brand            TEXT NOT NULL,
  marketplace      TEXT NOT NULL,
  section          TEXT NOT NULL,
  category         TEXT NOT NULL,
  vouchers_claimed INTEGER NOT NULL DEFAULT 0,
  orders           INTEGER NOT NULL DEFAULT 0,
  gmv              BIGINT NOT NULL DEFAULT 0,
  created_by       TEXT,
  updated_by       TEXT,
  updated_at       TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  UNIQUE(date, brand, marketplace, section, category)
);

CREATE TABLE IF NOT EXISTS voucher_entry_log (
  id               SERIAL PRIMARY KEY,
  entry_id         INTEGER NOT NULL REFERENCES voucher_entries(id) ON DELETE CASCADE,
  date             TEXT NOT NULL,
  brand            TEXT NOT NULL,
  marketplace      TEXT NOT NULL,
  section          TEXT NOT NULL,
  category         TEXT NOT NULL,
  vouchers_claimed INTEGER NOT NULL DEFAULT 0,
  orders           INTEGER NOT NULL DEFAULT 0,
  gmv              BIGINT NOT NULL DEFAULT 0,
  agent            TEXT,
  written_at       TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS membership_entries (
  id             SERIAL PRIMARY KEY,
  month          TEXT NOT NULL,
  brand          TEXT NOT NULL,
  member_base    INTEGER NOT NULL DEFAULT 0,
  buying_members INTEGER NOT NULL DEFAULT 0,
  orders         INTEGER NOT NULL DEFAULT 0,
  gmv            BIGINT NOT NULL DEFAULT 0,
  created_by     TEXT,
  updated_by     TEXT,
  updated_at     TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
  UNIQUE(month, brand)
);

CREATE TABLE IF NOT EXISTS membership_entry_log (
  id             SERIAL PRIMARY KEY,
  entry_id       INTEGER NOT NULL REFERENCES membership_entries(id) ON DELETE CASCADE,
  month          TEXT NOT NULL,
  brand          TEXT NOT NULL,
  member_base    INTEGER NOT NULL DEFAULT 0,
  buying_members INTEGER NOT NULL DEFAULT 0,
  orders         INTEGER NOT NULL DEFAULT 0,
  gmv            BIGINT NOT NULL DEFAULT 0,
  agent          TEXT,
  written_at     TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS kpi_targets (
  id           SERIAL PRIMARY KEY,
  username     TEXT NOT NULL,
  metric       TEXT NOT NULL,
  brand        TEXT NOT NULL DEFAULT 'All',
  marketplace  TEXT NOT NULL DEFAULT 'All',
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  target_value DOUBLE PRECISION NOT NULL,
  unit         TEXT NOT NULL,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS contact_log (
  id           SERIAL PRIMARY KEY,
  customer_id  INTEGER NOT NULL,
  source       TEXT NOT NULL,
  checkpoint   INTEGER,
  status       TEXT,
  notes        TEXT,
  agent        TEXT,
  contacted_at TEXT NOT NULL,
  journey_id   INTEGER,
  is_new       INTEGER,
  derived      INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS retention_lines (
  id                SERIAL PRIMARY KEY,
  platform          TEXT NOT NULL,
  brand             TEXT NOT NULL,
  order_id          TEXT NOT NULL,
  sku               TEXT NOT NULL DEFAULT '',
  order_status      TEXT,
  is_cancelled      INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  qty               INTEGER NOT NULL DEFAULT 1,
  gmv_gross         DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_payment     DOUBLE PRECISION,
  buyer_username    TEXT,
  phone             TEXT,
  recipient         TEXT,
  province          TEXT,
  regency_city      TEXT,
  customer_key      TEXT,
  match_tier        INTEGER,
  is_retention      INTEGER NOT NULL DEFAULT 0,
  source_updated_at TEXT NOT NULL,
  UNIQUE (platform, order_id, sku)
);

CREATE TABLE IF NOT EXISTS customer_cltv (
  customer_id          INTEGER NOT NULL PRIMARY KEY,
  first_order_at       TEXT,
  last_order_at        TEXT,
  order_count          INTEGER,
  purchase_count       INTEGER,
  purchases_3m         INTEGER,
  purchases_6m         INTEGER,
  purchases_12m        INTEGER,
  cltv_3m              DOUBLE PRECISION,
  cltv_6m              DOUBLE PRECISION,
  cltv_12m             DOUBLE PRECISION,
  cltv_to_date         DOUBLE PRECISION,
  aov                  DOUBLE PRECISION,
  median_gap_days      DOUBLE PRECISION,
  expected_gap_days    DOUBLE PRECISION,
  lifespan_days        INTEGER,
  days_since_last      INTEGER,
  status               TEXT,
  as_of                TEXT,
  first_order_id       INTEGER,
  first_order_value    DOUBLE PRECISION,
  first_product_id     INTEGER,
  first_payment        TEXT,
  first_province       TEXT,
  first_city           TEXT,
  value_rank_pct       DOUBLE PRECISION,
  peer_median_cltv_12m DOUBLE PRECISION,
  peer_gap             DOUBLE PRECISION,
  peer_gap_pct         DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS cs_import_log (
  id             SERIAL PRIMARY KEY,
  imported_at    TEXT,
  source_label   TEXT,
  source_user    TEXT,
  brands         TEXT,
  export_created TEXT,
  customers_new  INTEGER DEFAULT 0,
  customers_upd  INTEGER DEFAULT 0,
  orders_new     INTEGER DEFAULT 0,
  journey_new    INTEGER DEFAULT 0,
  journey_upd    INTEGER DEFAULT 0,
  warnings       TEXT,
  vouchers_new   INTEGER,
  segments_new   INTEGER
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_delivered_date ON orders(delivered_date);
CREATE INDEX IF NOT EXISTS idx_orders_order_day ON orders(order_day, brand, marketplace);
CREATE INDEX IF NOT EXISTS idx_orders_repeat_unflagged ON orders(id) WHERE is_repeat_ours IS NULL;
CREATE INDEX IF NOT EXISTS idx_orders_product_id ON orders(product_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);

CREATE INDEX IF NOT EXISTS idx_customers_followup_updated ON customers(followup_updated_at) WHERE followup_updated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_customer ON onboarding_journey(customer_id);
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_status ON onboarding_journey(journey_status);
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_is_new ON onboarding_journey(is_new);
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_bucket ON onboarding_journey(is_new, journey_status, delivered_date);
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_cp1_contacted ON onboarding_journey(cp1_contacted_at) WHERE cp1_contacted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_cp2_contacted ON onboarding_journey(cp2_contacted_at) WHERE cp2_contacted_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_onboarding_journey_cp3_contacted ON onboarding_journey(cp3_contacted_at) WHERE cp3_contacted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_voucher_entries_date_brand ON voucher_entries(date, brand);
CREATE INDEX IF NOT EXISTS idx_voucher_entry_log_entry ON voucher_entry_log(entry_id);
CREATE INDEX IF NOT EXISTS idx_voucher_entry_log_agent ON voucher_entry_log(agent, date);
CREATE INDEX IF NOT EXISTS idx_membership_entry_log_entry ON membership_entry_log(entry_id);
CREATE INDEX IF NOT EXISTS idx_kpi_targets_lookup ON kpi_targets(metric, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_contact_log_customer ON contact_log(customer_id);
CREATE INDEX IF NOT EXISTS idx_contact_log_contacted ON contact_log(contacted_at);
CREATE INDEX IF NOT EXISTS idx_contact_log_source ON contact_log(source, contacted_at);
CREATE INDEX IF NOT EXISTS idx_contact_log_journey_cp ON contact_log(journey_id, checkpoint);
CREATE INDEX IF NOT EXISTS idx_contact_log_agent ON contact_log(agent, contacted_at);
CREATE INDEX IF NOT EXISTS idx_contact_log_tab ON contact_log(is_new, contacted_at);
CREATE INDEX IF NOT EXISTS idx_remember_tokens_user ON remember_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_retention_lines_brand_created ON retention_lines(brand, created_at);
CREATE INDEX IF NOT EXISTS idx_retention_lines_order ON retention_lines(order_id);
CREATE INDEX IF NOT EXISTS idx_cltv_first ON customer_cltv(first_order_at);
CREATE INDEX IF NOT EXISTS idx_cltv_status ON customer_cltv(status);

-- Product low-repurchase classifier matching db/productNames.js FAMILIES order.
CREATE OR REPLACE FUNCTION mp_low_repurchase(p_brand TEXT, p_name TEXT)
RETURNS INTEGER
LANGUAGE SQL
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_brand = 'Amura' THEN
      CASE
        WHEN LOWER(COALESCE(p_name, '')) ~ 'paket flek|series set|flek hitam series' THEN 0
        WHEN LOWER(COALESCE(p_name, '')) ~ 'day & night cream set' THEN 0
        WHEN LOWER(COALESCE(p_name, '')) ~ 'dark spot treatment' THEN 1
        WHEN LOWER(COALESCE(p_name, '')) ~ 'gold serum' THEN 0
        WHEN LOWER(COALESCE(p_name, '')) ~ 'sunscreen' THEN 1
        WHEN LOWER(COALESCE(p_name, '')) ~ 'eye' THEN 1
        ELSE 0
      END
    WHEN p_brand = 'Reglow' THEN
      CASE
        WHEN LOWER(COALESCE(p_name, '')) ~ '\[bundling\]|series lengkap|dark spot treatment' THEN 1
        WHEN LOWER(COALESCE(p_name, '')) ~ 'combo|serum & (intensive )?whitening night|whitening serum & intensive|kombo' THEN 1
        WHEN LOWER(COALESCE(p_name, '')) ~ 'peeling' THEN 1
        WHEN LOWER(COALESCE(p_name, '')) ~ 'serum|facial wash|night cream|rejuvenating|sunscreen' THEN 0
        WHEN LOWER(COALESCE(p_name, '')) ~ 'mask' THEN 1
        ELSE 0
      END
    ELSE 0
  END;
$$;

-- Purchasing read-only views (zero customer PII).
CREATE OR REPLACE VIEW pur_orders AS
SELECT order_id, order_date, delivered_date, status, brand, marketplace, amount
FROM orders;

CREATE OR REPLACE VIEW pur_order_items AS
SELECT oi.id, oi.order_id, oi.sku, p.name AS product_name, oi.quantity, oi.estimated
FROM order_items oi
JOIN products_dim p ON p.id = oi.product_id;

CREATE OR REPLACE VIEW pur_meta AS
SELECT
  1 AS format_version,
  '2.0.0' AS app_version,
  'live' AS exported_by,
  to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS exported_at,
  MIN(order_day) AS date_from,
  MAX(order_day) AS date_to,
  COALESCE(STRING_AGG(DISTINCT brand, ',' ORDER BY brand) FILTER (WHERE brand IS NOT NULL AND brand != ''), '') AS brands,
  COUNT(*)::INTEGER AS orders,
  (SELECT COUNT(*)::INTEGER FROM order_items) AS items
FROM orders;

CREATE TABLE IF NOT EXISTS api_keys (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL DEFAULT 'read' CHECK (scope IN ('read', 'admin', 'purchasing')),
  created_by TEXT DEFAULT '',
  is_active INTEGER DEFAULT 1,
  last_used_at TEXT,
  created_at TEXT DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

-- CRM & CS Action Todos (manual & AI/MCP-generated). Strictly excluded from Purchasing.
CREATE TABLE IF NOT EXISTS crm_todos (
  id               SERIAL PRIMARY KEY,
  title            TEXT NOT NULL,
  description      TEXT DEFAULT '',
  analysis_summary TEXT DEFAULT '',
  category         TEXT NOT NULL DEFAULT 'followup',
  priority         TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'dismissed')),
  brand            TEXT DEFAULT '',
  assigned_to      TEXT DEFAULT '',
  due_date         TEXT,
  segment_id       TEXT REFERENCES segments(id) ON DELETE SET NULL,
  target_count     INTEGER DEFAULT 0,
  source           TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'mcp', 'api')),
  created_by       TEXT DEFAULT '',
  completed_by     TEXT DEFAULT '',
  completed_at     TEXT,
  completion_note  TEXT DEFAULT '',
  created_at       TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
  updated_at       TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
);
CREATE INDEX IF NOT EXISTS idx_crm_todos_status_assignee ON crm_todos(status, assigned_to, priority);
CREATE INDEX IF NOT EXISTS idx_crm_todos_segment ON crm_todos(segment_id) WHERE segment_id IS NOT NULL;
