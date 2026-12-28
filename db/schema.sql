-- Madsun Factory ERP Demo — PostgreSQL schema
--
-- Live Phase 1 uses boss_store_state (one JSONB row, version-checked,
-- validated server-side in lib/server-state.ts). The relational tables
-- below mirror prisma/schema.prisma and are the migration target when
-- per-table reporting / real auth is added.
--
-- Design rules:
--  1. Stock is NEVER stored on item. Current stock = SUM(qty_in - qty_out)
--     of stock_ledger.
--  2. Ledger rows are immutable; corrections are reversal entries.
--  3. No negative stock: issue/scrap runs in a transaction that locks the
--     item row (SELECT ... FOR UPDATE) and checks the ledger sum first.
--  4. Unique item codes and document numbers.

CREATE TABLE IF NOT EXISTS boss_store_state (
  id         INTEGER PRIMARY KEY CHECK (id = 1),
  data       JSONB NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- relational design (migration target) ----------

CREATE TABLE IF NOT EXISTS app_user (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('STORE_KEEPER','PURCHASE','MANAGER')),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS item (
  id             TEXT PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN ('RAW_MATERIAL','BOUGHT_OUT','CONSUMABLE','SEMI_FINISHED','FINISHED_GOOD')),
  unit           TEXT NOT NULL,
  rate           NUMERIC(14,2) NOT NULL DEFAULT 0,
  reorder_level  NUMERIC(14,3) NOT NULL DEFAULT 0,
  reorder_qty    NUMERIC(14,3) NOT NULL DEFAULT 0,
  moq            NUMERIC(14,3) NOT NULL DEFAULT 0,
  bin_location   TEXT NOT NULL DEFAULT '',
  delivery_days  INTEGER NOT NULL DEFAULT 0,
  safety_stock   NUMERIC(14,3) NOT NULL DEFAULT 0,
  avg_daily_use  NUMERIC(14,4) NOT NULL DEFAULT 0,
  issue_type     TEXT NOT NULL CHECK (issue_type IN ('JOB_WISE','BULK')),
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS supplier (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, gst TEXT,
  address TEXT NOT NULL DEFAULT '', phone TEXT, email TEXT
);

CREATE TABLE IF NOT EXISTS customer (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, gst TEXT,
  address TEXT NOT NULL DEFAULT '', phone TEXT, email TEXT
);

CREATE TABLE IF NOT EXISTS job (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  customer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Open'
);

CREATE TABLE IF NOT EXISTS purchase_requisition (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  item_id TEXT NOT NULL REFERENCES item(id),
  qty NUMERIC(14,3) NOT NULL, requested_by TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '', is_auto BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'Pending Approval',
  approved_by_id TEXT
);

CREATE TABLE IF NOT EXISTS purchase_order (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  supplier_id TEXT NOT NULL REFERENCES supplier(id),
  pr_id TEXT REFERENCES purchase_requisition(id),
  expected_date TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open', approved_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS purchase_order_line (
  id TEXT PRIMARY KEY,
  po_id TEXT NOT NULL REFERENCES purchase_order(id),
  item_id TEXT NOT NULL REFERENCES item(id),
  qty NUMERIC(14,3) NOT NULL, rate NUMERIC(14,2) NOT NULL DEFAULT 0,
  received_qty NUMERIC(14,3) NOT NULL DEFAULT 0,
  UNIQUE (po_id, item_id)
);

CREATE TABLE IF NOT EXISTS gate_entry (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  po_id TEXT NOT NULL REFERENCES purchase_order(id),
  supplier_invoice TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Awaiting QC'
);

CREATE TABLE IF NOT EXISTS gate_entry_line (
  id TEXT PRIMARY KEY,
  gate_entry_id TEXT NOT NULL REFERENCES gate_entry(id),
  item_id TEXT NOT NULL, qty NUMERIC(14,3) NOT NULL
);

CREATE TABLE IF NOT EXISTS goods_receipt_note (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  po_id TEXT NOT NULL REFERENCES purchase_order(id),
  gate_entry_id TEXT NOT NULL UNIQUE REFERENCES gate_entry(id)
);

CREATE TABLE IF NOT EXISTS grn_line (
  id TEXT PRIMARY KEY,
  grn_id TEXT NOT NULL REFERENCES goods_receipt_note(id),
  item_id TEXT NOT NULL,
  accepted_qty NUMERIC(14,3) NOT NULL,
  rejected_qty NUMERIC(14,3) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rejection_note (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  grn_id TEXT NOT NULL REFERENCES goods_receipt_note(id),
  po_id TEXT NOT NULL REFERENCES purchase_order(id)
);

CREATE TABLE IF NOT EXISTS rejection_line (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES rejection_note(id),
  item_id TEXT NOT NULL, qty NUMERIC(14,3) NOT NULL,
  fault TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS movement (
  id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  type TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES item(id),
  qty NUMERIC(14,3) NOT NULL,
  job_id TEXT REFERENCES job(id),
  receiver TEXT, department TEXT, reason TEXT
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id TEXT PRIMARY KEY,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  item_id TEXT NOT NULL REFERENCES item(id),
  doc_number TEXT NOT NULL, type TEXT NOT NULL,
  qty_in NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_out NUMERIC(14,3) NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS stock_ledger_item_date ON stock_ledger (item_id, date);

-- Staff login (lib/auth.ts creates these automatically at runtime)
CREATE TABLE IF NOT EXISTS boss_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('store_keeper','purchase','manager')),
  password_hash TEXT NOT NULL, -- scrypt, per-user salt; never plaintext
  active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS boss_sessions (
  token_hash TEXT PRIMARY KEY, -- SHA-256 of the cookie token, never the token
  user_id TEXT NOT NULL REFERENCES boss_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS boss_login_attempts (
  attempt_key TEXT PRIMARY KEY, -- username|ip
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
