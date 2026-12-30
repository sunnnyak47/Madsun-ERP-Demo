import type { PoolClient } from "pg";
import type { DB } from "./types";
import { normalizeDB } from "./phase2";

/**
 * Phase 3 relational persistence.
 *
 * The browser still works with the same DB shape (so every screen keeps
 * working), but PostgreSQL is now the source of truth in proper tables:
 * foreign keys, unique codes/serials/document numbers, check constraints,
 * an immutable stock ledger (trigger), document sequences and an audit log.
 * The old boss_store_state JSONB row is kept as a backup snapshot and is
 * updated in the same transaction as every relational write.
 */

type Q = Pick<PoolClient, "query">;
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const opt = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : String(v));

export const RELATIONAL_TABLES = [
  "boss_items", "boss_suppliers", "boss_customers", "boss_jobs",
  "boss_purchase_requisitions", "boss_purchase_orders", "boss_gate_entries",
  "boss_grns", "boss_rejection_notes", "boss_movements", "boss_stock_ledger",
  "boss_boms", "boss_assembly_jobs", "boss_production_receipts",
  "boss_dispatches", "boss_finished_serials", "boss_sales_returns",
  "boss_challans", "boss_challan_returns", "boss_purchase_returns",
  "boss_floor_entries",
  "boss_accounts", "boss_vouchers", "boss_fixed_assets",
  "boss_recurring_vouchers", "boss_bank_statement_lines", "boss_sales_orders",
  "boss_grades", "boss_grade_stock", "boss_forging_batches",
  "boss_packing_rules", "boss_bill_corrections", "boss_gstr2b_lines",
  "boss_forging_ops",
] as const;

let relationalSchemaReady: Promise<void> | null = null;
export async function ensureRelationalSchema(client: Q) {
  if (!relationalSchemaReady) {
    relationalSchemaReady = ensureRelationalSchemaOnce(client)
      .catch((e) => { relationalSchemaReady = null; throw e; });
  }
  await relationalSchemaReady;
}
async function ensureRelationalSchemaOnce(client: Q) {
  await client.query(`
  CREATE TABLE IF NOT EXISTS boss_items (
    id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Raw Material','Bought-Out','Consumable','Semi-Finished','Finished Good')),
    unit TEXT NOT NULL, rate NUMERIC NOT NULL DEFAULT 0 CHECK (rate >= 0),
    reorder_level NUMERIC NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
    reorder_qty NUMERIC NOT NULL DEFAULT 0 CHECK (reorder_qty >= 0),
    moq NUMERIC NOT NULL DEFAULT 0 CHECK (moq >= 0),
    bin_location TEXT NOT NULL DEFAULT '-', store_number TEXT NOT NULL DEFAULT '', delivery_days NUMERIC NOT NULL DEFAULT 0 CHECK (delivery_days >= 0),
    safety_stock NUMERIC NOT NULL DEFAULT 0 CHECK (safety_stock >= 0),
    avg_daily_use NUMERIC NOT NULL DEFAULT 0 CHECK (avg_daily_use >= 0),
    issue_type TEXT NOT NULL CHECK (issue_type IN ('Job-wise','Bulk')),
    deleted BOOLEAN NOT NULL DEFAULT FALSE, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_suppliers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, gst TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', deleted BOOLEAN NOT NULL DEFAULT FALSE);
  CREATE TABLE IF NOT EXISTS boss_customers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, gst TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', deleted BOOLEAN NOT NULL DEFAULT FALSE);
  CREATE TABLE IF NOT EXISTS boss_jobs (
    id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    customer TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Open',
    deleted BOOLEAN NOT NULL DEFAULT FALSE);
  CREATE TABLE IF NOT EXISTS boss_purchase_requisitions (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    item_id TEXT NOT NULL REFERENCES boss_items(id), qty NUMERIC NOT NULL CHECK (qty > 0),
    requested_by TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, auto BOOLEAN NOT NULL DEFAULT FALSE,
    created_by TEXT, decided_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_purchase_orders (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    supplier_id TEXT NOT NULL REFERENCES boss_suppliers(id),
    pr_id TEXT REFERENCES boss_purchase_requisitions(id),
    expected_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
    approved_by TEXT NOT NULL DEFAULT '', created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_purchase_order_lines (
    po_id TEXT NOT NULL REFERENCES boss_purchase_orders(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), rate NUMERIC NOT NULL DEFAULT 0 CHECK (rate >= 0),
    received_qty NUMERIC NOT NULL DEFAULT 0 CHECK (received_qty >= 0 AND received_qty <= qty),
    PRIMARY KEY (po_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_gate_entries (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    po_id TEXT NOT NULL REFERENCES boss_purchase_orders(id),
    supplier_invoice TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_gate_entry_lines (
    gate_entry_id TEXT NOT NULL REFERENCES boss_gate_entries(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), PRIMARY KEY (gate_entry_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_grns (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    po_id TEXT NOT NULL REFERENCES boss_purchase_orders(id),
    gate_entry_id TEXT NOT NULL UNIQUE REFERENCES boss_gate_entries(id),
    bill_received BOOLEAN NOT NULL DEFAULT FALSE, bill_number TEXT,
    bill_received_date TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_grn_lines (
    grn_id TEXT NOT NULL REFERENCES boss_grns(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    accepted_qty NUMERIC NOT NULL CHECK (accepted_qty >= 0),
    rejected_qty NUMERIC NOT NULL CHECK (rejected_qty >= 0),
    PRIMARY KEY (grn_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_rejection_notes (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    grn_id TEXT NOT NULL REFERENCES boss_grns(id),
    po_id TEXT NOT NULL REFERENCES boss_purchase_orders(id), created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_rejection_lines (
    rejection_id TEXT NOT NULL REFERENCES boss_rejection_notes(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), fault TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (rejection_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_movements (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    type TEXT NOT NULL, item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), job_id TEXT, receiver TEXT,
    department TEXT, reason TEXT, ref_doc TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_stock_ledger (
    id TEXT PRIMARY KEY, date TEXT NOT NULL,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    doc_number TEXT NOT NULL, type TEXT NOT NULL,
    qty_in NUMERIC NOT NULL CHECK (qty_in >= 0),
    qty_out NUMERIC NOT NULL CHECK (qty_out >= 0),
    note TEXT NOT NULL DEFAULT '', created_by TEXT,
    CHECK (qty_in = 0 OR qty_out = 0));
  CREATE TABLE IF NOT EXISTS boss_boms (
    id TEXT PRIMARY KEY, item_id TEXT NOT NULL UNIQUE REFERENCES boss_items(id),
    note TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_bom_lines (
    bom_id TEXT NOT NULL REFERENCES boss_boms(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty_per_unit NUMERIC NOT NULL CHECK (qty_per_unit > 0),
    PRIMARY KEY (bom_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_assembly_jobs (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), status TEXT NOT NULL, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_production_receipts (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    assembly_job_id TEXT NOT NULL REFERENCES boss_assembly_jobs(id),
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), variance_note TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_production_receipt_lines (
    receipt_id TEXT NOT NULL REFERENCES boss_production_receipts(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty_used NUMERIC NOT NULL CHECK (qty_used >= 0),
    bom_qty NUMERIC NOT NULL DEFAULT 0, issued_qty NUMERIC NOT NULL DEFAULT 0,
    PRIMARY KEY (receipt_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_dispatches (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    customer_id TEXT NOT NULL REFERENCES boss_customers(id),
    order_number TEXT NOT NULL DEFAULT '', transporter TEXT NOT NULL DEFAULT '',
    lr_number TEXT NOT NULL DEFAULT '', vehicle TEXT NOT NULL DEFAULT '',
    invoiced BOOLEAN NOT NULL DEFAULT FALSE, invoice_number TEXT,
    invoiced_date TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_dispatch_lines (
    dispatch_id TEXT NOT NULL REFERENCES boss_dispatches(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), serials JSONB NOT NULL DEFAULT '[]'::jsonb,
    PRIMARY KEY (dispatch_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_finished_serials (
    id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES boss_items(id),
    serial TEXT NOT NULL UNIQUE, test_report TEXT NOT NULL DEFAULT '',
    test_date TEXT NOT NULL DEFAULT '', warranty_start TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, customer_id TEXT REFERENCES boss_customers(id),
    dispatch_id TEXT REFERENCES boss_dispatches(id), dispatch_date TEXT,
    created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_sales_returns (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    customer_id TEXT NOT NULL REFERENCES boss_customers(id),
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), serial TEXT, reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_challans (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('Returnable','Non-Returnable')),
    purpose TEXT NOT NULL, party_name TEXT NOT NULL, party_type TEXT NOT NULL,
    expected_return_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_challan_lines (
    challan_id TEXT NOT NULL REFERENCES boss_challans(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0),
    returned_qty NUMERIC NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
    scrapped_qty NUMERIC NOT NULL DEFAULT 0 CHECK (scrapped_qty >= 0),
    return_item_id TEXT REFERENCES boss_items(id),
    CHECK (returned_qty + scrapped_qty <= qty),
    PRIMARY KEY (challan_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_challan_returns (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    challan_id TEXT NOT NULL REFERENCES boss_challans(id), note TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_challan_return_lines (
    return_id TEXT NOT NULL REFERENCES boss_challan_returns(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    accepted_qty NUMERIC NOT NULL CHECK (accepted_qty >= 0),
    scrapped_qty NUMERIC NOT NULL CHECK (scrapped_qty >= 0),
    return_item_id TEXT REFERENCES boss_items(id),
    PRIMARY KEY (return_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_purchase_returns (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    grn_id TEXT NOT NULL REFERENCES boss_grns(id),
    supplier_id TEXT NOT NULL REFERENCES boss_suppliers(id),
    reason TEXT NOT NULL DEFAULT '', created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_purchase_return_lines (
    return_id TEXT NOT NULL REFERENCES boss_purchase_returns(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0), PRIMARY KEY (return_id, item_id));
  CREATE TABLE IF NOT EXISTS boss_audit_log (
    id BIGSERIAL PRIMARY KEY, actor TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '',
    entity_id TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '',
    before_data JSONB, after_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS boss_document_sequences (
    prefix TEXT PRIMARY KEY, last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0));
  CREATE TABLE IF NOT EXISTS boss_relational_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1), migrated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source_counts JSONB NOT NULL DEFAULT '{}'::jsonb);
  CREATE INDEX IF NOT EXISTS idx_boss_ledger_item ON boss_stock_ledger(item_id, date);
  CREATE INDEX IF NOT EXISTS idx_boss_audit_created ON boss_audit_log(created_at DESC);
  `);
  // Immutable ledger: UPDATE/DELETE raise, except an explicit Manager
  // reset/restore transaction that sets boss.allow_ledger_rewrite=on.
  await client.query(`
  CREATE OR REPLACE FUNCTION boss_ledger_immutable() RETURNS trigger AS $$
  BEGIN
    IF current_setting('boss.allow_ledger_rewrite', true) = 'on' THEN
      RETURN COALESCE(NEW, OLD);
    END IF;
    RAISE EXCEPTION 'Stock ledger is immutable — post a reversal entry instead';
  END; $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS trg_boss_ledger_immutable ON boss_stock_ledger;
  CREATE TRIGGER trg_boss_ledger_immutable
    BEFORE UPDATE OR DELETE ON boss_stock_ledger
    FOR EACH ROW EXECUTE FUNCTION boss_ledger_immutable();
  `);
  // Phase 4.5 audit-fix columns (additive, existing data untouched).
  await client.query(`
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS direct_reason TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'Normal';
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS replacement_for_rejection_id TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS replacement_for_purchase_return_id TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS gate_entry_id TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS challan_id TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS debit_note_number TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS debit_note_date TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS debit_note_amount NUMERIC;
  ALTER TABLE boss_production_receipts ADD COLUMN IF NOT EXISTS override_reason TEXT;
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS dispatch_id TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS rejection_id TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS purchase_return_id TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS machining_bill_number TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS machining_bill_amount NUMERIC;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS machining_bill_date TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS machining_bill_received BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS challan_id TEXT;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS debit_note_number TEXT;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS debit_note_date TEXT;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS debit_note_amount NUMERIC;
  ALTER TABLE boss_suppliers ADD COLUMN IF NOT EXISTS whatsapp TEXT NOT NULL DEFAULT '';
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS store_number TEXT NOT NULL DEFAULT '';
  -- 3 group companies (Manager-editable) + firm snapshot on documents.
  CREATE TABLE IF NOT EXISTS boss_firms (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
    gstin TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
    state_code TEXT NOT NULL DEFAULT '', pan TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
    bank_details TEXT NOT NULL DEFAULT '', terms TEXT NOT NULL DEFAULT '',
    is_default BOOLEAN NOT NULL DEFAULT FALSE, deleted BOOLEAN NOT NULL DEFAULT FALSE);
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_rejection_notes ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_movements ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_movements ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_assembly_jobs ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_assembly_jobs ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_finished_serials ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_finished_serials ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS firm_id TEXT;
  ALTER TABLE boss_purchase_returns ADD COLUMN IF NOT EXISTS firm_snapshot JSONB;
  CREATE TABLE IF NOT EXISTS boss_backup_snapshots (
    id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor TEXT NOT NULL DEFAULT 'system', source TEXT NOT NULL DEFAULT 'manual',
    state_version INTEGER NOT NULL DEFAULT 0, counts JSONB NOT NULL DEFAULT '{}'::jsonb,
    checksum TEXT NOT NULL DEFAULT '', data JSONB NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_boss_backup_created ON boss_backup_snapshots(created_at DESC);
  -- Gate -> QC -> GRN explicit step fields (27 Dec 2026).
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS invoice_date TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS transporter TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS qc_inspector TEXT;
  ALTER TABLE boss_gate_entries ADD COLUMN IF NOT EXISTS qc_remarks TEXT;
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS qc_inspector TEXT;
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS qc_remarks TEXT;
  ALTER TABLE boss_firms ADD COLUMN IF NOT EXISTS billing_address TEXT NOT NULL DEFAULT '';
  ALTER TABLE boss_firms ADD COLUMN IF NOT EXISTS delivery_address TEXT NOT NULL DEFAULT '';
  -- Owner Control (28 Dec 2026): Factory Board floor entries, job stage,
  -- job-worker allowed loss + WhatsApp number, yield machine/operator.
  CREATE TABLE IF NOT EXISTS boss_floor_entries (
    id TEXT PRIMARY KEY, date TEXT NOT NULL,
    job_id TEXT REFERENCES boss_jobs(id),
    machine TEXT NOT NULL, operator TEXT NOT NULL, stage TEXT,
    target_qty NUMERIC NOT NULL DEFAULT 0 CHECK (target_qty >= 0),
    good_qty NUMERIC NOT NULL DEFAULT 0 CHECK (good_qty >= 0),
    reject_qty NUMERIC NOT NULL DEFAULT 0 CHECK (reject_qty >= 0),
    downtime_mins NUMERIC NOT NULL DEFAULT 0 CHECK (downtime_mins >= 0),
    downtime_reason TEXT,
    piece_rate NUMERIC NOT NULL DEFAULT 0 CHECK (piece_rate >= 0),
    advance NUMERIC NOT NULL DEFAULT 0 CHECK (advance >= 0),
    created_by TEXT);
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS stage TEXT;
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS stage_since TEXT;
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS machine TEXT;
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS operator TEXT;
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS target_qty NUMERIC;
  ALTER TABLE boss_jobs ADD COLUMN IF NOT EXISTS done_qty NUMERIC;
  ALTER TABLE boss_challans ADD COLUMN IF NOT EXISTS party_phone TEXT;
  ALTER TABLE boss_challan_lines ADD COLUMN IF NOT EXISTS allowed_loss_pct NUMERIC;
  ALTER TABLE boss_production_receipts ADD COLUMN IF NOT EXISTS machine TEXT;
  ALTER TABLE boss_production_receipts ADD COLUMN IF NOT EXISTS operator TEXT;
  -- Must-fix 29 Dec 2026: machine/operator masters + PO cancel/short-close/amend.
  CREATE TABLE IF NOT EXISTS boss_factory_masters (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    machines JSONB NOT NULL DEFAULT '[]'::jsonb,
    operators JSONB NOT NULL DEFAULT '[]'::jsonb);
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS closure_reason TEXT;
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS closed_by TEXT;
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS closed_date TEXT;
  ALTER TABLE boss_purchase_orders ADD COLUMN IF NOT EXISTS amendments JSONB NOT NULL DEFAULT '[]'::jsonb;
  -- Full accounting (29 Dec 2026): double-entry chart, vouchers, assets.
  CREATE TABLE IF NOT EXISTS boss_accounts (
    id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    account_group TEXT NOT NULL CHECK (account_group IN ('Assets','Liabilities','Capital','Income','Expense')),
    sub_group TEXT NOT NULL DEFAULT '',
    opening_debit NUMERIC NOT NULL DEFAULT 0 CHECK (opening_debit >= 0),
    opening_credit NUMERIC NOT NULL DEFAULT 0 CHECK (opening_credit >= 0),
    party_type TEXT, party_id TEXT, gstin TEXT, credit_days INTEGER,
    is_system BOOLEAN NOT NULL DEFAULT FALSE, deleted BOOLEAN NOT NULL DEFAULT FALSE);
  CREATE TABLE IF NOT EXISTS boss_vouchers (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
    date TEXT NOT NULL, party_account_id TEXT REFERENCES boss_accounts(id),
    narration TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('Draft','Posted','Reversed')),
    source TEXT, source_id TEXT, due_date TEXT,
    tds_rate NUMERIC, tds_amount NUMERIC, round_off NUMERIC,
    reversal_of TEXT, reversed_by TEXT, created_by TEXT, posted_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_voucher_lines (
    voucher_id TEXT NOT NULL REFERENCES boss_vouchers(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL, account_id TEXT NOT NULL REFERENCES boss_accounts(id),
    debit NUMERIC NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit NUMERIC NOT NULL DEFAULT 0 CHECK (credit >= 0),
    gst_rate NUMERIC, hsn TEXT, note TEXT,
    PRIMARY KEY (voucher_id, line_no),
    CHECK (debit = 0 OR credit = 0));
  CREATE TABLE IF NOT EXISTS boss_fixed_assets (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, purchase_date TEXT NOT NULL,
    cost NUMERIC NOT NULL CHECK (cost >= 0),
    method TEXT NOT NULL CHECK (method IN ('WDV','SLM')),
    rate_pct NUMERIC NOT NULL DEFAULT 0, salvage_value NUMERIC,
    account_id TEXT, deleted BOOLEAN NOT NULL DEFAULT FALSE);
  CREATE TABLE IF NOT EXISTS boss_recurring_vouchers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL,
    day_of_month INTEGER NOT NULL DEFAULT 1, party_account_id TEXT,
    narration TEXT NOT NULL DEFAULT '', lines JSONB NOT NULL DEFAULT '[]'::jsonb,
    active BOOLEAN NOT NULL DEFAULT TRUE, last_generated_month TEXT);
  CREATE TABLE IF NOT EXISTS boss_bank_statement_lines (
    id TEXT PRIMARY KEY, date TEXT NOT NULL, narration TEXT NOT NULL DEFAULT '',
    debit NUMERIC NOT NULL DEFAULT 0, credit NUMERIC NOT NULL DEFAULT 0,
    balance NUMERIC, matched_voucher_id TEXT, imported_at TEXT);
  -- Sales Order + E-way bill export (29 Dec 2026).
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS hsn TEXT;
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS gst_rate NUMERIC;
  ALTER TABLE boss_customers ADD COLUMN IF NOT EXISTS pincode TEXT;
  ALTER TABLE boss_firms ADD COLUMN IF NOT EXISTS pincode TEXT;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS sales_order_id TEXT;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS eway_bill_number TEXT;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS eway_valid_till TEXT;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS eway_distance_km NUMERIC;
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS transporter_id TEXT;
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS rate NUMERIC;
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS gst_rate NUMERIC;
  CREATE TABLE IF NOT EXISTS boss_sales_orders (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    customer_id TEXT NOT NULL REFERENCES boss_customers(id),
    customer_order_number TEXT NOT NULL DEFAULT '',
    delivery_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
    advance_received NUMERIC NOT NULL DEFAULT 0 CHECK (advance_received >= 0),
    advance_adjusted NUMERIC NOT NULL DEFAULT 0 CHECK (advance_adjusted >= 0),
    invoiced_taxable NUMERIC NOT NULL DEFAULT 0,
    close_reason TEXT, created_by TEXT, firm_id TEXT, firm_snapshot JSONB);
  CREATE TABLE IF NOT EXISTS boss_sales_order_lines (
    sales_order_id TEXT NOT NULL REFERENCES boss_sales_orders(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    qty NUMERIC NOT NULL CHECK (qty > 0),
    rate NUMERIC NOT NULL DEFAULT 0 CHECK (rate >= 0),
    gst_rate NUMERIC NOT NULL DEFAULT 18,
    dispatched_qty NUMERIC NOT NULL DEFAULT 0
      CHECK (dispatched_qty >= 0 AND dispatched_qty <= qty),
    PRIMARY KEY (sales_order_id, item_id));
  -- Forging Pack (29 Dec 2026): grades A/B/C/D/E, batch production,
  -- packing bori, bill correction, GSTR-2B.
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS weight_per_piece_kg NUMERIC;
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS forging_kind TEXT;
  ALTER TABLE boss_stock_ledger ADD COLUMN IF NOT EXISTS grade_id TEXT;
  ALTER TABLE boss_bom_lines ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'Consumption';
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS grade_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS packing_qty NUMERIC;
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS packing_item_id TEXT;
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS weight_kg NUMERIC;
  ALTER TABLE boss_sales_order_lines ADD COLUMN IF NOT EXISTS grade_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS grade_id TEXT;
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS rate NUMERIC;
  ALTER TABLE boss_sales_returns ADD COLUMN IF NOT EXISTS weight_kg NUMERIC;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS cheque_number TEXT;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS cheque_date TEXT;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS bank_name TEXT;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS payee_name TEXT;
  -- Interconnection fixes (29 Dec 2026): bill link, mismatch, daily
  -- stock journal coverage, auto-post setting.
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS bill_date TEXT;
  ALTER TABLE boss_grns ADD COLUMN IF NOT EXISTS bill_amount NUMERIC;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS ref_number TEXT;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS ref_date TEXT;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS ref_amount NUMERIC;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS bill_received BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS amount_mismatch BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE boss_vouchers ADD COLUMN IF NOT EXISTS covered_ids JSONB;
  ALTER TABLE boss_factory_masters ADD COLUMN IF NOT EXISTS accounting_settings JSONB;
  -- Ek item do grade mein ek hi bill/order par aa sakta hai — PK mein grade.
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='boss_dispatch_lines_pkey' AND array_length(conkey,1)<3) THEN
      ALTER TABLE boss_dispatch_lines DROP CONSTRAINT boss_dispatch_lines_pkey;
      ALTER TABLE boss_dispatch_lines ADD PRIMARY KEY (dispatch_id, item_id, grade_id);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='boss_sales_order_lines_pkey' AND array_length(conkey,1)<3) THEN
      ALTER TABLE boss_sales_order_lines DROP CONSTRAINT boss_sales_order_lines_pkey;
      ALTER TABLE boss_sales_order_lines ADD PRIMARY KEY (sales_order_id, item_id, grade_id);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='boss_bom_lines_pkey' AND array_length(conkey,1)<3) THEN
      ALTER TABLE boss_bom_lines DROP CONSTRAINT boss_bom_lines_pkey;
      ALTER TABLE boss_bom_lines ADD PRIMARY KEY (bom_id, item_id, kind);
    END IF;
  END $$;
  CREATE TABLE IF NOT EXISTS boss_grades (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
    value_rate NUMERIC NOT NULL DEFAULT 0 CHECK (value_rate >= 0),
    sale_rate NUMERIC NOT NULL DEFAULT 0 CHECK (sale_rate >= 0),
    is_rejection BOOLEAN NOT NULL DEFAULT FALSE,
    deleted BOOLEAN NOT NULL DEFAULT FALSE, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_grade_stock (
    id TEXT PRIMARY KEY, date TEXT NOT NULL,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    grade_id TEXT NOT NULL REFERENCES boss_grades(id),
    doc_number TEXT NOT NULL, type TEXT NOT NULL,
    qty_in NUMERIC NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
    qty_out NUMERIC NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
    weight_in_kg NUMERIC NOT NULL DEFAULT 0, weight_out_kg NUMERIC NOT NULL DEFAULT 0,
    value_rate NUMERIC NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
    created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_forging_batches (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    raw_item_id TEXT NOT NULL REFERENCES boss_items(id),
    issue_kg NUMERIC NOT NULL CHECK (issue_kg > 0), raw_rate_per_kg NUMERIC NOT NULL DEFAULT 0,
    output_item_id TEXT NOT NULL REFERENCES boss_items(id),
    outputs JSONB NOT NULL DEFAULT '[]'::jsonb,
    scrap_item_id TEXT, scrap_kg NUMERIC NOT NULL DEFAULT 0, scrap_rate_per_kg NUMERIC NOT NULL DEFAULT 0,
    dust_item_id TEXT, dust_kg NUMERIC NOT NULL DEFAULT 0, dust_rate_per_kg NUMERIC NOT NULL DEFAULT 0,
    burning_loss_kg NUMERIC NOT NULL DEFAULT 0, variance_kg NUMERIC NOT NULL DEFAULT 0,
    variance_pct NUMERIC NOT NULL DEFAULT 0,
    packing_item_id TEXT, packing_qty NUMERIC NOT NULL DEFAULT 0, packing_cost NUMERIC NOT NULL DEFAULT 0,
    bom_used BOOLEAN NOT NULL DEFAULT FALSE, machine TEXT, operator TEXT,
    journal_voucher_id TEXT, created_by TEXT, firm_id TEXT, firm_snapshot JSONB);
  CREATE TABLE IF NOT EXISTS boss_packing_rules (
    id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES boss_items(id),
    packing_item_id TEXT NOT NULL REFERENCES boss_items(id),
    pieces_per_pack NUMERIC NOT NULL CHECK (pieces_per_pack > 0),
    rate_per_pack NUMERIC NOT NULL DEFAULT 0,
    active BOOLEAN NOT NULL DEFAULT TRUE, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_bill_corrections (
    id TEXT PRIMARY KEY, number TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
    dispatch_id TEXT, voucher_id TEXT,
    item_id TEXT NOT NULL REFERENCES boss_items(id),
    from_grade_id TEXT NOT NULL, to_grade_id TEXT NOT NULL,
    qty NUMERIC NOT NULL CHECK (qty > 0),
    old_rate NUMERIC NOT NULL DEFAULT 0, new_rate NUMERIC NOT NULL DEFAULT 0,
    value_difference NUMERIC NOT NULL DEFAULT 0,
    reason TEXT NOT NULL, corrected_by TEXT NOT NULL,
    journal_voucher_id TEXT, created_by TEXT);
  CREATE TABLE IF NOT EXISTS boss_gstr2b_lines (
    id TEXT PRIMARY KEY, supplier_gstin TEXT NOT NULL, supplier_name TEXT NOT NULL DEFAULT '',
    invoice_number TEXT NOT NULL, invoice_date TEXT NOT NULL DEFAULT '',
    taxable_value NUMERIC NOT NULL DEFAULT 0, cgst NUMERIC NOT NULL DEFAULT 0,
    sgst NUMERIC NOT NULL DEFAULT 0, igst NUMERIC NOT NULL DEFAULT 0,
    total_value NUMERIC NOT NULL DEFAULT 0, imported_at TEXT, period TEXT);
  -- Forging 21 modules: heat, die, cutting, fuel/power, QC, PPAP aadi.
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS secondary_unit TEXT;
  ALTER TABLE boss_items ADD COLUMN IF NOT EXISTS theoretical_weight_kg NUMERIC;
  ALTER TABLE boss_grn_lines ADD COLUMN IF NOT EXISTS heat_number TEXT;
  ALTER TABLE boss_grn_lines ADD COLUMN IF NOT EXISTS mill_certificate TEXT;
  ALTER TABLE boss_dispatch_lines ADD COLUMN IF NOT EXISTS heat_number TEXT;
  -- Tax invoice ki jami hui copy + bina-GSTIN customer ka state.
  ALTER TABLE boss_dispatches ADD COLUMN IF NOT EXISTS invoice JSONB;
  ALTER TABLE boss_customers ADD COLUMN IF NOT EXISTS state_code TEXT;
  ALTER TABLE boss_forging_batches ADD COLUMN IF NOT EXISTS heat_number TEXT;
  ALTER TABLE boss_forging_batches ADD COLUMN IF NOT EXISTS die_id TEXT;
  ALTER TABLE boss_forging_batches ADD COLUMN IF NOT EXISTS shift TEXT;
  ALTER TABLE boss_forging_batches ADD COLUMN IF NOT EXISTS furnace TEXT;
  ALTER TABLE boss_forging_batches ADD COLUMN IF NOT EXISTS job_card TEXT;
  CREATE TABLE IF NOT EXISTS boss_forging_ops (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, number TEXT NOT NULL UNIQUE,
    date TEXT NOT NULL, status TEXT, item_id TEXT, customer_id TEXT,
    supplier_id TEXT, grade_id TEXT, machine TEXT, operator TEXT,
    heat_number TEXT, die_id TEXT, batch_number TEXT,
    qty NUMERIC NOT NULL DEFAULT 0, qty2 NUMERIC NOT NULL DEFAULT 0,
    weight_kg NUMERIC NOT NULL DEFAULT 0,
    amount NUMERIC NOT NULL DEFAULT 0, rate NUMERIC NOT NULL DEFAULT 0,
    data JSONB NOT NULL DEFAULT '{}'::jsonb, note TEXT NOT NULL DEFAULT '',
    created_by TEXT);
  `);
}

export async function relationalCounts(client: Q): Promise<Record<string, number>> {
  // One round-trip for all tables (was 20 sequential queries — each query
  // to Neon costs ~250ms from the function region, so this alone was ~5s).
  const sql = RELATIONAL_TABLES.map(
    (t) => `SELECT '${t.replace(/^boss_/, "")}' AS k, count(*)::int AS c FROM ${t}`
  ).join(" UNION ALL ");
  const r = await client.query(sql);
  const counts: Record<string, number> = {};
  for (const row of r.rows) counts[row.k as string] = row.c as number;
  return counts;
}

export function stateCounts(db: DB): Record<string, number> {
  return {
    items: db.items.length, suppliers: db.suppliers.length,
    customers: db.customers.length, jobs: db.jobs.length,
    purchase_requisitions: db.prs.length, purchase_orders: db.pos.length,
    gate_entries: db.gateEntries.length, grns: db.grns.length,
    rejection_notes: db.rejections.length, movements: db.movements.length,
    stock_ledger: db.ledger.length, boms: db.boms.length,
    assembly_jobs: db.assemblyJobs.length,
    production_receipts: db.productionReceipts.length,
    dispatches: db.dispatches.length, finished_serials: db.finishedUnits.length,
    sales_returns: db.salesReturns.length, challans: db.challans.length,
    challan_returns: db.challanReturns.length,
    purchase_returns: db.purchaseReturns.length,
    floor_entries: (db.floorEntries ?? []).length,
    accounts: (db.accounts ?? []).length,
    vouchers: (db.vouchers ?? []).length,
    fixed_assets: (db.fixedAssets ?? []).length,
    recurring_vouchers: (db.recurringVouchers ?? []).length,
    bank_statement_lines: (db.bankStatementLines ?? []).length,
    sales_orders: (db.salesOrders ?? []).length,
    grades: (db.grades ?? []).length,
    grade_stock: (db.gradeStock ?? []).length,
    forging_batches: (db.forgingBatches ?? []).length,
    packing_rules: (db.packingRules ?? []).length,
    bill_corrections: (db.billCorrections ?? []).length,
    gstr2b_lines: (db.gstr2bLines ?? []).length,
    forging_ops: (db.forgingOps ?? []).length,
  };
}

/**
 * Batched multi-row upsert: one query per chunk instead of one query per
 * row. The SQL template is the existing single-row INSERT with $1..$n
 * placeholders inside VALUES (...); we expand it to many value tuples.
 * This was the single biggest save cost: every save re-upserted every row
 * of every table, one round-trip each (~250ms apiece to Neon).
 */
async function upsert(client: Q, sql: string, rows: unknown[][]) {
  if (rows.length === 0) return;
  const cols = rows[0].length;
  const m = sql.match(/VALUES\s*(\([^)]*\))/i);
  if (!m) { for (const row of rows) await client.query(sql, row); return; }
  const tuple = m[1];
  const chunkSize = Math.max(1, Math.floor(30000 / cols));
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const tuples = chunk.map((_, r) =>
      tuple.replace(/\$(\d+)/g, (_, n) => `$${r * cols + Number(n)}`));
    const batched = sql.replace(m[0], `VALUES ${tuples.join(",")}`);
    await client.query(batched, chunk.flat());
  }
}

/** Rows in `next` that are new or changed vs `prev` (by id, JSON compare). */
function changedRows<T extends { id: string }>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev) return next;
  const before = new Map(prev.map((x) => [x.id, JSON.stringify(x)]));
  return next.filter((x) => before.get(x.id) !== JSON.stringify(x));
}
function hasRemoved<T extends { id: string }>(prev: T[] | undefined, next: T[]): boolean {
  if (!prev) return true;
  const ids = new Set(next.map((x) => x.id));
  return prev.some((x) => !ids.has(x.id));
}

/** Write the full state into relational tables inside the caller's transaction. */
export async function syncRelational(
  client: Q, dbIn: DB,
  opts: { forceLedgerRewrite?: boolean; prev?: DB } = {}
) {
  const db = normalizeDB(JSON.parse(JSON.stringify(dbIn)) as DB);
  // Speed: when the previous state is known, only new/changed rows are
  // written. A normal save touches a handful of rows, not the whole DB.
  const prev = opts.prev ? normalizeDB(JSON.parse(JSON.stringify(opts.prev)) as DB) : undefined;
  const ch = <T extends { id: string }>(key: keyof DB, next: T[]): T[] =>
    changedRows(prev?.[key] as T[] | undefined, next);
  if (opts.forceLedgerRewrite) {
    await client.query("SELECT set_config('boss.allow_ledger_rewrite', 'on', true)");
    // Demo reset / niche switch: purana data poora saaf karo, warna naye
    // niche ke item codes purane codes se takra kar unique-key error dete
    // hain. Users/sessions/audit/backup tables ko haath nahi lagta.
    await client.query(`TRUNCATE
      boss_purchase_return_lines, boss_challan_return_lines, boss_challan_lines,
      boss_dispatch_lines, boss_production_receipt_lines, boss_bom_lines,
      boss_rejection_lines, boss_grn_lines, boss_gate_entry_lines,
      boss_purchase_order_lines, boss_stock_ledger, boss_movements,
      boss_purchase_returns, boss_challan_returns, boss_sales_returns,
      boss_finished_serials, boss_challans, boss_dispatches,
      boss_production_receipts, boss_assembly_jobs, boss_boms,
      boss_rejection_notes, boss_grns, boss_gate_entries, boss_purchase_orders,
      boss_floor_entries, boss_purchase_requisitions, boss_jobs, boss_customers,
      boss_suppliers, boss_items, boss_firms, boss_factory_masters, boss_document_sequences,
      boss_voucher_lines, boss_vouchers, boss_accounts, boss_fixed_assets,
      boss_recurring_vouchers, boss_bank_statement_lines,
      boss_sales_order_lines, boss_sales_orders,
      boss_grade_stock, boss_forging_batches, boss_bill_corrections,
      boss_gstr2b_lines, boss_packing_rules, boss_grades, boss_forging_ops
      RESTART IDENTITY CASCADE`);
  }

  // Parents first (FK order).
  await upsert(client,
    `INSERT INTO boss_firms (id,name,address,gstin,state,state_code,pan,phone,email,bank_details,terms,is_default,deleted,billing_address,delivery_address,pincode)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,address=EXCLUDED.address,gstin=EXCLUDED.gstin,state=EXCLUDED.state,state_code=EXCLUDED.state_code,pan=EXCLUDED.pan,phone=EXCLUDED.phone,email=EXCLUDED.email,bank_details=EXCLUDED.bank_details,terms=EXCLUDED.terms,is_default=EXCLUDED.is_default,deleted=EXCLUDED.deleted,billing_address=EXCLUDED.billing_address,delivery_address=EXCLUDED.delivery_address,pincode=EXCLUDED.pincode`,
    ch("firms", db.firms).map((f) => [f.id, f.name, f.billingAddress || f.address, f.gstin, f.state, f.stateCode, f.pan, f.phone, f.email, f.bankDetails, f.terms, !!f.isDefault, !!f.deleted, f.billingAddress || f.address || "", f.deliveryAddress || "", f.pincode ?? null]));
  await upsert(client,
    `INSERT INTO boss_items (id,code,name,category,unit,rate,reorder_level,reorder_qty,moq,bin_location,store_number,delivery_days,safety_stock,avg_daily_use,issue_type,deleted,hsn,gst_rate,weight_per_piece_kg,forging_kind,secondary_unit,theoretical_weight_kg)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
     ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,category=EXCLUDED.category,unit=EXCLUDED.unit,rate=EXCLUDED.rate,reorder_level=EXCLUDED.reorder_level,reorder_qty=EXCLUDED.reorder_qty,moq=EXCLUDED.moq,bin_location=EXCLUDED.bin_location,store_number=EXCLUDED.store_number,delivery_days=EXCLUDED.delivery_days,safety_stock=EXCLUDED.safety_stock,avg_daily_use=EXCLUDED.avg_daily_use,issue_type=EXCLUDED.issue_type,deleted=EXCLUDED.deleted,hsn=EXCLUDED.hsn,gst_rate=EXCLUDED.gst_rate,weight_per_piece_kg=EXCLUDED.weight_per_piece_kg,forging_kind=EXCLUDED.forging_kind,secondary_unit=EXCLUDED.secondary_unit,theoretical_weight_kg=EXCLUDED.theoretical_weight_kg`,
    ch("items", db.items).map((i) => [i.id, i.code, i.name, i.category, i.unit, i.rate, i.reorderLevel, i.reorderQty, i.moq, i.binLocation, (i.storeNumber ?? "").trim(), i.deliveryDays, i.safetyStock, i.avgDailyUse, i.issueType, !!i.deleted, i.hsn ?? null, i.gstRate ?? null, i.weightPerPieceKg ?? null, i.forgingKind ?? null, i.secondaryUnit ?? null, i.theoreticalWeightKg ?? null]));
  await upsert(client,
    `INSERT INTO boss_suppliers (id,name,gst,address,phone,email,whatsapp,deleted) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,gst=EXCLUDED.gst,address=EXCLUDED.address,phone=EXCLUDED.phone,email=EXCLUDED.email,whatsapp=EXCLUDED.whatsapp,deleted=EXCLUDED.deleted`,
    ch("suppliers", db.suppliers).map((x) => [x.id, x.name, x.gst, x.address, x.phone, x.email, x.whatsapp ?? "", !!x.deleted]));
  await upsert(client,
    `INSERT INTO boss_customers (id,name,gst,address,phone,email,deleted,pincode,state_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,gst=EXCLUDED.gst,address=EXCLUDED.address,phone=EXCLUDED.phone,email=EXCLUDED.email,deleted=EXCLUDED.deleted,pincode=EXCLUDED.pincode,state_code=EXCLUDED.state_code`,
    ch("customers", db.customers).map((x) => [x.id, x.name, x.gst, x.address, x.phone, x.email, !!x.deleted, x.pincode ?? null, x.stateCode ?? null]));
  await upsert(client,
    `INSERT INTO boss_jobs (id,code,name,customer,status,deleted,firm_id,stage,stage_since,machine,operator,target_qty,done_qty) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,customer=EXCLUDED.customer,status=EXCLUDED.status,deleted=EXCLUDED.deleted,firm_id=EXCLUDED.firm_id,stage=EXCLUDED.stage,stage_since=EXCLUDED.stage_since,machine=EXCLUDED.machine,operator=EXCLUDED.operator,target_qty=EXCLUDED.target_qty,done_qty=EXCLUDED.done_qty`,
    ch("jobs", db.jobs).map((j) => [j.id, j.code, j.name, j.customer, j.status, !!j.deleted, j.firmId ?? null, j.stage ?? null, j.stageSince ?? null, j.machine ?? null, j.operator ?? null, j.targetQty ?? null, j.doneQty ?? null]));
  await upsert(client,
    `INSERT INTO boss_purchase_requisitions (id,number,date,item_id,qty,requested_by,reason,status,auto,created_by,decided_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,decided_by=EXCLUDED.decided_by`,
    ch("prs", db.prs).map((p) => [p.id, p.number, p.date, p.itemId, p.qty, p.requestedBy, p.reason, p.status, !!p.auto, p.createdBy ?? null, p.decidedBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_purchase_orders (id,number,date,supplier_id,pr_id,expected_date,status,approved_by,created_by,direct_reason,firm_id,firm_snapshot,closure_reason,closed_by,closed_date,amendments)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16::jsonb)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,expected_date=EXCLUDED.expected_date,approved_by=EXCLUDED.approved_by,direct_reason=EXCLUDED.direct_reason,closure_reason=EXCLUDED.closure_reason,closed_by=EXCLUDED.closed_by,closed_date=EXCLUDED.closed_date,amendments=EXCLUDED.amendments`,
    ch("pos", db.pos).map((p) => [p.id, p.number, p.date, p.supplierId, p.prId ?? null, p.expectedDate, p.status, p.approvedBy, p.createdBy ?? null, p.directReason ?? null, p.firmId ?? null, p.firmSnapshot ? JSON.stringify(p.firmSnapshot) : null, p.closureReason ?? null, p.closedBy ?? null, p.closedDate ?? null, JSON.stringify(p.amendments ?? [])]));
  await upsert(client,
    `INSERT INTO boss_gate_entries (id,number,date,po_id,supplier_invoice,vehicle,status,created_by,kind,replacement_for_rejection_id,replacement_for_purchase_return_id,firm_id,firm_snapshot,invoice_date,transporter,qc_inspector,qc_remarks)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16,$17) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,qc_inspector=EXCLUDED.qc_inspector,qc_remarks=EXCLUDED.qc_remarks`,
    ch("gateEntries", db.gateEntries).map((g) => [g.id, g.number, g.date, g.poId, g.supplierInvoice, g.vehicle, g.status, g.createdBy ?? null, g.kind ?? "Normal", g.replacementForRejectionId ?? null, g.replacementForPurchaseReturnId ?? null, g.firmId ?? null, g.firmSnapshot ? JSON.stringify(g.firmSnapshot) : null, g.invoiceDate ?? null, g.transporter ?? null, g.qcInspector ?? null, g.qcRemarks ?? null]));
  await upsert(client,
    `INSERT INTO boss_grns (id,number,date,po_id,gate_entry_id,bill_received,bill_number,bill_received_date,created_by,firm_id,firm_snapshot,qc_inspector,qc_remarks,bill_date,bill_amount)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15)
     ON CONFLICT (id) DO UPDATE SET bill_received=EXCLUDED.bill_received,bill_number=EXCLUDED.bill_number,bill_received_date=EXCLUDED.bill_received_date,bill_date=EXCLUDED.bill_date,bill_amount=EXCLUDED.bill_amount`,
    ch("grns", db.grns).map((g) => [g.id, g.number, g.date, g.poId, g.gateEntryId, !!g.billReceived, g.billNumber ?? null, g.billReceivedDate ?? null, g.createdBy ?? null, g.firmId ?? null, g.firmSnapshot ? JSON.stringify(g.firmSnapshot) : null, g.qcInspector ?? null, g.qcRemarks ?? null, g.billDate ?? null, g.billAmount ?? null]));
  await upsert(client,
    `INSERT INTO boss_rejection_notes (id,number,date,grn_id,po_id,created_by,gate_entry_id,challan_id,debit_note_number,debit_note_date,debit_note_amount,firm_id,firm_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
     ON CONFLICT (id) DO UPDATE SET challan_id=EXCLUDED.challan_id,debit_note_number=EXCLUDED.debit_note_number,debit_note_date=EXCLUDED.debit_note_date,debit_note_amount=EXCLUDED.debit_note_amount`,
    ch("rejections", db.rejections).map((r) => [r.id, r.number, r.date, r.grnId, r.poId, r.createdBy ?? null, r.gateEntryId ?? null, r.challanId ?? null, r.debitNoteNumber ?? null, r.debitNoteDate ?? null, r.debitNoteAmount ?? null, r.firmId ?? null, r.firmSnapshot ? JSON.stringify(r.firmSnapshot) : null]));
  await upsert(client,
    `INSERT INTO boss_movements (id,number,date,type,item_id,qty,job_id,receiver,department,reason,ref_doc,created_by,firm_id,firm_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb) ON CONFLICT (id) DO NOTHING`,
    ch("movements", db.movements).map((m) => [m.id, m.number, m.date, m.type, m.itemId, m.qty, m.jobId ?? null, m.receiver ?? null, m.department ?? null, m.reason ?? null, m.refDoc ?? null, m.createdBy ?? null, m.firmId ?? null, m.firmSnapshot ? JSON.stringify(m.firmSnapshot) : null]));
  // Ledger: insert-only (trigger blocks update/delete). Force mode replaces.
  if (opts.forceLedgerRewrite) await client.query("DELETE FROM boss_stock_ledger");
  await upsert(client,
    `INSERT INTO boss_stock_ledger (id,date,item_id,doc_number,type,qty_in,qty_out,note,created_by,grade_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
    ch("ledger", db.ledger).map((e) => [e.id, e.date, e.itemId, e.docNumber, e.type, e.qtyIn, e.qtyOut, e.note, e.createdBy ?? null, e.gradeId ?? null]));
  await upsert(client,
    `INSERT INTO boss_boms (id,item_id,note,created_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (id) DO UPDATE SET item_id=EXCLUDED.item_id,note=EXCLUDED.note`,
    ch("boms", db.boms).map((b) => [b.id, b.itemId, b.note ?? null, b.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_assembly_jobs (id,number,date,item_id,qty,status,created_by,firm_id,firm_snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status`,
    ch("assemblyJobs", db.assemblyJobs).map((a) => [a.id, a.number, a.date, a.itemId, a.qty, a.status, a.createdBy ?? null, a.firmId ?? null, a.firmSnapshot ? JSON.stringify(a.firmSnapshot) : null]));
  await upsert(client,
    `INSERT INTO boss_production_receipts (id,number,date,assembly_job_id,item_id,qty,variance_note,created_by,override_reason,machine,operator)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
    ch("productionReceipts", db.productionReceipts).map((r) => [r.id, r.number, r.date, r.assemblyJobId, r.itemId, r.qty, r.varianceNote ?? null, r.createdBy ?? null, r.overrideReason ?? null, r.machine ?? null, r.operator ?? null]));
  await upsert(client,
    `INSERT INTO boss_sales_orders (id,number,date,customer_id,customer_order_number,delivery_date,status,advance_received,advance_adjusted,invoiced_taxable,close_reason,created_by,firm_id,firm_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
     ON CONFLICT (id) DO UPDATE SET customer_order_number=EXCLUDED.customer_order_number,delivery_date=EXCLUDED.delivery_date,status=EXCLUDED.status,advance_received=EXCLUDED.advance_received,advance_adjusted=EXCLUDED.advance_adjusted,invoiced_taxable=EXCLUDED.invoiced_taxable,close_reason=EXCLUDED.close_reason`,
    ch("salesOrders", db.salesOrders ?? []).map((o) => [o.id, o.number, o.date, o.customerId, o.customerOrderNumber, o.deliveryDate, o.status, o.advanceReceived || 0, o.advanceAdjusted || 0, o.invoicedTaxable || 0, o.closeReason ?? null, o.createdBy ?? null, o.firmId ?? null, o.firmSnapshot ? JSON.stringify(o.firmSnapshot) : null]));
  await upsert(client,
    `INSERT INTO boss_dispatches (id,number,date,customer_id,order_number,transporter,lr_number,vehicle,invoiced,invoice_number,invoiced_date,created_by,firm_id,firm_snapshot,sales_order_id,eway_bill_number,eway_valid_till,eway_distance_km,transporter_id,invoice)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20::jsonb)
     ON CONFLICT (id) DO UPDATE SET invoiced=EXCLUDED.invoiced,invoice_number=EXCLUDED.invoice_number,invoiced_date=EXCLUDED.invoiced_date,eway_bill_number=EXCLUDED.eway_bill_number,eway_valid_till=EXCLUDED.eway_valid_till,eway_distance_km=EXCLUDED.eway_distance_km,transporter_id=EXCLUDED.transporter_id,invoice=EXCLUDED.invoice,transporter=EXCLUDED.transporter,lr_number=EXCLUDED.lr_number,vehicle=EXCLUDED.vehicle`,
    ch("dispatches", db.dispatches).map((d) => [d.id, d.number, d.date, d.customerId, d.orderNumber, d.transporter, d.lrNumber, d.vehicle, !!d.invoiced, d.invoiceNumber ?? null, d.invoicedDate ?? null, d.createdBy ?? null, d.firmId ?? null, d.firmSnapshot ? JSON.stringify(d.firmSnapshot) : null, d.salesOrderId ?? null, d.ewayBillNumber ?? null, d.ewayValidTill ?? null, d.ewayDistanceKm ?? null, d.transporterId ?? null, d.invoice ? JSON.stringify(d.invoice) : null]));
  await upsert(client,
    `INSERT INTO boss_finished_serials (id,item_id,serial,test_report,test_date,warranty_start,status,customer_id,dispatch_id,dispatch_date,created_by,firm_id,firm_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,customer_id=EXCLUDED.customer_id,dispatch_id=EXCLUDED.dispatch_id,dispatch_date=EXCLUDED.dispatch_date`,
    ch("finishedUnits", db.finishedUnits).map((u) => [u.id, u.itemId, u.serial, u.testReport, u.testDate, u.warrantyStart, u.status, u.customerId ?? null, u.dispatchId ?? null, u.dispatchDate ?? null, u.createdBy ?? null, u.firmId ?? null, u.firmSnapshot ? JSON.stringify(u.firmSnapshot) : null]));
  await upsert(client,
    `INSERT INTO boss_sales_returns (id,number,date,customer_id,item_id,qty,serial,reason,status,created_by,dispatch_id,firm_id,firm_snapshot,grade_id,rate,weight_kg)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status`,
    ch("salesReturns", db.salesReturns).map((r) => [r.id, r.number, r.date, r.customerId, r.itemId, r.qty, r.serial ?? null, r.reason, r.status, r.createdBy ?? null, r.dispatchId ?? null, r.firmId ?? null, r.firmSnapshot ? JSON.stringify(r.firmSnapshot) : null, r.gradeId ?? null, r.rate ?? null, r.weightKg ?? null]));
  await upsert(client,
    `INSERT INTO boss_challans (id,number,date,kind,purpose,party_name,party_type,expected_return_date,status,created_by,rejection_id,purchase_return_id,machining_bill_number,machining_bill_amount,machining_bill_date,machining_bill_received,firm_id,firm_snapshot,party_phone)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,machining_bill_number=EXCLUDED.machining_bill_number,machining_bill_amount=EXCLUDED.machining_bill_amount,machining_bill_date=EXCLUDED.machining_bill_date,machining_bill_received=EXCLUDED.machining_bill_received,party_phone=EXCLUDED.party_phone`,
    ch("challans", db.challans).map((c) => [c.id, c.number, c.date, c.kind, c.purpose, c.partyName, c.partyType, c.expectedReturnDate, c.status, c.createdBy ?? null, c.rejectionId ?? null, c.purchaseReturnId ?? null, c.machiningBillNumber ?? null, c.machiningBillAmount ?? null, c.machiningBillDate ?? null, !!c.machiningBillReceived, c.firmId ?? null, c.firmSnapshot ? JSON.stringify(c.firmSnapshot) : null, c.partyPhone ?? null]));
  await upsert(client,
    `INSERT INTO boss_challan_returns (id,number,date,challan_id,note,created_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
    ch("challanReturns", db.challanReturns).map((r) => [r.id, r.number, r.date, r.challanId, r.note ?? null, r.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_purchase_returns (id,number,date,grn_id,supplier_id,reason,created_by,challan_id,debit_note_number,debit_note_date,debit_note_amount,firm_id,firm_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
     ON CONFLICT (id) DO UPDATE SET challan_id=EXCLUDED.challan_id,debit_note_number=EXCLUDED.debit_note_number,debit_note_date=EXCLUDED.debit_note_date,debit_note_amount=EXCLUDED.debit_note_amount`,
    ch("purchaseReturns", db.purchaseReturns).map((r) => [r.id, r.number, r.date, r.grnId, r.supplierId, r.reason, r.createdBy ?? null, r.challanId ?? null, r.debitNoteNumber ?? null, r.debitNoteDate ?? null, r.debitNoteAmount ?? null, r.firmId ?? null, r.firmSnapshot ? JSON.stringify(r.firmSnapshot) : null]));

  await upsert(client,
    `INSERT INTO boss_floor_entries (id,date,job_id,machine,operator,stage,target_qty,good_qty,reject_qty,downtime_mins,downtime_reason,piece_rate,advance,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (id) DO UPDATE SET date=EXCLUDED.date,job_id=EXCLUDED.job_id,machine=EXCLUDED.machine,operator=EXCLUDED.operator,stage=EXCLUDED.stage,target_qty=EXCLUDED.target_qty,good_qty=EXCLUDED.good_qty,reject_qty=EXCLUDED.reject_qty,downtime_mins=EXCLUDED.downtime_mins,downtime_reason=EXCLUDED.downtime_reason,piece_rate=EXCLUDED.piece_rate,advance=EXCLUDED.advance`,
    ch("floorEntries", db.floorEntries ?? []).map((e) => [e.id, e.date, e.jobId ?? null, e.machine, e.operator, e.stage ?? null, e.targetQty, e.goodQty, e.rejectQty, e.downtimeMins, e.downtimeReason ?? null, e.pieceRate, e.advance ?? 0, e.createdBy ?? null]));

  await client.query(
    `INSERT INTO boss_factory_masters (id, machines, operators, accounting_settings)
     VALUES (1, $1::jsonb, $2::jsonb, $3::jsonb)
     ON CONFLICT (id) DO UPDATE SET machines=EXCLUDED.machines,
       operators=EXCLUDED.operators, accounting_settings=EXCLUDED.accounting_settings`,
    [JSON.stringify(db.machines ?? []), JSON.stringify(db.operators ?? []),
     JSON.stringify(db.accountingSettings ?? { autoPostDrafts: false })]);

  // Accounting parents (accounts pehle, phir vouchers).
  await upsert(client,
    `INSERT INTO boss_accounts (id,code,name,account_group,sub_group,opening_debit,opening_credit,party_type,party_id,gstin,credit_days,is_system,deleted)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,account_group=EXCLUDED.account_group,sub_group=EXCLUDED.sub_group,opening_debit=EXCLUDED.opening_debit,opening_credit=EXCLUDED.opening_credit,party_type=EXCLUDED.party_type,party_id=EXCLUDED.party_id,gstin=EXCLUDED.gstin,credit_days=EXCLUDED.credit_days,is_system=EXCLUDED.is_system,deleted=EXCLUDED.deleted`,
    // Accounts hamesha saare upsert karo: ensureChart load par memory mein
    // party account bana deta hai, prev-diff use "unchanged" samajh kar
    // skip kar deta tha aur voucher FK fail ho jata tha (29 Dec live bug).
    (db.accounts ?? []).map((a) => [a.id, a.code, a.name, a.group, a.subGroup, a.openingDebit || 0, a.openingCredit || 0, a.partyType ?? null, a.partyId ?? null, a.gstin ?? null, a.creditDays ?? null, !!a.isSystem, !!a.deleted]));
  await upsert(client,
    `INSERT INTO boss_vouchers (id,number,type,date,party_account_id,narration,status,source,source_id,due_date,tds_rate,tds_amount,round_off,reversal_of,reversed_by,created_by,posted_by,cheque_number,cheque_date,bank_name,payee_name,ref_number,ref_date,ref_amount,bill_received,amount_mismatch,covered_ids)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb)
     ON CONFLICT (id) DO UPDATE SET number=EXCLUDED.number,type=EXCLUDED.type,date=EXCLUDED.date,party_account_id=EXCLUDED.party_account_id,narration=EXCLUDED.narration,status=EXCLUDED.status,source=EXCLUDED.source,source_id=EXCLUDED.source_id,due_date=EXCLUDED.due_date,tds_rate=EXCLUDED.tds_rate,tds_amount=EXCLUDED.tds_amount,round_off=EXCLUDED.round_off,reversal_of=EXCLUDED.reversal_of,reversed_by=EXCLUDED.reversed_by,posted_by=EXCLUDED.posted_by,cheque_number=EXCLUDED.cheque_number,cheque_date=EXCLUDED.cheque_date,bank_name=EXCLUDED.bank_name,payee_name=EXCLUDED.payee_name,ref_number=EXCLUDED.ref_number,ref_date=EXCLUDED.ref_date,ref_amount=EXCLUDED.ref_amount,bill_received=EXCLUDED.bill_received,amount_mismatch=EXCLUDED.amount_mismatch,covered_ids=EXCLUDED.covered_ids`,
    ch("vouchers", db.vouchers ?? []).map((v) => [v.id, v.number, v.type, v.date, v.partyAccountId ?? null, v.narration, v.status, v.source ?? null, v.sourceId ?? null, v.dueDate ?? null, v.tdsRate ?? null, v.tdsAmount ?? null, v.roundOff ?? null, v.reversalOf ?? null, v.reversedBy ?? null, v.createdBy ?? null, v.postedBy ?? null, v.chequeNumber ?? null, v.chequeDate ?? null, v.bankName ?? null, v.payeeName ?? null, v.refNumber ?? null, v.refDate ?? null, v.refAmount ?? null, !!v.billReceived, !!v.amountMismatch, v.coveredIds ? JSON.stringify(v.coveredIds) : null]));
  await upsert(client,
    `INSERT INTO boss_fixed_assets (id,name,purchase_date,cost,method,rate_pct,salvage_value,account_id,deleted)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,purchase_date=EXCLUDED.purchase_date,cost=EXCLUDED.cost,method=EXCLUDED.method,rate_pct=EXCLUDED.rate_pct,salvage_value=EXCLUDED.salvage_value,account_id=EXCLUDED.account_id,deleted=EXCLUDED.deleted`,
    ch("fixedAssets", db.fixedAssets ?? []).map((a) => [a.id, a.name, a.purchaseDate, a.cost, a.method, a.ratePct, a.salvageValue ?? null, a.accountId ?? null, !!a.deleted]));
  await upsert(client,
    `INSERT INTO boss_recurring_vouchers (id,name,type,day_of_month,party_account_id,narration,lines,active,last_generated_month)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,type=EXCLUDED.type,day_of_month=EXCLUDED.day_of_month,party_account_id=EXCLUDED.party_account_id,narration=EXCLUDED.narration,lines=EXCLUDED.lines,active=EXCLUDED.active,last_generated_month=EXCLUDED.last_generated_month`,
    ch("recurringVouchers", db.recurringVouchers ?? []).map((r) => [r.id, r.name, r.type, r.dayOfMonth, r.partyAccountId ?? null, r.narration, JSON.stringify(r.lines), !!r.active, r.lastGeneratedMonth ?? null]));
  await upsert(client,
    `INSERT INTO boss_bank_statement_lines (id,date,narration,debit,credit,balance,matched_voucher_id,imported_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET date=EXCLUDED.date,narration=EXCLUDED.narration,debit=EXCLUDED.debit,credit=EXCLUDED.credit,balance=EXCLUDED.balance,matched_voucher_id=EXCLUDED.matched_voucher_id,imported_at=EXCLUDED.imported_at`,
    ch("bankStatementLines", db.bankStatementLines ?? []).map((l) => [l.id, l.date, l.narration, l.debit, l.credit, l.balance ?? null, l.matchedVoucherId ?? null, l.importedAt ?? null]));

  // Forging Pack tables (grades pehle — grade stock FK usi par hai).
  await upsert(client,
    `INSERT INTO boss_grades (id,code,name,value_rate,sale_rate,is_rejection,deleted,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,value_rate=EXCLUDED.value_rate,sale_rate=EXCLUDED.sale_rate,is_rejection=EXCLUDED.is_rejection,deleted=EXCLUDED.deleted`,
    ch("grades", db.grades ?? []).map((g) => [g.id, g.code, g.name, g.valueRate || 0, g.saleRate || 0, !!g.isRejection, !!g.deleted, g.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_grade_stock (id,date,item_id,grade_id,doc_number,type,qty_in,qty_out,weight_in_kg,weight_out_kg,value_rate,note,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
    ch("gradeStock", db.gradeStock ?? []).map((e) => [e.id, e.date, e.itemId, e.gradeId, e.docNumber, e.type, e.qtyIn, e.qtyOut, e.weightInKg, e.weightOutKg, e.valueRate, e.note, e.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_forging_batches (id,number,date,raw_item_id,issue_kg,raw_rate_per_kg,output_item_id,outputs,scrap_item_id,scrap_kg,scrap_rate_per_kg,dust_item_id,dust_kg,dust_rate_per_kg,burning_loss_kg,variance_kg,variance_pct,packing_item_id,packing_qty,packing_cost,bom_used,machine,operator,journal_voucher_id,created_by,firm_id,firm_snapshot,heat_number,die_id,shift,furnace,job_card)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb,$28,$29,$30,$31,$32)
     ON CONFLICT (id) DO NOTHING`,
    ch("forgingBatches", db.forgingBatches ?? []).map((b) => [b.id, b.number, b.date, b.rawItemId, b.issueKg, b.rawRatePerKg, b.outputItemId, JSON.stringify(b.outputs), b.scrapItemId ?? null, b.scrapKg, b.scrapRatePerKg, b.dustItemId ?? null, b.dustKg, b.dustRatePerKg, b.burningLossKg, b.varianceKg, b.variancePct, b.packingItemId ?? null, b.packingQty, b.packingCost, !!b.bomUsed, b.machine ?? null, b.operator ?? null, b.journalVoucherId ?? null, b.createdBy ?? null, b.firmId ?? null, b.firmSnapshot ? JSON.stringify(b.firmSnapshot) : null, b.heatNumber ?? null, b.dieId ?? null, b.shift ?? null, b.furnace ?? null, b.jobCard ?? null]));
  await upsert(client,
    `INSERT INTO boss_packing_rules (id,item_id,packing_item_id,pieces_per_pack,rate_per_pack,active,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO UPDATE SET item_id=EXCLUDED.item_id,packing_item_id=EXCLUDED.packing_item_id,pieces_per_pack=EXCLUDED.pieces_per_pack,rate_per_pack=EXCLUDED.rate_per_pack,active=EXCLUDED.active`,
    ch("packingRules", db.packingRules ?? []).map((r) => [r.id, r.itemId, r.packingItemId, r.piecesPerPack, r.ratePerPack, !!r.active, r.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_bill_corrections (id,number,date,dispatch_id,voucher_id,item_id,from_grade_id,to_grade_id,qty,old_rate,new_rate,value_difference,reason,corrected_by,journal_voucher_id,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO NOTHING`,
    ch("billCorrections", db.billCorrections ?? []).map((c) => [c.id, c.number, c.date, c.dispatchId ?? null, c.voucherId ?? null, c.itemId, c.fromGradeId, c.toGradeId, c.qty, c.oldRate, c.newRate, c.valueDifference, c.reason, c.correctedBy, c.journalVoucherId ?? null, c.createdBy ?? null]));
  await upsert(client,
    `INSERT INTO boss_gstr2b_lines (id,supplier_gstin,supplier_name,invoice_number,invoice_date,taxable_value,cgst,sgst,igst,total_value,imported_at,period)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`,
    ch("gstr2bLines", db.gstr2bLines ?? []).map((l) => [l.id, l.supplierGstin, l.supplierName, l.invoiceNumber, l.invoiceDate, l.taxableValue, l.cgst, l.sgst, l.igst, l.totalValue, l.importedAt, l.period ?? null]));
  await upsert(client,
    `INSERT INTO boss_forging_ops (id,kind,number,date,status,item_id,customer_id,supplier_id,grade_id,machine,operator,heat_number,die_id,batch_number,qty,qty2,weight_kg,amount,rate,data,note,created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22)
     ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,qty=EXCLUDED.qty,qty2=EXCLUDED.qty2,weight_kg=EXCLUDED.weight_kg,amount=EXCLUDED.amount,rate=EXCLUDED.rate,data=EXCLUDED.data,note=EXCLUDED.note`,
    ch("forgingOps", db.forgingOps ?? []).map((o) => [o.id, o.kind, o.number, o.date, o.status ?? null, o.itemId ?? null, o.customerId ?? null, o.supplierId ?? null, o.gradeId ?? null, o.machine ?? null, o.operator ?? null, o.heatNumber ?? null, o.dieId ?? null, o.batchNumber ?? null, o.qty, o.qty2, o.weightKg, o.amount, o.rate, JSON.stringify(o.data ?? {}), o.note, o.createdBy ?? null]));

  // Lines: replace per parent (received/returned quantities legitimately change).
  const lines = async (table: string, parentCol: string, parentId: string, sql: string, rows: unknown[][]) => {
    await client.query(`DELETE FROM ${table} WHERE ${parentCol} = $1`, [parentId]);
    await upsert(client, sql, rows);
  };
  for (const p of ch("pos", db.pos)) await lines("boss_purchase_order_lines", "po_id", p.id,
    `INSERT INTO boss_purchase_order_lines (po_id,item_id,qty,rate,received_qty) VALUES ($1,$2,$3,$4,$5)`,
    p.lines.map((l) => [p.id, l.itemId, l.qty, l.rate, l.receivedQty]));
  for (const g of ch("gateEntries", db.gateEntries)) await lines("boss_gate_entry_lines", "gate_entry_id", g.id,
    `INSERT INTO boss_gate_entry_lines (gate_entry_id,item_id,qty) VALUES ($1,$2,$3)`,
    g.lines.map((l) => [g.id, l.itemId, l.qty]));
  for (const g of ch("grns", db.grns)) await lines("boss_grn_lines", "grn_id", g.id,
    `INSERT INTO boss_grn_lines (grn_id,item_id,accepted_qty,rejected_qty,heat_number,mill_certificate) VALUES ($1,$2,$3,$4,$5,$6)`,
    g.lines.map((l) => [g.id, l.itemId, l.acceptedQty, l.rejectedQty, l.heatNumber ?? null, l.millCertificate ?? null]));
  for (const r of ch("rejections", db.rejections)) await lines("boss_rejection_lines", "rejection_id", r.id,
    `INSERT INTO boss_rejection_lines (rejection_id,item_id,qty,fault) VALUES ($1,$2,$3,$4)`,
    r.lines.map((l) => [r.id, l.itemId, l.qty, l.fault]));
  for (const b of ch("boms", db.boms)) await lines("boss_bom_lines", "bom_id", b.id,
    `INSERT INTO boss_bom_lines (bom_id,item_id,qty_per_unit,kind) VALUES ($1,$2,$3,$4)`,
    b.lines.map((l) => [b.id, l.itemId, l.qtyPerUnit, l.kind ?? "Consumption"]));
  for (const r of ch("productionReceipts", db.productionReceipts)) await lines("boss_production_receipt_lines", "receipt_id", r.id,
    `INSERT INTO boss_production_receipt_lines (receipt_id,item_id,qty_used,bom_qty,issued_qty) VALUES ($1,$2,$3,$4,$5)`,
    r.lines.map((l) => [r.id, l.itemId, l.qtyUsed, l.bomQty, l.issuedQty]));
  for (const d of ch("dispatches", db.dispatches)) await lines("boss_dispatch_lines", "dispatch_id", d.id,
    `INSERT INTO boss_dispatch_lines (dispatch_id,item_id,qty,serials,rate,gst_rate,grade_id,packing_qty,packing_item_id,weight_kg,heat_number) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11)`,
    d.lines.map((l) => [d.id, l.itemId, l.qty, JSON.stringify(l.serials), l.rate ?? null, l.gstRate ?? null, l.gradeId ?? "", l.packingQty ?? null, l.packingItemId ?? null, l.weightKg ?? null, l.heatNumber ?? null]));
  for (const o of ch("salesOrders", db.salesOrders ?? [])) await lines("boss_sales_order_lines", "sales_order_id", o.id,
    `INSERT INTO boss_sales_order_lines (sales_order_id,item_id,qty,rate,gst_rate,dispatched_qty,grade_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    o.lines.map((l) => [o.id, l.itemId, l.qty, l.rate, l.gstRate, l.dispatchedQty, l.gradeId ?? ""]));
  for (const c of ch("challans", db.challans)) await lines("boss_challan_lines", "challan_id", c.id,
    `INSERT INTO boss_challan_lines (challan_id,item_id,qty,returned_qty,scrapped_qty,return_item_id,allowed_loss_pct) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    c.lines.map((l) => [c.id, l.itemId, l.qty, l.returnedQty, l.scrappedQty, l.returnItemId ?? null, l.allowedLossPct ?? null]));
  for (const r of ch("challanReturns", db.challanReturns)) await lines("boss_challan_return_lines", "return_id", r.id,
    `INSERT INTO boss_challan_return_lines (return_id,item_id,accepted_qty,scrapped_qty,return_item_id) VALUES ($1,$2,$3,$4,$5)`,
    r.lines.map((l) => [r.id, l.itemId, l.acceptedQty, l.scrappedQty, l.returnItemId ?? null]));
  for (const v of ch("vouchers", db.vouchers ?? [])) await lines("boss_voucher_lines", "voucher_id", v.id,
    `INSERT INTO boss_voucher_lines (voucher_id,line_no,account_id,debit,credit,gst_rate,hsn,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    v.lines.map((l, i) => [v.id, i + 1, l.accountId, l.debit, l.credit, l.gstRate ?? null, l.hsn ?? null, l.note ?? null]));
  for (const r of ch("purchaseReturns", db.purchaseReturns)) await lines("boss_purchase_return_lines", "return_id", r.id,
    `INSERT INTO boss_purchase_return_lines (return_id,item_id,qty) VALUES ($1,$2,$3)`,
    r.lines.map((l) => [r.id, l.itemId, l.qty]));

  // Remove rows that no longer exist (validation blocks hard-deleting posted
  // documents/ledger in normal saves; this mainly serves reset/restore).
  const prune = async (table: string, key: keyof DB, ids: string[]) => {
    // Skip the DELETE entirely when nothing was removed (normal saves).
    if (prev && !hasRemoved(prev[key] as { id: string }[], (db[key] as { id: string }[]))) return;
    if (ids.length === 0) { await client.query(`DELETE FROM ${table}`); return; }
    await client.query(`DELETE FROM ${table} WHERE id <> ALL($1::text[])`, [ids]);
  };
  await prune("boss_forging_ops", "forgingOps", (db.forgingOps ?? []).map((x) => x.id));
  await prune("boss_gstr2b_lines", "gstr2bLines", (db.gstr2bLines ?? []).map((x) => x.id));
  await prune("boss_bill_corrections", "billCorrections", (db.billCorrections ?? []).map((x) => x.id));
  await prune("boss_grade_stock", "gradeStock", (db.gradeStock ?? []).map((x) => x.id));
  await prune("boss_forging_batches", "forgingBatches", (db.forgingBatches ?? []).map((x) => x.id));
  await prune("boss_packing_rules", "packingRules", (db.packingRules ?? []).map((x) => x.id));
  await prune("boss_grades", "grades", (db.grades ?? []).map((x) => x.id));
  await prune("boss_bank_statement_lines", "bankStatementLines", (db.bankStatementLines ?? []).map((x) => x.id));
  await prune("boss_recurring_vouchers", "recurringVouchers", (db.recurringVouchers ?? []).map((x) => x.id));
  await prune("boss_fixed_assets", "fixedAssets", (db.fixedAssets ?? []).map((x) => x.id));
  await prune("boss_vouchers", "vouchers", (db.vouchers ?? []).map((x) => x.id));
  await prune("boss_accounts", "accounts", (db.accounts ?? []).map((x) => x.id));
  await prune("boss_floor_entries", "floorEntries", (db.floorEntries ?? []).map((x) => x.id));
  await prune("boss_purchase_returns", "purchaseReturns", db.purchaseReturns.map((x) => x.id));
  await prune("boss_challan_returns", "challanReturns", db.challanReturns.map((x) => x.id));
  await prune("boss_sales_returns", "salesReturns", db.salesReturns.map((x) => x.id));
  await prune("boss_finished_serials", "finishedUnits", db.finishedUnits.map((x) => x.id));
  await prune("boss_challans", "challans", db.challans.map((x) => x.id));
  await prune("boss_dispatches", "dispatches", db.dispatches.map((x) => x.id));
  await prune("boss_production_receipts", "productionReceipts", db.productionReceipts.map((x) => x.id));
  await prune("boss_assembly_jobs", "assemblyJobs", db.assemblyJobs.map((x) => x.id));
  await prune("boss_boms", "boms", db.boms.map((x) => x.id));
  await prune("boss_movements", "movements", db.movements.map((x) => x.id));
  await prune("boss_rejection_notes", "rejections", db.rejections.map((x) => x.id));
  await prune("boss_grns", "grns", db.grns.map((x) => x.id));
  await prune("boss_gate_entries", "gateEntries", db.gateEntries.map((x) => x.id));
  await prune("boss_purchase_orders", "pos", db.pos.map((x) => x.id));
  await prune("boss_purchase_requisitions", "prs", db.prs.map((x) => x.id));
  await prune("boss_jobs", "jobs", db.jobs.map((x) => x.id));
  await prune("boss_sales_orders", "salesOrders", (db.salesOrders ?? []).map((x) => x.id));
  await prune("boss_customers", "customers", db.customers.map((x) => x.id));
  await prune("boss_suppliers", "suppliers", db.suppliers.map((x) => x.id));
  await prune("boss_items", "items", db.items.map((x) => x.id));
  await prune("boss_firms", "firms", db.firms.map((x) => x.id));

  const counterRows = Object.entries(db.counters)
    .filter(([prefix, value]) => !prev || (prev.counters[prefix] || 0) !== value)
    .map(([prefix, value]) => [prefix, Math.max(0, Math.floor(Number(value) || 0))]);
  await upsert(client,
    `INSERT INTO boss_document_sequences (prefix,last_value) VALUES ($1,$2)
     ON CONFLICT (prefix) DO UPDATE SET last_value=GREATEST(boss_document_sequences.last_value, EXCLUDED.last_value)`,
    counterRows);
}

/** Reconstruct the DB shape from relational tables. */
export async function loadRelational(client: Q): Promise<DB> {
  const q = async (sql: string) => (await client.query(sql)).rows as Record<string, unknown>[];
  // Speed (27 Dec 2026): saari table queries parallel — pehle ek ke baad
  // ek chalti thi, module switch/state load slow hota tha.
  const [
    items,
    suppliers,
    customers,
    jobs,
    prs,
    pos,
    poLines,
    gates,
    gateLines,
    grns,
    grnLines,
    rejections,
    rejectionLines,
    movements,
    ledger,
    boms,
    bomLines,
    assemblyJobs,
    receipts,
    receiptLines,
    dispatches,
    dispatchLines,
    finished,
    salesReturns,
    challans,
    challanLines,
    challanReturns,
    challanReturnLines,
    purchaseReturns,
    purchaseReturnLines,
    sequences,
    firms,
    floorEntries,
    factoryMasters,
    accounts,
    vouchers,
    voucherLines,
    fixedAssets,
    recurringVouchers,
    bankLines,
    salesOrders,
    salesOrderLines,
    grades,
    gradeStock,
    forgingBatches,
    packingRules,
    billCorrections,
    gstr2bLines,
    forgingOps,
  ] = await Promise.all([
    q("SELECT * FROM boss_items ORDER BY code"),
    q("SELECT * FROM boss_suppliers ORDER BY name"),
    q("SELECT * FROM boss_customers ORDER BY name"),
    q("SELECT * FROM boss_jobs ORDER BY code"),
    q("SELECT * FROM boss_purchase_requisitions ORDER BY number"),
    q("SELECT * FROM boss_purchase_orders ORDER BY number"),
    q("SELECT * FROM boss_purchase_order_lines"),
    q("SELECT * FROM boss_gate_entries ORDER BY number"),
    q("SELECT * FROM boss_gate_entry_lines"),
    q("SELECT * FROM boss_grns ORDER BY number"),
    q("SELECT * FROM boss_grn_lines"),
    q("SELECT * FROM boss_rejection_notes ORDER BY number"),
    q("SELECT * FROM boss_rejection_lines"),
    q("SELECT * FROM boss_movements ORDER BY number"),
    q("SELECT * FROM boss_stock_ledger ORDER BY date, doc_number, id"),
    q("SELECT * FROM boss_boms"),
    q("SELECT * FROM boss_bom_lines"),
    q("SELECT * FROM boss_assembly_jobs ORDER BY number"),
    q("SELECT * FROM boss_production_receipts ORDER BY number"),
    q("SELECT * FROM boss_production_receipt_lines"),
    q("SELECT * FROM boss_dispatches ORDER BY number"),
    q("SELECT * FROM boss_dispatch_lines"),
    q("SELECT * FROM boss_finished_serials ORDER BY serial"),
    q("SELECT * FROM boss_sales_returns ORDER BY number"),
    q("SELECT * FROM boss_challans ORDER BY number"),
    q("SELECT * FROM boss_challan_lines"),
    q("SELECT * FROM boss_challan_returns ORDER BY number"),
    q("SELECT * FROM boss_challan_return_lines"),
    q("SELECT * FROM boss_purchase_returns ORDER BY number"),
    q("SELECT * FROM boss_purchase_return_lines"),
    q("SELECT * FROM boss_document_sequences"),
    q("SELECT * FROM boss_firms ORDER BY is_default DESC, name").catch(() => []),
    q("SELECT * FROM boss_floor_entries ORDER BY date DESC").catch(() => []),
    q("SELECT machines, operators, accounting_settings FROM boss_factory_masters WHERE id = 1").catch(() => []),
    q("SELECT * FROM boss_accounts ORDER BY code").catch(() => []),
    q("SELECT * FROM boss_vouchers ORDER BY date DESC, number DESC").catch(() => []),
    q("SELECT * FROM boss_voucher_lines ORDER BY voucher_id, line_no").catch(() => []),
    q("SELECT * FROM boss_fixed_assets ORDER BY name").catch(() => []),
    q("SELECT * FROM boss_recurring_vouchers ORDER BY name").catch(() => []),
    q("SELECT * FROM boss_bank_statement_lines ORDER BY date DESC").catch(() => []),
    q("SELECT * FROM boss_sales_orders ORDER BY number").catch(() => []),
    q("SELECT * FROM boss_sales_order_lines").catch(() => []),
    q("SELECT * FROM boss_grades ORDER BY code").catch(() => []),
    q("SELECT * FROM boss_grade_stock ORDER BY date, doc_number, id").catch(() => []),
    q("SELECT * FROM boss_forging_batches ORDER BY number DESC").catch(() => []),
    q("SELECT * FROM boss_packing_rules").catch(() => []),
    q("SELECT * FROM boss_bill_corrections ORDER BY number DESC").catch(() => []),
    q("SELECT * FROM boss_gstr2b_lines ORDER BY invoice_date DESC").catch(() => []),
    q("SELECT * FROM boss_forging_ops ORDER BY date DESC, number DESC").catch(() => []),
  ]);
  const by = <T,>(rows: Record<string, unknown>[], key: string, map: (r: Record<string, unknown>) => T) => {
    const m = new Map<string, T[]>();
    for (const r of rows) { const k = s(r[key]); m.set(k, [...(m.get(k) ?? []), map(r)]); }
    return m;
  };
  const poL = by(poLines, "po_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty), rate: n(r.rate), receivedQty: n(r.received_qty) }));
  const gateL = by(gateLines, "gate_entry_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty) }));
  const grnL = by(grnLines, "grn_id", (r) => ({ itemId: s(r.item_id), acceptedQty: n(r.accepted_qty), rejectedQty: n(r.rejected_qty), heatNumber: opt(r.heat_number), millCertificate: opt(r.mill_certificate) }));
  const rejL = by(rejectionLines, "rejection_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty), fault: s(r.fault) }));
  const bomL = by(bomLines, "bom_id", (r) => ({ itemId: s(r.item_id), qtyPerUnit: n(r.qty_per_unit), kind: (opt(r.kind) ?? "Consumption") as "Consumption" | "Byproduct" | "Packing" }));
  const recL = by(receiptLines, "receipt_id", (r) => ({ itemId: s(r.item_id), qtyUsed: n(r.qty_used), bomQty: n(r.bom_qty), issuedQty: n(r.issued_qty) }));
  const dspL = by(dispatchLines, "dispatch_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty), serials: (r.serials as string[]) ?? [], rate: r.rate == null ? undefined : n(r.rate), gstRate: r.gst_rate == null ? undefined : n(r.gst_rate), gradeId: opt(r.grade_id), packingQty: r.packing_qty == null ? undefined : n(r.packing_qty), packingItemId: opt(r.packing_item_id), weightKg: r.weight_kg == null ? undefined : n(r.weight_kg), heatNumber: opt(r.heat_number) }));
  const soL = by(salesOrderLines, "sales_order_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty), rate: n(r.rate), gstRate: n(r.gst_rate), dispatchedQty: n(r.dispatched_qty), gradeId: opt(r.grade_id) }));
  const chL = by(challanLines, "challan_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty), returnedQty: n(r.returned_qty), scrappedQty: n(r.scrapped_qty), returnItemId: opt(r.return_item_id), allowedLossPct: r.allowed_loss_pct == null ? undefined : n(r.allowed_loss_pct) }));
  const chrL = by(challanReturnLines, "return_id", (r) => ({ itemId: s(r.item_id), acceptedQty: n(r.accepted_qty), scrappedQty: n(r.scrapped_qty), returnItemId: opt(r.return_item_id) }));
  const prrL = by(purchaseReturnLines, "return_id", (r) => ({ itemId: s(r.item_id), qty: n(r.qty) }));
  const vchL = by(voucherLines, "voucher_id", (r) => ({ accountId: s(r.account_id), debit: n(r.debit), credit: n(r.credit), gstRate: r.gst_rate == null ? undefined : n(r.gst_rate), hsn: opt(r.hsn), note: opt(r.note) }));

  return normalizeDB({
    items: items.map((r) => ({ id: s(r.id), code: s(r.code), name: s(r.name), category: s(r.category) as DB["items"][0]["category"], unit: s(r.unit), rate: n(r.rate), reorderLevel: n(r.reorder_level), reorderQty: n(r.reorder_qty), moq: n(r.moq), binLocation: s(r.bin_location), storeNumber: s(r.store_number), deliveryDays: n(r.delivery_days), safetyStock: n(r.safety_stock), avgDailyUse: n(r.avg_daily_use), issueType: s(r.issue_type) as DB["items"][0]["issueType"], deleted: r.deleted === true, hsn: opt(r.hsn), gstRate: r.gst_rate == null ? undefined : n(r.gst_rate), weightPerPieceKg: r.weight_per_piece_kg == null ? undefined : n(r.weight_per_piece_kg), forgingKind: opt(r.forging_kind) as DB["items"][0]["forgingKind"], secondaryUnit: opt(r.secondary_unit), theoreticalWeightKg: r.theoretical_weight_kg == null ? undefined : n(r.theoretical_weight_kg) })),
    suppliers: suppliers.map((r) => ({ id: s(r.id), name: s(r.name), gst: s(r.gst), address: s(r.address), phone: s(r.phone), email: s(r.email), whatsapp: s(r.whatsapp), deleted: r.deleted === true })),
    customers: customers.map((r) => ({ id: s(r.id), name: s(r.name), gst: s(r.gst), address: s(r.address), phone: s(r.phone), email: s(r.email), deleted: r.deleted === true, pincode: opt(r.pincode), stateCode: opt(r.state_code) })),
    jobs: jobs.map((r) => ({ id: s(r.id), code: s(r.code), name: s(r.name), customer: s(r.customer), status: s(r.status) as DB["jobs"][0]["status"], deleted: r.deleted === true, firmId: opt(r.firm_id), stage: opt(r.stage), stageSince: opt(r.stage_since), machine: opt(r.machine), operator: opt(r.operator), targetQty: r.target_qty == null ? undefined : n(r.target_qty), doneQty: r.done_qty == null ? undefined : n(r.done_qty) })),
    prs: prs.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), itemId: s(r.item_id), qty: n(r.qty), requestedBy: s(r.requested_by), reason: s(r.reason), status: s(r.status) as DB["prs"][0]["status"], auto: r.auto === true, createdBy: opt(r.created_by), decidedBy: opt(r.decided_by) })),
    pos: pos.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), supplierId: s(r.supplier_id), prId: opt(r.pr_id), expectedDate: s(r.expected_date), status: s(r.status) as DB["pos"][0]["status"], approvedBy: s(r.approved_by), createdBy: opt(r.created_by), directReason: opt(r.direct_reason), closureReason: opt(r.closure_reason), closedBy: opt(r.closed_by), closedDate: opt(r.closed_date), amendments: (r.amendments as DB["pos"][0]["amendments"]) ?? [], firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["pos"][0]["firmSnapshot"]) ?? undefined, lines: poL.get(s(r.id)) ?? [] })),
    gateEntries: gates.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), poId: s(r.po_id), supplierInvoice: s(r.supplier_invoice), vehicle: s(r.vehicle), status: s(r.status) as DB["gateEntries"][0]["status"], createdBy: opt(r.created_by), kind: (s(r.kind) || "Normal") as DB["gateEntries"][0]["kind"], replacementForRejectionId: opt(r.replacement_for_rejection_id), replacementForPurchaseReturnId: opt(r.replacement_for_purchase_return_id), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["gateEntries"][0]["firmSnapshot"]) ?? undefined, invoiceDate: opt(r.invoice_date), transporter: opt(r.transporter), qcInspector: opt(r.qc_inspector), qcRemarks: opt(r.qc_remarks), lines: gateL.get(s(r.id)) ?? [] })),
    grns: grns.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), poId: s(r.po_id), gateEntryId: s(r.gate_entry_id), billReceived: r.bill_received === true, billNumber: opt(r.bill_number), billReceivedDate: opt(r.bill_received_date), billDate: opt(r.bill_date), billAmount: r.bill_amount == null ? undefined : n(r.bill_amount), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["grns"][0]["firmSnapshot"]) ?? undefined, qcInspector: opt(r.qc_inspector), qcRemarks: opt(r.qc_remarks), lines: grnL.get(s(r.id)) ?? [] })),
    rejections: rejections.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), grnId: s(r.grn_id), poId: s(r.po_id), createdBy: opt(r.created_by), gateEntryId: opt(r.gate_entry_id), challanId: opt(r.challan_id), debitNoteNumber: opt(r.debit_note_number), debitNoteDate: opt(r.debit_note_date), debitNoteAmount: r.debit_note_amount == null ? undefined : n(r.debit_note_amount), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["rejections"][0]["firmSnapshot"]) ?? undefined, lines: rejL.get(s(r.id)) ?? [] })),
    movements: movements.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), type: s(r.type) as DB["movements"][0]["type"], itemId: s(r.item_id), qty: n(r.qty), jobId: opt(r.job_id), receiver: opt(r.receiver), department: opt(r.department), reason: opt(r.reason), refDoc: opt(r.ref_doc), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["movements"][0]["firmSnapshot"]) ?? undefined })),
    ledger: ledger.map((r) => ({ id: s(r.id), date: s(r.date), itemId: s(r.item_id), docNumber: s(r.doc_number), type: s(r.type), qtyIn: n(r.qty_in), qtyOut: n(r.qty_out), note: s(r.note), createdBy: opt(r.created_by), gradeId: opt(r.grade_id) })),
    boms: boms.map((r) => ({ id: s(r.id), itemId: s(r.item_id), note: opt(r.note), createdBy: opt(r.created_by), lines: bomL.get(s(r.id)) ?? [] })),
    assemblyJobs: assemblyJobs.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), itemId: s(r.item_id), qty: n(r.qty), status: s(r.status) as DB["assemblyJobs"][0]["status"], createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["assemblyJobs"][0]["firmSnapshot"]) ?? undefined })),
    productionReceipts: receipts.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), assemblyJobId: s(r.assembly_job_id), itemId: s(r.item_id), qty: n(r.qty), varianceNote: opt(r.variance_note), createdBy: opt(r.created_by), overrideReason: opt(r.override_reason), machine: opt(r.machine), operator: opt(r.operator), lines: recL.get(s(r.id)) ?? [] })),
    finishedUnits: finished.map((r) => ({ id: s(r.id), itemId: s(r.item_id), serial: s(r.serial), testReport: s(r.test_report), testDate: s(r.test_date), warrantyStart: s(r.warranty_start), status: s(r.status) as DB["finishedUnits"][0]["status"], customerId: opt(r.customer_id), dispatchId: opt(r.dispatch_id), dispatchDate: opt(r.dispatch_date), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["finishedUnits"][0]["firmSnapshot"]) ?? undefined })),
    dispatches: dispatches.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), customerId: s(r.customer_id), orderNumber: s(r.order_number), transporter: s(r.transporter), lrNumber: s(r.lr_number), vehicle: s(r.vehicle), invoiced: r.invoiced === true, invoiceNumber: opt(r.invoice_number), invoicedDate: opt(r.invoiced_date), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["dispatches"][0]["firmSnapshot"]) ?? undefined, salesOrderId: opt(r.sales_order_id), ewayBillNumber: opt(r.eway_bill_number), ewayValidTill: opt(r.eway_valid_till), ewayDistanceKm: r.eway_distance_km == null ? undefined : n(r.eway_distance_km), transporterId: opt(r.transporter_id), invoice: (r.invoice as DB["dispatches"][0]["invoice"]) ?? undefined, lines: dspL.get(s(r.id)) ?? [] })),
    salesReturns: salesReturns.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), customerId: s(r.customer_id), itemId: s(r.item_id), qty: n(r.qty), serial: opt(r.serial), reason: s(r.reason), status: s(r.status) as DB["salesReturns"][0]["status"], createdBy: opt(r.created_by), dispatchId: opt(r.dispatch_id), gradeId: opt(r.grade_id), rate: r.rate == null ? undefined : n(r.rate), weightKg: r.weight_kg == null ? undefined : n(r.weight_kg), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["salesReturns"][0]["firmSnapshot"]) ?? undefined })),
    challans: challans.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), kind: s(r.kind) as DB["challans"][0]["kind"], purpose: s(r.purpose) as DB["challans"][0]["purpose"], partyName: s(r.party_name), partyType: s(r.party_type) as DB["challans"][0]["partyType"], partyPhone: opt(r.party_phone), expectedReturnDate: s(r.expected_return_date), status: s(r.status) as DB["challans"][0]["status"], createdBy: opt(r.created_by), rejectionId: opt(r.rejection_id), purchaseReturnId: opt(r.purchase_return_id), machiningBillNumber: opt(r.machining_bill_number), machiningBillAmount: r.machining_bill_amount == null ? undefined : n(r.machining_bill_amount), machiningBillDate: opt(r.machining_bill_date), machiningBillReceived: r.machining_bill_received === true, firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["challans"][0]["firmSnapshot"]) ?? undefined, lines: chL.get(s(r.id)) ?? [] })),
    challanReturns: challanReturns.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), challanId: s(r.challan_id), note: opt(r.note), createdBy: opt(r.created_by), lines: chrL.get(s(r.id)) ?? [] })),
    purchaseReturns: purchaseReturns.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), grnId: s(r.grn_id), supplierId: s(r.supplier_id), reason: s(r.reason), createdBy: opt(r.created_by), challanId: opt(r.challan_id), debitNoteNumber: opt(r.debit_note_number), debitNoteDate: opt(r.debit_note_date), debitNoteAmount: r.debit_note_amount == null ? undefined : n(r.debit_note_amount), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["purchaseReturns"][0]["firmSnapshot"]) ?? undefined, lines: prrL.get(s(r.id)) ?? [] })),
    firms: firms.map((r) => ({ id: s(r.id), name: s(r.name), address: s(r.billing_address) || s(r.address), billingAddress: s(r.billing_address) || s(r.address), deliveryAddress: s(r.delivery_address), gstin: s(r.gstin), state: s(r.state), stateCode: s(r.state_code), pan: s(r.pan), phone: s(r.phone), email: s(r.email), bankDetails: s(r.bank_details), terms: s(r.terms), pincode: opt(r.pincode), isDefault: r.is_default === true, deleted: r.deleted === true })),
    floorEntries: floorEntries.map((r) => ({ id: s(r.id), date: s(r.date), jobId: opt(r.job_id), machine: s(r.machine), operator: s(r.operator), stage: opt(r.stage), targetQty: n(r.target_qty), goodQty: n(r.good_qty), rejectQty: n(r.reject_qty), downtimeMins: n(r.downtime_mins), downtimeReason: opt(r.downtime_reason), pieceRate: n(r.piece_rate), advance: n(r.advance), createdBy: opt(r.created_by) })),
    // Row hi nahi hai (purana DB) to undefined — normalizeDB floor/job
    // se master bana lega. Row hai to list hi sach hai, khaali bhi.
    machines: factoryMasters[0] ? ((factoryMasters[0].machines as string[]) ?? []) : undefined,
    operators: factoryMasters[0] ? ((factoryMasters[0].operators as string[]) ?? []) : undefined,
    accounts: accounts.map((r) => ({ id: s(r.id), code: s(r.code), name: s(r.name), group: s(r.account_group) as DB["accounts"][0]["group"], subGroup: s(r.sub_group), openingDebit: n(r.opening_debit), openingCredit: n(r.opening_credit), partyType: opt(r.party_type) as DB["accounts"][0]["partyType"], partyId: opt(r.party_id), gstin: opt(r.gstin), creditDays: r.credit_days == null ? undefined : n(r.credit_days), isSystem: r.is_system === true, deleted: r.deleted === true })),
    vouchers: vouchers.map((r) => ({ id: s(r.id), number: s(r.number), type: s(r.type) as DB["vouchers"][0]["type"], date: s(r.date), partyAccountId: opt(r.party_account_id), narration: s(r.narration), status: s(r.status) as DB["vouchers"][0]["status"], source: opt(r.source), sourceId: opt(r.source_id), dueDate: opt(r.due_date), tdsRate: r.tds_rate == null ? undefined : n(r.tds_rate), tdsAmount: r.tds_amount == null ? undefined : n(r.tds_amount), roundOff: r.round_off == null ? undefined : n(r.round_off), reversalOf: opt(r.reversal_of), reversedBy: opt(r.reversed_by), createdBy: opt(r.created_by), postedBy: opt(r.posted_by), chequeNumber: opt(r.cheque_number), chequeDate: opt(r.cheque_date), bankName: opt(r.bank_name), payeeName: opt(r.payee_name), refNumber: opt(r.ref_number), refDate: opt(r.ref_date), refAmount: r.ref_amount == null ? undefined : n(r.ref_amount), billReceived: r.bill_received === true, amountMismatch: r.amount_mismatch === true, coveredIds: (r.covered_ids as string[]) ?? undefined, lines: vchL.get(s(r.id)) ?? [] })),
    fixedAssets: fixedAssets.map((r) => ({ id: s(r.id), name: s(r.name), purchaseDate: s(r.purchase_date), cost: n(r.cost), method: s(r.method) as DB["fixedAssets"][0]["method"], ratePct: n(r.rate_pct), salvageValue: r.salvage_value == null ? undefined : n(r.salvage_value), accountId: opt(r.account_id), deleted: r.deleted === true })),
    recurringVouchers: recurringVouchers.map((r) => ({ id: s(r.id), name: s(r.name), type: s(r.type) as DB["recurringVouchers"][0]["type"], dayOfMonth: n(r.day_of_month), partyAccountId: opt(r.party_account_id), narration: s(r.narration), lines: (r.lines as DB["recurringVouchers"][0]["lines"]) ?? [], active: r.active === true, lastGeneratedMonth: opt(r.last_generated_month) })),
    salesOrders: salesOrders.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), customerId: s(r.customer_id), customerOrderNumber: s(r.customer_order_number), deliveryDate: s(r.delivery_date), status: s(r.status) as DB["salesOrders"][0]["status"], advanceReceived: n(r.advance_received), advanceAdjusted: n(r.advance_adjusted), invoicedTaxable: n(r.invoiced_taxable), closeReason: opt(r.close_reason), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["salesOrders"][0]["firmSnapshot"]) ?? undefined, lines: soL.get(s(r.id)) ?? [] })),
    bankStatementLines: bankLines.map((r) => ({ id: s(r.id), date: s(r.date), narration: s(r.narration), debit: n(r.debit), credit: n(r.credit), balance: r.balance == null ? undefined : n(r.balance), matchedVoucherId: opt(r.matched_voucher_id), importedAt: opt(r.imported_at) })),
    grades: grades.map((r) => ({ id: s(r.id), code: s(r.code), name: s(r.name), valueRate: n(r.value_rate), saleRate: n(r.sale_rate), isRejection: r.is_rejection === true, deleted: r.deleted === true, createdBy: opt(r.created_by) })),
    gradeStock: gradeStock.map((r) => ({ id: s(r.id), date: s(r.date), itemId: s(r.item_id), gradeId: s(r.grade_id), docNumber: s(r.doc_number), type: s(r.type), qtyIn: n(r.qty_in), qtyOut: n(r.qty_out), weightInKg: n(r.weight_in_kg), weightOutKg: n(r.weight_out_kg), valueRate: n(r.value_rate), note: s(r.note), createdBy: opt(r.created_by) })),
    forgingBatches: forgingBatches.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), rawItemId: s(r.raw_item_id), issueKg: n(r.issue_kg), rawRatePerKg: n(r.raw_rate_per_kg), outputItemId: s(r.output_item_id), outputs: (r.outputs as DB["forgingBatches"][0]["outputs"]) ?? [], scrapItemId: opt(r.scrap_item_id), scrapKg: n(r.scrap_kg), scrapRatePerKg: n(r.scrap_rate_per_kg), dustItemId: opt(r.dust_item_id), dustKg: n(r.dust_kg), dustRatePerKg: n(r.dust_rate_per_kg), burningLossKg: n(r.burning_loss_kg), varianceKg: n(r.variance_kg), variancePct: n(r.variance_pct), packingItemId: opt(r.packing_item_id), packingQty: n(r.packing_qty), packingCost: n(r.packing_cost), bomUsed: r.bom_used === true, machine: opt(r.machine), operator: opt(r.operator), journalVoucherId: opt(r.journal_voucher_id), createdBy: opt(r.created_by), firmId: opt(r.firm_id), firmSnapshot: (r.firm_snapshot as DB["forgingBatches"][0]["firmSnapshot"]) ?? undefined, heatNumber: opt(r.heat_number), dieId: opt(r.die_id), shift: opt(r.shift), furnace: opt(r.furnace), jobCard: opt(r.job_card) })),
    packingRules: packingRules.map((r) => ({ id: s(r.id), itemId: s(r.item_id), packingItemId: s(r.packing_item_id), piecesPerPack: n(r.pieces_per_pack), ratePerPack: n(r.rate_per_pack), active: r.active === true, createdBy: opt(r.created_by) })),
    billCorrections: billCorrections.map((r) => ({ id: s(r.id), number: s(r.number), date: s(r.date), dispatchId: opt(r.dispatch_id), voucherId: opt(r.voucher_id), itemId: s(r.item_id), fromGradeId: s(r.from_grade_id), toGradeId: s(r.to_grade_id), qty: n(r.qty), oldRate: n(r.old_rate), newRate: n(r.new_rate), valueDifference: n(r.value_difference), reason: s(r.reason), correctedBy: s(r.corrected_by), journalVoucherId: opt(r.journal_voucher_id), createdBy: opt(r.created_by) })),
    gstr2bLines: gstr2bLines.map((r) => ({ id: s(r.id), supplierGstin: s(r.supplier_gstin), supplierName: s(r.supplier_name), invoiceNumber: s(r.invoice_number), invoiceDate: s(r.invoice_date), taxableValue: n(r.taxable_value), cgst: n(r.cgst), sgst: n(r.sgst), igst: n(r.igst), totalValue: n(r.total_value), importedAt: s(r.imported_at), period: opt(r.period) })),
    forgingOps: forgingOps.map((r) => ({ id: s(r.id), kind: s(r.kind) as DB["forgingOps"][0]["kind"], number: s(r.number), date: s(r.date), status: opt(r.status), itemId: opt(r.item_id), customerId: opt(r.customer_id), supplierId: opt(r.supplier_id), gradeId: opt(r.grade_id), machine: opt(r.machine), operator: opt(r.operator), heatNumber: opt(r.heat_number), dieId: opt(r.die_id), batchNumber: opt(r.batch_number), qty: n(r.qty), qty2: n(r.qty2), weightKg: n(r.weight_kg), amount: n(r.amount), rate: n(r.rate), data: (r.data as Record<string, unknown>) ?? {}, note: s(r.note), createdBy: opt(r.created_by) })),
    accountingSettings: (factoryMasters[0]?.accounting_settings as DB["accountingSettings"]) ?? { autoPostDrafts: false },
    counters: Object.fromEntries(sequences.map((r) => [s(r.prefix), n(r.last_value)])),
  } as DB);
}

export async function audit(
  client: Q, actor: string, action: string, entity = "", entityId = "",
  summary = "", before?: unknown, after?: unknown
) {
  await client.query(
    `INSERT INTO boss_audit_log (actor,action,entity,entity_id,summary,before_data,after_data)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [actor || "system", action, entity, entityId, summary,
     before === undefined ? null : JSON.stringify(before),
     after === undefined ? null : JSON.stringify(after)]);
}

/** Human-readable diff summary for the audit log (counts only, no rates).
 *  PO cancel/short-close/amend aur machine/operator add naam ke saath
 *  aata hai — owner ko audit mein saaf dikhna chahiye kya hua. */
export function diffSummary(prev: DB, next: DB): string {
  const parts: string[] = [];
  const keys = Object.keys(stateCounts(next)) as (keyof ReturnType<typeof stateCounts>)[];
  const a = stateCounts(prev), b = stateCounts(next);
  for (const k of keys) if (a[k] !== b[k]) parts.push(`${k} ${a[k]}→${b[k]}`);
  const prevPo = new Map(prev.pos.map((p) => [p.id, p]));
  for (const po of next.pos) {
    const before = prevPo.get(po.id);
    if (!before) continue;
    if (before.status !== po.status && (po.status === "Cancelled" || po.status === "Short Closed"))
      parts.push(`${po.number} ${po.status}${po.closureReason ? `: ${po.closureReason}` : ""}`);
    const newAmendments = (po.amendments ?? []).slice((before.amendments ?? []).length);
    for (const am of newAmendments)
      parts.push(`${po.number} amended (${am.changes.join("; ")}): ${am.reason}`);
  }
  for (const m of next.machines ?? [])
    if (!(prev.machines ?? []).includes(m)) parts.push(`Machine added: ${m}`);
  for (const o of next.operators ?? [])
    if (!(prev.operators ?? []).includes(o)) parts.push(`Operator added: ${o}`);
  const prevVch = new Map((prev.vouchers ?? []).map((v) => [v.id, v]));
  for (const v of next.vouchers ?? []) {
    const before = prevVch.get(v.id);
    if (!before) parts.push(`Voucher ${v.number} (${v.type}) ${v.status}: ${v.narration}`);
    else if (before.status !== v.status)
      parts.push(`Voucher ${v.number} ${before.status}→${v.status}`);
    else if (v.status === "Draft" && JSON.stringify(before) !== JSON.stringify(v))
      parts.push(`Draft voucher ${v.number} edited`);
  }
  const prevSo = new Map((prev.salesOrders ?? []).map((o) => [o.id, o]));
  for (const o of next.salesOrders ?? []) {
    const before = prevSo.get(o.id);
    if (!before) parts.push(`Sales order ${o.number} created (${o.status})`);
    else if (before.status !== o.status) parts.push(`${o.number} ${before.status}→${o.status}${o.closeReason ? `: ${o.closeReason}` : ""}`);
  }
  for (const d of next.dispatches) {
    const before = prev.dispatches.find((x) => x.id === d.id);
    if (before && !before.ewayBillNumber && d.ewayBillNumber)
      parts.push(`${d.number} e-way bill ${d.ewayBillNumber} valid till ${d.ewayValidTill ?? "-"}`);
  }
  for (const b of next.forgingBatches ?? [])
    if (!(prev.forgingBatches ?? []).some((x) => x.id === b.id))
      parts.push(`Forging batch ${b.number}: ${b.issueKg} kg issue, scrap ${b.scrapKg} kg, dust ${b.dustKg} kg`);
  for (const o of next.forgingOps ?? [])
    if (!(prev.forgingOps ?? []).some((x) => x.id === o.id))
      parts.push(`Forging ${o.kind} ${o.number}: ${o.note}`);
  for (const c of next.billCorrections ?? [])
    if (!(prev.billCorrections ?? []).some((x) => x.id === c.id)) {
      const from = (next.grades ?? []).find((g) => g.id === c.fromGradeId)?.code ?? c.fromGradeId;
      const to = (next.grades ?? []).find((g) => g.id === c.toGradeId)?.code ?? c.toGradeId;
      parts.push(`Bill correction ${c.number}: grade ${from} → ${to} × ${c.qty} (${c.correctedBy}): ${c.reason}`);
    }
  return parts.length ? parts.join(", ") : "record update";
}
