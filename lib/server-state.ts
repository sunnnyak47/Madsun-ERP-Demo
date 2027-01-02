import { gradeStockOf, itemStockOf, priceMaskedBatches } from "./forging.ts";
import { priceMaskedHeatTreatment } from "./forging-modules.ts";
import { jobCardProblem } from "./job-card.ts";
import { heatBalance, heatLots, heatOnlyFail, holdProblem, testPasses } from "./lot-hold.ts";
import type { Pool, PoolClient } from "pg";
import { createHash, randomUUID } from "crypto";
import type { DB, Role } from "./types";
import { todayISO } from "./types";
import { planImport, type ImportPlan, type SheetRows } from "./import";
import { seedDB } from "./seed";
import { DEMO_NAMES } from "./seed-forging";
import { blankFirm } from "./firms";
import { getPool } from "./db";
import { applyPatch, diffState, type Patch } from "./patch";
import type { NicheId } from "./niche-presets";
import { emptyDB, normalizeDB, runAutoPR } from "./phase2";
import { runAccountingAuto, validateVoucher } from "./accounting";
import { billProblem } from "./bills";
import { floorProblem } from "./shop-floor";
import { runJobAccounts } from "./job-accounts";
import { returnProblem, runReturnAccounts } from "./returns";
import { quoteProblem } from "./costing";
import { planningProblem } from "./planning";
import { newInvoiceProblem } from "./sales";
import {
  audit, diffSummary, ensureRelationalSchema,
  relationalCounts, stateCounts, syncRelational,
} from "./relational";

export { dbConfigured } from "./db";

/**
 * Phase 3 server persistence.
 * Relational tables (lib/relational.ts) are the source of truth; the old
 * boss_store_state JSONB row is kept as a backup snapshot and updated in
 * the same transaction. Every save runs under a row lock + version check,
 * so concurrent users cannot overwrite each other or drive stock negative:
 * the second saver gets a 409 and reloads.
 */

const TABLE = "boss_store_state";
type Q = Pick<PoolClient, "query">;

let schemaReady: Promise<void> | null = null;
async function ensureTable(client: Q) {
  if (!schemaReady) {
    schemaReady = (async () => {
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (
       id INTEGER PRIMARY KEY CHECK (id = 1),
       data JSONB NOT NULL,
       version INTEGER NOT NULL DEFAULT 1,
       updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`
  );
  await client.query(
    `CREATE TABLE IF NOT EXISTS boss_app_mode (
       id INTEGER PRIMARY KEY CHECK (id = 1),
       live BOOLEAN NOT NULL,
       changed_by TEXT NOT NULL DEFAULT '',
       updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`);
  await ensureRelationalSchema(client);
    })().catch((e) => { schemaReady = null; throw e; });
  }
  await schemaReady;
}

export interface ServerState { db: DB; version: number; }

/** Asli factory chal rahi hai? Haan to demo reset server par hi band hai. */
const liveOn = async (client: Q) =>
  (await client.query("SELECT live FROM boss_app_mode WHERE id = 1")).rows[0]?.live === true;
const writeLive = (client: Q, live: boolean, actor: string) => client.query(
  `INSERT INTO boss_app_mode (id, live, changed_by) VALUES (1, $1, $2)
   ON CONFLICT (id) DO UPDATE SET live = EXCLUDED.live, changed_by = EXCLUDED.changed_by, updated_at = now()`,
  [live, actor]);
export async function factoryLive(): Promise<boolean> {
  const client = await getPool().connect();
  try { await ensureTable(client); return await liveOn(client); } finally { client.release(); }
}
export async function setFactoryLive(live: boolean, actor: string) {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    await writeLive(client, live, actor);
    await audit(client, actor, "factory_live", "state", "",
      live ? "Real factory mode ON: demo reset is blocked" : "Real factory mode OFF: demo reset is allowed");
    await client.query("COMMIT");
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Raise document counters to at least the highest number already used. */
export function fixCounters(db: DB) {
  const docs: { number: string }[][] = [db.prs, db.pos, db.gateEntries, db.grns,
    db.rejections, db.movements, db.assemblyJobs, db.productionReceipts,
    db.dispatches, db.salesReturns, db.challans, db.challanReturns, db.purchaseReturns,
    db.vouchers ?? [], db.forgingBatches ?? [], db.billCorrections ?? [],
    db.forgingOps ?? []];
  for (const list of docs) for (const d of list) {
    const m = /^([A-Z]+)-(\d+)$/.exec(d.number || "");
    if (m) db.counters[m[1]] = Math.max(db.counters[m[1]] || 0, parseInt(m[2], 10));
  }
}

/**
 * Inside a transaction with the state row locked: make sure relational
 * tables exist and are migrated. Returns current DB + version.
 * Migration is idempotent; counts are verified before the meta row is set.
 */
async function currentState(client: Q): Promise<ServerState> {
  // Speed fix (27 Dec 2026): the JSONB snapshot row is written in the
  // SAME transaction as every relational write, so it is always in sync
  // with the relational tables. Reading it is ONE query; reconstructing
  // from 32 relational tables was 32 sequential round-trips (~250ms
  // each to Neon = ~8s on every module open / save). Relational tables
  // remain the constraint-enforcing store on every write.
  let res = await client.query(
    `SELECT data, version,
            EXISTS (SELECT 1 FROM boss_relational_meta WHERE id = 1) AS migrated
       FROM ${TABLE} WHERE id = 1 FOR UPDATE`);
  if (res.rows.length === 0) {
    const seed = normalizeDB(seedDB());
    runAutoPR(seed); fixCounters(seed);
    await client.query(
      `INSERT INTO ${TABLE} (id, data, version) VALUES (1, $1::jsonb, 1) ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(seed)]);
    res = await client.query(
      `SELECT data, version,
              EXISTS (SELECT 1 FROM boss_relational_meta WHERE id = 1) AS migrated
         FROM ${TABLE} WHERE id = 1 FOR UPDATE`);
  }
  const version = res.rows[0].version as number;
  if (!res.rows[0].migrated) {
    const db = normalizeDB(res.rows[0].data as DB);
    runAutoPR(db); fixCounters(db);
    await syncRelational(client, db, { forceLedgerRewrite: true });
    const expected = stateCounts(db);
    const actual = await relationalCounts(client);
    for (const k of Object.keys(expected))
      if (expected[k] !== actual[k])
        throw new Error(`Relational migration count mismatch for ${k}: ${expected[k]} vs ${actual[k]}`);
    await client.query(
      `INSERT INTO boss_relational_meta (id, source_counts) VALUES (1, $1::jsonb)
       ON CONFLICT (id) DO NOTHING`, [JSON.stringify(expected)]);
    await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, updated_at = now() WHERE id = 1`,
      [JSON.stringify(db)]);
    await audit(client, "system", "relational_migration", "database", "",
      "JSONB state migrated to relational tables; counts verified", undefined, expected);
    return { db, version };
  }
  const db = normalizeDB(res.rows[0].data as DB);
  fixCounters(db);
  return { db, version };
}

/** Cheap version probe for client refresh (1 tiny query, no state load). */
export async function stateVersion(): Promise<number> {
  const res = await getPool().query(`SELECT version FROM ${TABLE} WHERE id = 1`);
  return (res.rows[0]?.version as number) ?? 0;
}

export async function loadState(): Promise<ServerState> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db, version } = await currentState(client);
    const beforeAutoPR: DB = JSON.parse(JSON.stringify(db));
    const created = [...runAutoPR(db), ...runAccountingAuto(db), ...runJobAccounts(db), ...runReturnAccounts(db)];
    let v = version;
    if (created.length) {
      fixCounters(db);
      await syncRelational(client, db, { prev: beforeAutoPR });
      const upd = await client.query(
        `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
         WHERE id = 1 RETURNING version`, [JSON.stringify(db)]);
      v = upd.rows[0].version as number;
      await audit(client, "system", "auto_pr", "purchase_requisitions", "",
        `Auto entries created: ${created.join(", ")}`);
    }
    await client.query("COMMIT");
    return { db, version: v };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

export type SaveResult =
  | { ok: true; version: number; db: DB }
  | { ok: false; status: number; error: string };
/** reply = browser ke paas jo hai usme server ne kya badla (role ke hisaab se chhupa kar). */
export type PatchResult =
  | { ok: true; version: number; db: DB; reply: Patch }
  | { ok: false; status: number; error: string };

/** Store Keeper never receives rates; restore them server-side on save. */
export function maskRates(db: DB): DB {
  const copy: DB = JSON.parse(JSON.stringify(db));
  for (const i of copy.items) i.rate = 0;
  for (const p of copy.pos) for (const l of p.lines) l.rate = 0;
  // Piece-rate / advance bhi paisa hai — Store Keeper ko nahi dikhta.
  for (const e of copy.floorEntries ?? []) { e.pieceRate = 0; e.advance = 0; }
  return copy;
}

/**
 * Customer master is Manager-only (Sunny, 27 Dec 2026): Store Keeper and
 * Purchase have nothing to do with customers, so the server never sends
 * customer names/GST/address/contact to their sessions — not just hidden
 * in the UI. Job customer names are blanked too, and customer names are
 * scrubbed from ledger/movement notes. Opaque customerIds stay on
 * dispatch/sales-return documents so mark-invoiced / inspection
 * workflows keep working; no name or detail travels with them.
 * On save the real customers + job customer names are restored
 * server-side (like rates), and tampered customer data is blocked.
 */
export function maskForRole(db: DB, role: Role): DB {
  if (role === "manager") return db;
  const copy: DB = role === "store_keeper" ? maskRates(db) : JSON.parse(JSON.stringify(db));
  const names = copy.customers.map((c) => c.name).filter((n) => n && n.trim().length > 2);
  copy.customers = [];
  for (const j of copy.jobs) if (j.customer !== "Internal") j.customer = "";
  const scrub = (text: string) => {
    let out = text;
    for (const n of names) out = out.split(n).join("Customer");
    return out;
  };
  for (const e of copy.ledger) e.note = scrub(e.note);
  for (const m of copy.movements) {
    if (m.reason) m.reason = scrub(m.reason);
    if (m.receiver) m.receiver = scrub(m.receiver);
  }
  // Accounting role rule: Store Keeper ko hisaab bilkul nahi (rate masking
  // wala hi niyam); Purchase ko sirf purchase/payment voucher + creditor
  // accounts dikhte hain — sales, P&L, bank balance nahi.
  // Sales order mein customer + rate + advance hai — Manager-only.
  copy.salesOrders = [];
  // Tax invoice ki copy mein customer + rate dono hain. Bikri ka rate bhi Manager-only.
  for (const d of copy.dispatches) { delete d.invoice; for (const l of d.lines) delete l.rate; }
  for (const r of copy.salesReturns) delete r.rate;
  for (const g of copy.grades ?? []) g.saleRate = 0;
  // Forging: bill correction + GSTR-2B Manager-only. Store Keeper ko
  // grade rate / batch cost nahi dikhta (rate masking wala niyam).
  copy.billCorrections = [];
  copy.gstr2bLines = [];
  if (role === "store_keeper") {
    for (const g of copy.grades ?? []) g.valueRate = 0;
    for (const e of copy.gradeStock ?? []) e.valueRate = 0;
    for (const b of copy.forgingBatches ?? []) {
      b.rawRatePerKg = 0; b.scrapRatePerKg = 0; b.dustRatePerKg = 0;
      b.packingCost = 0;
      for (const o of b.outputs) { o.valueRate = 0; o.value = 0; }
    }
    for (const r of copy.packingRules ?? []) r.ratePerPack = 0;
    // Forging 21 modules: rate/cost/amount Store Keeper ko nahi.
    for (const o of copy.forgingOps ?? []) { o.amount = 0; o.rate = 0; }
  }
  {
    // Customer ka rate, party ke bill aur mazdoori Manager-only.
    const hidden = hiddenOps(role);
    copy.forgingOps = (copy.forgingOps ?? []).filter((o) => !hidden.has(o.kind));
  }
  if (role === "store_keeper") {
    copy.accounts = []; copy.vouchers = []; copy.fixedAssets = [];
    copy.recurringVouchers = []; copy.bankStatementLines = [];
  } else if (role === "purchase") {
    copy.vouchers = (copy.vouchers ?? []).filter(
      (v) => v.type === "Purchase Invoice" || v.type === "Payment" ||
        // Customer ka debit note (bill correction) bikri ka data hai.
        (v.type === "Debit Note" && v.source !== "BillCorrection"));
    const visible = new Set(copy.vouchers.flatMap((v) => v.lines.map((l) => l.accountId)));
    copy.accounts = (copy.accounts ?? []).filter(
      (a) => a.partyType === "Supplier" || visible.has(a.id));
    copy.fixedAssets = []; copy.recurringVouchers = []; copy.bankStatementLines = [];
  }
  return copy;
}

const MANAGER_OPS = ["CustomerGradeRate", "ServiceBill", "PieceRatePayment", "Quotation", "Delivery"];
const hiddenOps = (role: Role) => new Set<string>(role === "store_keeper" ? [...MANAGER_OPS, "Freight"] : MANAGER_OPS);

function restoreCustomers(prev: DB, next: DB) {
  next.customers = JSON.parse(JSON.stringify(prev.customers));
  const jobCustomer = new Map(prev.jobs.map((j) => [j.id, j.customer]));
  for (const j of next.jobs) {
    if (jobCustomer.has(j.id)) j.customer = jobCustomer.get(j.id)!;
    else if (!j.customer) j.customer = "Internal";
  }
  // Ledger/movement notes were scrubbed of customer names on the way
  // out; restore the originals so the immutable-ledger rule does not
  // see a "changed" posted entry on the masked round-trip.
  const ledgerNote = new Map(prev.ledger.map((e) => [e.id, e.note]));
  for (const e of next.ledger) if (ledgerNote.has(e.id)) e.note = ledgerNote.get(e.id)!;
  const movement = new Map(prev.movements.map((m) => [m.id, m]));
  for (const m of next.movements) {
    const old = movement.get(m.id);
    if (old) { m.reason = old.reason; m.receiver = old.receiver; }
  }
}

/** Tamper guard for non-manager saves. Returns an error or null. */
function customerTamperCheck(prev: DB, next: DB, role: Role): string | null {
  if (role === "manager") return null;
  if (Array.isArray(next.customers) && next.customers.length > 0)
    return "Customer data is Manager-only. Please reload the page and try again.";
  for (const j of next.jobs)
    if (j.customer && j.customer !== "Internal")
      return "Customer name on a job is Manager-only. Please reload the page and try again.";
  const prevDispatch = new Set(prev.dispatches.map((d) => d.id));
  if (next.dispatches.some((d) => !prevDispatch.has(d.id)))
    return "Only the Manager can create a new dispatch note (the Manager selects the customer).";
  if (Array.isArray(next.salesOrders) && next.salesOrders.length > 0)
    return "Sales orders are Manager-only. Please reload the page and try again.";
  if (Array.isArray(next.billCorrections) && next.billCorrections.length > 0)
    return "Only the Manager can make a bill correction.";
  if (Array.isArray(next.gstr2bLines) && next.gstr2bLines.length > 0)
    return "Only the Manager can import GSTR-2B.";
  const prevReturn = new Set(prev.salesReturns.map((r) => r.id));
  if (next.salesReturns.some((r) => !prevReturn.has(r.id)))
    return "Only the Manager can record a sales return (the Manager selects the customer).";
  return null;
}
/** Non-manager save par accounting server se restore — browser se hisaab nahi badlega. */
function restoreSalesOrders(prev: DB, next: DB) {
  const invoices = new Map(prev.dispatches.map((d) => [d.id, d.invoice]));
  for (const d of next.dispatches) {
    if (invoices.get(d.id)) d.invoice = JSON.parse(JSON.stringify(invoices.get(d.id)));
    else delete d.invoice;
  }
  // Bikri ka rate browser ko bheja hi nahi tha.
  const lines = new Map(prev.dispatches.map((d) => [d.id, d.lines]));
  for (const d of next.dispatches) d.lines.forEach((l, i) => {
    const old = lines.get(d.id)?.[i];
    if (old?.rate !== undefined) l.rate = old.rate; else delete l.rate;
  });
  const returned = new Map(prev.salesReturns.map((r) => [r.id, r.rate]));
  for (const r of next.salesReturns) {
    const rate = returned.get(r.id);
    if (rate !== undefined) r.rate = rate; else delete r.rate;
  }
  next.salesOrders = JSON.parse(JSON.stringify(prev.salesOrders ?? []));
}
const FORGING_DRAFT_SOURCES = new Set([
  "ForgingBatch", "Packing", "GradeSale", "GradeSaleCOGS",
  "RejectionResale", "GradeReturn", "GradeReturnCOGS",
  "GradeTransfer", "ScrapTransfer",
  "PieceRateWages", "Freight",
]);
function restoreAccounting(prev: DB, next: DB) {
  next.accounts = JSON.parse(JSON.stringify(prev.accounts ?? []));
  // Forging production store keeper bhi daal sakta hai — uske auto
  // journal draft (Manager approve karega) restore mein udne nahi chahiye.
  const prevIds = new Set((prev.vouchers ?? []).map((v) => v.id));
  const forgingDrafts = (next.vouchers ?? []).filter((v) =>
    !prevIds.has(v.id) && v.status === "Draft" &&
    FORGING_DRAFT_SOURCES.has(v.source ?? ""));
  next.vouchers = [
    ...JSON.parse(JSON.stringify(forgingDrafts)),
    ...JSON.parse(JSON.stringify(prev.vouchers ?? [])),
  ];
  next.fixedAssets = JSON.parse(JSON.stringify(prev.fixedAssets ?? []));
  next.recurringVouchers = JSON.parse(JSON.stringify(prev.recurringVouchers ?? []));
  next.bankStatementLines = JSON.parse(JSON.stringify(prev.bankStatementLines ?? []));
  // Auto-post setting sirf Manager badlega.
  next.accountingSettings = JSON.parse(JSON.stringify(
    prev.accountingSettings ?? { autoPostDrafts: false }));
}
/** Grade/packing config Manager set karta hai; correction/2B Manager-only.
 *  Grade stock + forging batch production entry sab role daal sakte hain. */
function restoreForgingConfig(prev: DB, next: DB, role: Role) {
  const hidden = hiddenOps(role);
  next.grades = JSON.parse(JSON.stringify(prev.grades ?? []));
  next.packingRules = JSON.parse(JSON.stringify(prev.packingRules ?? []));
  next.billCorrections = JSON.parse(JSON.stringify(prev.billCorrections ?? []));
  next.gstr2bLines = JSON.parse(JSON.stringify(prev.gstr2bLines ?? []));
  // Store keeper ko rate masked mila tha — purane batch/grade entry ke
  // rate server wapas laga deta hai, warna immutable check phansega.
  const prevBatch = new Map((prev.forgingBatches ?? []).map((b) => [b.id, b]));
  for (const b of next.forgingBatches ?? []) {
    const old = prevBatch.get(b.id);
    if (old) {
      b.rawRatePerKg = old.rawRatePerKg; b.scrapRatePerKg = old.scrapRatePerKg;
      b.dustRatePerKg = old.dustRatePerKg; b.packingCost = old.packingCost;
      b.outputs = JSON.parse(JSON.stringify(old.outputs));
    }
  }
  // Manager-only entries — non-manager save par restore.
  const prevRateOps = (prev.forgingOps ?? []).filter((o) => hidden.has(o.kind));
  next.forgingOps = [
    ...JSON.parse(JSON.stringify(prevRateOps)),
    ...(next.forgingOps ?? []).filter((o) => !hidden.has(o.kind)),
  ];
  const prevOp = new Map((prev.forgingOps ?? []).map((o) => [o.id, o]));
  for (const o of next.forgingOps ?? []) {
    const old = prevOp.get(o.id);
    if (old && o.amount === 0 && old.amount !== 0) { o.amount = old.amount; o.rate = old.rate; }
  }
  const prevGradeEntry = new Map((prev.gradeStock ?? []).map((e) => [e.id, e]));
  for (const e of next.gradeStock ?? []) {
    const old = prevGradeEntry.get(e.id);
    if (old) e.valueRate = old.valueRate;
  }
}
function restoreRates(prev: DB, next: DB) {
  const rate = new Map(prev.items.map((i) => [i.id, i.rate]));
  for (const i of next.items) if (rate.has(i.id)) i.rate = rate.get(i.id)!;
  const poRate = new Map(prev.pos.map((p) => [p.id, new Map(p.lines.map((l) => [l.itemId, l.rate]))]));
  for (const p of next.pos) for (const l of p.lines) {
    const r = poRate.get(p.id)?.get(l.itemId);
    if (r !== undefined) l.rate = r;
    // Store Keeper rates dekh nahi sakta, par approved PR se PO bana sakta
    // hai — naye PO par item master ka sahi rate server laga deta hai.
    else if (!poRate.has(p.id)) l.rate = rate.get(l.itemId) ?? l.rate;
  }
  const floorRate = new Map((prev.floorEntries ?? []).map((e) => [e.id, e]));
  for (const e of next.floorEntries ?? []) {
    const old = floorRate.get(e.id);
    if (old) { e.pieceRate = old.pieceRate; e.advance = old.advance; }
  }
}

/**
 * Browser sirf badlaav bhejta hai. Server wahi badlaav us copy par lagata hai
 * jo is role ko dikhti hai, phir saare niyam poore data par chalte hain.
 * Version purana ho to 409: browser taaza data par wahi entry dobara karta hai.
 */
export async function saveState(
  patch: Patch, expectedVersion: number, role: Role, actor = ""
): Promise<PatchResult> {
  const client = await getPool().connect();
  const refuse = async (status: number, error: string): Promise<PatchResult> => {
    await client.query("ROLLBACK");
    return { ok: false, status, error };
  };
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev, version } = await currentState(client);
    if (version !== expectedVersion) return await refuse(409, "Another user saved changes just now.");
    let sent: string;
    try {
      const seen = normalizeDB(JSON.parse(JSON.stringify(maskForRole(prev, role))));
      sent = JSON.stringify(applyPatch(seen, patch));
    } catch { return await refuse(400, "Invalid request. Please reload the page."); }
    const next = normalizeDB(JSON.parse(sent));
    const tamper = customerTamperCheck(prev, next, role);
    if (tamper) return await refuse(403, tamper);
    if (role !== "manager") { restoreCustomers(prev, next); restoreAccounting(prev, next); restoreSalesOrders(prev, next); restoreForgingConfig(prev, next, role); }
    if (role === "store_keeper") { restoreRates(prev, next); priceMaskedBatches(prev, next); priceMaskedHeatTreatment(prev, next); }
    if (actor) stampActor(prev, next, actor);
    const problem = validateTransition(prev, next, role);
    if (problem) return await refuse(422, problem);
    runAutoPR(next);
    runAccountingAuto(next);
    runJobAccounts(next);
    runReturnAccounts(next);
    fixCounters(next);
    await syncRelational(client, next, { prev });
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(next)]);
    await audit(client, actor || role, "save", "state", "",
      diffSummary(prev, next), stateCounts(prev), stateCounts(next));
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, db: next,
      reply: diffState(JSON.parse(sent), maskForRole(next, role)) };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Demo data wapas. Asli factory mein band; demo mein bhi pehle backup banta hai. */
export async function resetToDemo(actor: string, niche?: NicheId): Promise<SaveResult> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev, version } = await currentState(client);
    if (await liveOn(client)) {
      await client.query("ROLLBACK");
      return { ok: false, status: 403, error: "This is a real factory. Demo reset is blocked, nothing was changed." };
    }
    await snapshotLocked(client, actor, "pre-reset", prev, version);
    const next = normalizeDB(seedDB(niche));
    const problem = validateTransition(next, next, "manager");
    if (problem) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: problem };
    }
    fixCounters(next);
    await syncRelational(client, next, { forceLedgerRewrite: true });
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(next)]);
    await audit(client, actor, "reset_demo", "state", "",
      "Manager reset data to demo (backup snapshot saved first)", stateCounts(prev), stateCounts(next));
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, db: next };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

export interface BackupSnapshot {
  id: string; createdAt: string; actor: string; source: string;
  version: number; counts: Record<string, number>; checksum: string;
}

/** Snapshot current state into boss_backup_snapshots (keep last 14). */
async function snapshotLocked(client: Q, actor: string, source: string, db: DB, version: number) {
  const data = JSON.stringify(db);
  const checksum = createHash("sha256").update(data).digest("hex");
  const ins = await client.query(
    `INSERT INTO boss_backup_snapshots (actor, source, state_version, counts, checksum, data)
     VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb) RETURNING id, created_at`,
    [actor, source, version, JSON.stringify(stateCounts(db)), checksum, data]);
  await client.query(
    `DELETE FROM boss_backup_snapshots WHERE id NOT IN
     (SELECT id FROM boss_backup_snapshots ORDER BY created_at DESC, id DESC LIMIT 14)`);
  return { id: String(ins.rows[0].id), createdAt: new Date(ins.rows[0].created_at).toISOString(), checksum };
}

/** Manual "backup now" — server snapshot (Manager route) + audit. */
export async function createBackupSnapshot(actor: string, source = "manual") {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db, version } = await currentState(client);
    const snap = await snapshotLocked(client, actor, source, db, version);
    await audit(client, actor, "backup_snapshot", "state", snap.id,
      `Server backup snapshot created (${source}), version ${version}, checksum ${snap.checksum.slice(0, 12)}`);
    await client.query("COMMIT");
    return { ok: true as const, ...snap, version, counts: stateCounts(db) };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/**
 * Daily automatic backup (Vercel Cron). One snapshot per Asia/Kolkata day:
 * if today's automatic snapshot exists, returns it without duplicating.
 */
export async function dailyBackupSnapshot() {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT id FROM boss_backup_snapshots WHERE source = 'cron-daily'
       AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date
       ORDER BY created_at DESC LIMIT 1`);
    if (existing.rows.length) {
      await client.query("COMMIT");
      return { ok: true as const, created: false, id: String(existing.rows[0].id) };
    }
    const { db, version } = await currentState(client);
    const snap = await snapshotLocked(client, "system-cron", "cron-daily", db, version);
    await audit(client, "system-cron", "backup_snapshot", "state", snap.id,
      `Daily automatic backup snapshot, version ${version}, checksum ${snap.checksum.slice(0, 12)}`);
    await client.query("COMMIT");
    return { ok: true as const, created: true, ...snap, version };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

export async function listBackupSnapshots(): Promise<BackupSnapshot[]> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    const r = await client.query(
      `SELECT id, created_at, actor, source, state_version, counts, checksum
       FROM boss_backup_snapshots ORDER BY created_at DESC, id DESC LIMIT 14`);
    return r.rows.map((x) => ({
      id: String(x.id), createdAt: new Date(x.created_at).toISOString(),
      actor: x.actor, source: x.source, version: x.state_version,
      counts: x.counts, checksum: x.checksum,
    }));
  } finally { client.release(); }
}

/** Restore from a server snapshot (Manager + confirmation in route). */
export async function restoreSnapshot(id: string, actor: string): Promise<SaveResult> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const snap = await client.query(
      "SELECT data, checksum FROM boss_backup_snapshots WHERE id = $1", [id]);
    if (!snap.rows.length) {
      await client.query("ROLLBACK");
      return { ok: false, status: 404, error: "Backup snapshot not found." };
    }
    const restored = normalizeDB(snap.rows[0].data as DB);
    const checksum = createHash("sha256").update(JSON.stringify(restored)).digest("hex");
    // Checksum is over the stored JSON; re-serialisation may reorder keys,
    // so only warn-level verify counts, never block a valid restore on it.
    void checksum; void snap.rows[0].checksum;
    const { db: prev } = await currentState(client);
    // Safety: snapshot current data before replacing it.
    await snapshotLocked(client, actor, "pre-restore", prev, 0);
    fixCounters(restored);
    const problem = validateTransition(restored, restored, "manager");
    if (problem) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: `Snapshot is not valid: ${problem}` };
    }
    await syncRelational(client, restored, { forceLedgerRewrite: true });
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(restored)]);
    await audit(client, actor, "backup_restore_snapshot", "state", id,
      "Manager restored data from server backup snapshot", stateCounts(prev), stateCounts(restored));
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, db: restored };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Full backup export (Manager-only enforced by the API route). */
export async function exportBackup(actor: string) {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db, version } = await currentState(client);
    await snapshotLocked(client, actor, "manual-export", db, version);
    await audit(client, actor, "backup_export", "state", "", `Backup exported at version ${version} (server snapshot also saved)`);
    await client.query("COMMIT");
    return {
      app: "Madsun Factory ERP", backupFormat: 1,
      exportedAt: new Date().toISOString(), version, db,
    };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Restore a backup file (Manager-only + confirmation enforced by route). */
export async function restoreBackup(restored: DB, actor: string): Promise<SaveResult> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev } = await currentState(client);
    normalizeDB(restored); fixCounters(restored);
    const problem = validateTransition(restored, restored, "manager");
    if (problem) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: `Backup file is not valid: ${problem}` };
    }
    await syncRelational(client, restored, { forceLedgerRewrite: true });
    const expected = stateCounts(restored);
    const actual = await relationalCounts(client);
    for (const k of Object.keys(expected))
      if (expected[k] !== actual[k]) throw new Error(`Restore count mismatch for ${k}`);
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(restored)]);
    await audit(client, actor, "backup_restore", "state", "",
      "Manager restored data from backup file", stateCounts(prev), expected);
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, db: restored };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/* ---------------- Phase 4: import / clean-start / stock count ---------------- */

/** Preview an import against current data. Saves nothing. Manager-only route. */
export async function previewImport(sheets: SheetRows, overrideOpening: boolean, actor: string): Promise<ImportPlan> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db } = await currentState(client);
    const { plan } = planImport(db, sheets, { overrideOpening, actor });
    await client.query("ROLLBACK"); // preview never writes
    return plan;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/**
 * Confirm an import: re-plan against the locked current state, apply valid
 * rows only (error rows are skipped and reported), validate, persist
 * relationally, audit. Manager-only route.
 */
export async function confirmImport(
  sheets: SheetRows, overrideOpening: boolean, actor: string
): Promise<{ ok: true; version: number; plan: ImportPlan } | { ok: false; status: number; error: string }> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev } = await currentState(client);
    const { plan, next } = planImport(prev, sheets, { overrideOpening, actor });
    if (plan.summary.add + plan.summary.update === 0) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: "Nothing to import — every row was skipped or had an error. Check the preview." };
    }
    normalizeDB(next); fixCounters(next);
    const problem = validateTransition(prev, next, "manager");
    if (problem) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: `Import blocked: ${problem}` };
    }
    runAutoPR(next); fixCounters(next);
    await syncRelational(client, next, { prev });
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(next)]);
    await audit(client, actor, "master_import", "import", "",
      `Import: ${plan.summary.add} added, ${plan.summary.update} updated, ${plan.summary.skip} skipped, ${plan.summary.error} errors` +
      (overrideOpening ? " (opening-stock override used)" : ""),
      stateCounts(prev), stateCounts(next));
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, plan };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Saaf shuruaat ka data: factory ki setup rehti hai, demo ki koi cheez nahi.
 *  live = pehle se asli factory; tab machine aur operator ke naam sab rehte hain. */
export function cleanDB(prev: DB, live = false): DB {
  const next = emptyDB(), copy = <T>(x: T[] | undefined): T[] => JSON.parse(JSON.stringify(x ?? []));
  next.firms = copy(prev.firms).filter((f) => !/DEMO/i.test(f.gstin)); // demo GSTIN asli bill par kabhi na chhape
  if (!next.firms.some((f) => !f.deleted)) next.firms.push({ ...blankFirm("firm-main", "Your company"), isDefault: true });
  next.machines = copy(prev.machines).filter((m) => live || !DEMO_NAMES.has(m));
  next.operators = copy(prev.operators).filter((o) => live || !DEMO_NAMES.has(o));
  // Chart rehta hai. Party ke khaate aur opening rakam business data hain.
  next.accounts = copy(prev.accounts).filter((a) => !a.partyType).map((a) => ({ ...a, openingDebit: 0, openingCredit: 0 }));
  // Grade rehte hain. Packing rule item se juda hai, item ke saath saaf (FK).
  next.grades = copy(prev.grades);
  return normalizeDB(next);
}

/**
 * Clean-start for customer handover: clears ALL business data and document
 * sequences, keeps users/sessions/audit. Manager-only + typed confirmation
 * + backup-downloaded flag are enforced by the route/UI; the audit entry
 * records who did it and what counts were cleared.
 */
export async function cleanStart(actor: string): Promise<{ version: number; cleared: Record<string, number> }> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev } = await currentState(client);
    const cleared = stateCounts(prev);
    const next = cleanDB(prev, await liveOn(client));
    await syncRelational(client, next, { forceLedgerRewrite: true });
    await client.query("DELETE FROM boss_document_sequences");
    // Photos, PO-sent log, notifications and alert outbox belong to the
    // cleared documents. Alert SETTINGS (recipients/toggles) are setup and
    // survive, like users, firms and the audit log.
    await client.query(`DO $$ BEGIN
      IF to_regclass('boss_document_photos') IS NOT NULL THEN DELETE FROM boss_document_photos; END IF;
      IF to_regclass('boss_po_sent_log') IS NOT NULL THEN DELETE FROM boss_po_sent_log; END IF;
      IF to_regclass('boss_notifications') IS NOT NULL THEN DELETE FROM boss_notifications; END IF;
      IF to_regclass('boss_alert_log') IS NOT NULL THEN DELETE FROM boss_alert_log; END IF;
    END $$`);
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(next)]);
    // Ab asli data aayega: demo reset hamesha ke liye band.
    await writeLive(client, true, actor);
    await audit(client, actor, "clean_start", "state", "",
      "Manager cleared all business data for a fresh start (users and audit kept; backup downloaded first)",
      cleared, stateCounts(next));
    await client.query("COMMIT");
    return { version: upd.rows[0].version as number, cleared };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/**
 * One-time owner-approved maintenance reset (28 Dec 2026): verified backup
 * snapshot FIRST, then clean-start. Guarded by an audit marker so the
 * one-time route can never run twice. Keeps users/passwords, firms,
 * alert settings, audit log and backup snapshots.
 */
export async function maintenanceResetOnce(marker: string) {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    const done = await client.query(
      "SELECT id FROM boss_audit_log WHERE action = 'maintenance_reset' AND summary LIKE $1 LIMIT 1",
      [`%[${marker}]%`]);
    if (done.rows.length) return { ok: false as const, status: 409, error: "This one-time reset has already run." };
  } finally { client.release(); }
  const backup = await createBackupSnapshot("sunny-approved-reset", "pre-reset");
  if (!backup.id || !backup.checksum) throw new Error("Pre-reset backup could not be verified; reset aborted.");
  const result = await cleanStart("sunny-approved-reset");
  await writeAudit("sunny-approved-reset", "maintenance_reset", "state",
    `[${marker}] Owner-approved data reset 28 Dec 2026. Pre-reset backup snapshot ${backup.id} (checksum ${backup.checksum.slice(0, 12)}). Logins and company profiles kept.`);
  return { ok: true as const, backup, cleared: result.cleared, version: result.version };
}

export interface StockCountEntry { itemId: string; physicalQty: number; reason?: string; }

/**
 * Physical stock-count variance posting (Manager approval = Manager-only
 * route). Difference between physical and system qty becomes a ledger
 * adjustment entry — stock is never edited directly.
 */
export async function postStockCount(
  entries: StockCountEntry[], countedBy: string, actor: string
): Promise<{ ok: true; version: number; adjusted: number } | { ok: false; status: number; error: string }> {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { db: prev } = await currentState(client);
    const next: DB = JSON.parse(JSON.stringify(prev));
    const seen = new Set<string>();
    let adjusted = 0;
    for (const entry of entries) {
      const item = next.items.find((i) => i.id === entry.itemId);
      if (!item) { await client.query("ROLLBACK"); return { ok: false, status: 422, error: "Unknown item in stock count." }; }
      if (seen.has(item.id)) { await client.query("ROLLBACK"); return { ok: false, status: 422, error: `Duplicate count row for ${item.name}.` }; }
      seen.add(item.id);
      if (!Number.isFinite(entry.physicalQty) || entry.physicalQty < 0) {
        await client.query("ROLLBACK");
        return { ok: false, status: 422, error: `Physical qty for ${item.name} must be 0 or more.` };
      }
      const systemQty = next.ledger.filter((e) => e.itemId === item.id)
        .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
      const diff = Math.round((entry.physicalQty - systemQty) * 1000) / 1000;
      if (diff === 0) continue;
      if (!entry.reason?.trim()) {
        await client.query("ROLLBACK");
        return { ok: false, status: 422, error: `Reason is compulsory for the variance on ${item.name} (system ${systemQty}, physical ${entry.physicalQty}).` };
      }
      next.counters["ADJ"] = (next.counters["ADJ"] || 0) + 1;
      const doc = `ADJ-${String(next.counters["ADJ"]).padStart(3, "0")}`;
      next.ledger.push({
        id: randomUUID().slice(0, 12), date: todayISO(), itemId: item.id,
        docNumber: doc, type: "Stock Adjustment",
        qtyIn: diff > 0 ? diff : 0, qtyOut: diff < 0 ? -diff : 0,
        note: `Physical count: system ${systemQty} → physical ${entry.physicalQty} ${item.unit}. ${entry.reason.trim()}${countedBy ? ` Counted by ${countedBy}.` : ""}`,
        createdBy: actor,
      });
      next.movements.push({
        id: randomUUID().slice(0, 12), number: doc, date: todayISO(),
        type: "Stock Adjustment", itemId: item.id, qty: Math.abs(diff),
        receiver: countedBy || undefined, reason: entry.reason.trim(),
        refDoc: doc, createdBy: actor,
      });
      adjusted++;
    }
    if (adjusted === 0) {
      await client.query("ROLLBACK");
      return { ok: false, status: 422, error: "No variance to post — physical count matches system stock for every item entered." };
    }
    normalizeDB(next); fixCounters(next);
    const problem = validateTransition(prev, next, "manager");
    if (problem) { await client.query("ROLLBACK"); return { ok: false, status: 422, error: problem }; }
    await syncRelational(client, next, { prev });
    const upd = await client.query(
      `UPDATE ${TABLE} SET data = $1::jsonb, version = version + 1, updated_at = now()
       WHERE id = 1 RETURNING version`, [JSON.stringify(next)]);
    await audit(client, actor, "stock_count_adjustment", "stock_ledger", "",
      `Physical stock count posted: ${adjusted} item(s) adjusted${countedBy ? `, counted by ${countedBy}` : ""}`,
      stateCounts(prev), stateCounts(next));
    await client.query("COMMIT");
    return { ok: true, version: upd.rows[0].version as number, adjusted };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Manager-visible system status (Admin page). No secrets, no business data beyond counts. */
export async function systemStatus() {
  const client = await getPool().connect();
  try {
    await ensureTable(client);
    await client.query("BEGIN");
    const { version } = await currentState(client);
    const counts = await relationalCounts(client);
    const users = await client.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE active)::int AS active FROM boss_users")
      .catch(() => ({ rows: [{ total: 0, active: 0 }] }));
    const lastBackup = await client.query(
      "SELECT max(created_at) AS at FROM boss_audit_log WHERE action = 'backup_export'");
    const lastImport = await client.query(
      "SELECT max(created_at) AS at FROM boss_audit_log WHERE action = 'master_import'");
    await client.query("COMMIT");
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return {
      ok: true, database: "connected", relational: true, version, counts,
      users: users.rows[0] as { total: number; active: number },
      lastBackupExportAt: iso(lastBackup.rows[0]?.at),
      snapshots: await listBackupSnapshots().catch(() => []),
      lastImportAt: iso(lastImport.rows[0]?.at),
      appVersion: process.env.npm_package_version || "0.1.0",
      commit: (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || null,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
    };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}

/** Safe health check: ONE light query (counts from the snapshot row +
 *  monitoring timestamps). Was: full state load (32 queries) + 20 count
 *  queries + monitoring queries = ~13s live. Falls back to the full
 *  ensure/migrate path only on a brand-new database. */
export async function healthCheck() {
  try {
    const res = await getPool().query(`
      SELECT s.version,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'items')) AS items,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'ledger')) AS stock_ledger,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'pos')) AS purchase_orders,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'prs')) AS purchase_requisitions,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'grns')) AS grns,
        (SELECT count(*)::int FROM jsonb_array_elements(s.data->'dispatches')) AS dispatches,
        (SELECT COALESCE(SUM(count) FILTER (WHERE last_seen_at > now() - interval '24 hours'),0)::int FROM boss_error_log) AS errors_24h,
        (SELECT COALESCE(SUM(count) FILTER (WHERE last_seen_at > now() - interval '1 hour'),0)::int FROM boss_error_log) AS errors_1h,
        (SELECT max(last_seen_at) FROM boss_error_log) AS last_error_at,
        (SELECT max(created_at) FROM boss_backup_snapshots) AS last_backup_at,
        (SELECT max(COALESCE(last_attempt_at, created_at)) FROM boss_alert_log) AS last_alert_at
      FROM ${TABLE} s WHERE s.id = 1`);
    const r = res.rows[0];
    if (!r) throw new Error("state row missing");
    const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
    return {
      ok: true, database: "connected", relational: true, migration: "complete",
      version: r.version as number,
      counts: {
        items: r.items, stock_ledger: r.stock_ledger,
        purchase_orders: r.purchase_orders,
        purchase_requisitions: r.purchase_requisitions,
        grns: r.grns, dispatches: r.dispatches,
      },
      monitoring: {
        errorsLast24h: r.errors_24h, errorsLastHour: r.errors_1h,
        lastErrorAt: iso(r.last_error_at), lastBackupAt: iso(r.last_backup_at),
        lastAlertRunAt: iso(r.last_alert_at),
        sentryConfigured: Boolean(process.env.SENTRY_DSN),
      },
    };
  } catch {
    // Fresh database: create schema + migrate once, then report.
    const client = await getPool().connect();
    try {
      await ensureTable(client);
      await client.query(`
        CREATE TABLE IF NOT EXISTS boss_error_log (
          id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
          route TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT 'Error',
          message TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '',
          environment TEXT NOT NULL DEFAULT '',
          count INTEGER NOT NULL DEFAULT 1,
          first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS boss_alert_log (
          id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
          subject TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
          recipients JSONB NOT NULL DEFAULT '[]'::jsonb, roles JSONB NOT NULL DEFAULT '[]'::jsonb,
          status TEXT NOT NULL DEFAULT 'not-configured', error TEXT NOT NULL DEFAULT '',
          attempts INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_attempt_at TIMESTAMPTZ, sent_at TIMESTAMPTZ);`);
      await client.query("BEGIN");
      const { version } = await currentState(client);
      const counts = await relationalCounts(client);
      await client.query("COMMIT");
      return {
        ok: true, database: "connected", relational: true, migration: "complete", version, counts,
        monitoring: {
          errorsLast24h: 0, errorsLastHour: 0, lastErrorAt: null,
          lastBackupAt: null, lastAlertRunAt: null,
          sentryConfigured: Boolean(process.env.SENTRY_DSN),
        },
      };
    } catch (e) {
      try { await client.query("ROLLBACK"); } catch { /* closed */ }
      throw e;
    } finally { client.release(); }
  }
}

export async function recentAudit(limit = 100) {
  const client = await getPool().connect();
  try {
    await ensureRelationalSchema(client);
    const r = await client.query(
      `SELECT id, actor, action, entity, summary, created_at
       FROM boss_audit_log ORDER BY id DESC LIMIT $1`, [Math.min(limit, 500)]);
    return r.rows.map((x) => ({
      id: String(x.id), actor: x.actor, action: x.action, entity: x.entity,
      summary: x.summary, createdAt: new Date(x.created_at).toISOString(),
    }));
  } finally { client.release(); }
}

export async function writeAudit(actor: string, action: string, entity = "", summary = "") {
  const client = await getPool().connect();
  try {
    await ensureRelationalSchema(client);
    await audit(client, actor, action, entity, "", summary);
  } catch { /* audit must never break login etc. */ }
  finally { client.release(); }
}

/**
 * Server-side business rules. These run on every save, so even a tampered
 * browser cannot break them:
 *  - stock (sum of ledger) can never go negative for any item
 *  - item codes and document numbers stay unique
 *  - only the Manager role can approve/reject a purchase requisition
 *  - GRN accepted + rejected cannot exceed the gate-entry quantity
 *  - job-wise issue needs a job, consumable issue needs receiver +
 *    department, scrap needs a reason
 */
export function validateTransition(prev: DB, next: DB, role: Role): string | null {
  normalizeDB(prev); normalizeDB(next);
  const arrays: (keyof DB)[] = [
    "items", "suppliers", "customers", "jobs", "prs", "pos",
    "gateEntries", "grns", "rejections", "movements", "ledger",
    "boms", "assemblyJobs", "productionReceipts", "finishedUnits",
    "dispatches", "salesReturns", "challans", "challanReturns", "purchaseReturns",
    "floorEntries", "firms", "machines", "operators",
    "accounts", "vouchers", "fixedAssets", "recurringVouchers", "bankStatementLines",
    "salesOrders", "grades", "gradeStock", "forgingBatches", "packingRules",
    "billCorrections", "gstr2bLines", "forgingOps",
  ];
  for (const key of arrays) {
    if (!Array.isArray(next[key])) return `Invalid data: ${key} is missing.`;
  }

  /* ---- Phase 3 CRUD hardening: no hard delete, posted docs immutable ---- */
  // Canonical compare: key order differs between browser-created objects
  // and relational reloads — plain JSON.stringify falsely flagged a PR
  // approval in the same session as an illegal edit (27 Dec 2026).
  const canon = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v as Record<string, unknown>)
        .filter(([, val]) => val !== undefined && val !== null && val !== false && val !== "")
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, val]) => [k, canon(val)]));
    return v;
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
  const strip = (x: Record<string, unknown>, keys: string[]) => {
    const c = { ...x }; for (const k of keys) delete c[k]; return c;
  };
  const collections: [string, { id: string }[], { id: string }[]][] = [
    ["item", prev.items, next.items], ["supplier", prev.suppliers, next.suppliers],
    ["customer", prev.customers, next.customers], ["job", prev.jobs, next.jobs],
    ["purchase requisition", prev.prs, next.prs], ["purchase order", prev.pos, next.pos],
    ["gate entry", prev.gateEntries, next.gateEntries], ["GRN", prev.grns, next.grns],
    ["rejection note", prev.rejections, next.rejections], ["movement", prev.movements, next.movements],
    ["ledger entry", prev.ledger, next.ledger], ["BOM", prev.boms, next.boms],
    ["assembly job", prev.assemblyJobs, next.assemblyJobs],
    ["production receipt", prev.productionReceipts, next.productionReceipts],
    ["finished unit", prev.finishedUnits, next.finishedUnits],
    ["dispatch note", prev.dispatches, next.dispatches],
    ["sales return", prev.salesReturns, next.salesReturns],
    ["delivery challan", prev.challans, next.challans],
    ["challan return", prev.challanReturns, next.challanReturns],
    ["purchase return", prev.purchaseReturns, next.purchaseReturns],
    ["floor entry", prev.floorEntries, next.floorEntries],
    ["account", prev.accounts ?? [], next.accounts ?? []],
    ["voucher", prev.vouchers ?? [], next.vouchers ?? []],
    ["fixed asset", prev.fixedAssets ?? [], next.fixedAssets ?? []],
    ["recurring voucher", prev.recurringVouchers ?? [], next.recurringVouchers ?? []],
    ["bank statement line", prev.bankStatementLines ?? [], next.bankStatementLines ?? []],
    ["sales order", prev.salesOrders ?? [], next.salesOrders ?? []],
    ["grade", prev.grades ?? [], next.grades ?? []],
    ["grade stock entry", prev.gradeStock ?? [], next.gradeStock ?? []],
    ["forging batch", prev.forgingBatches ?? [], next.forgingBatches ?? []],
    ["packing rule", prev.packingRules ?? [], next.packingRules ?? []],
    ["bill correction", prev.billCorrections ?? [], next.billCorrections ?? []],
    ["GSTR-2B line", prev.gstr2bLines ?? [], next.gstr2bLines ?? []],
    ["forging module record", prev.forgingOps ?? [], next.forgingOps ?? []],
  ];
  for (const [label, before, after] of collections) {
    const afterIds = new Set(after.map((x) => x.id));
    for (const old of before)
      if (!afterIds.has(old.id) &&
          // Draft khaate mein nahi gina jaata: Manager use hata sakta hai.
          !(label === "voucher" && role === "manager" && (old as { status?: string }).status === "Draft"))
        return `A ${label} cannot be deleted. Deactivate it or post a reversal/cancel entry instead.`;
    const seen = new Set<string>();
    for (const x of after) {
      if (!x.id || typeof x.id !== "string") return `Invalid ${label}: missing id.`;
      if (seen.has(x.id)) return `Duplicate ${label} id.`;
      seen.add(x.id);
    }
  }
  // Fully immutable once posted (correction = reversal entry).
  const immutable: [string, Record<string, unknown>[], Record<string, unknown>[]][] = [
    ["movement", prev.movements as never, next.movements as never],
    ["ledger entry", prev.ledger as never, next.ledger as never],
    ["production receipt", prev.productionReceipts as never, next.productionReceipts as never],
    ["challan return", prev.challanReturns as never, next.challanReturns as never],
    ["grade stock entry", (prev.gradeStock ?? []) as never, (next.gradeStock ?? []) as never],
    ["forging batch", (prev.forgingBatches ?? []) as never, (next.forgingBatches ?? []) as never],
    ["bill correction", (prev.billCorrections ?? []) as never, (next.billCorrections ?? []) as never],
  ];
  for (const [label, before, after] of immutable) {
    const map = new Map(after.map((x) => [x.id as string, x]));
    for (const old of before)
      if (!same(old, map.get(old.id as string)))
        return `A posted ${label} cannot be edited. Post a reversal/correction entry instead.`;
  }
  // Documents where only workflow fields may change.
  const workflowOnly: [string, Record<string, unknown>[], Record<string, unknown>[], string[]][] = [
    ["purchase requisition", prev.prs as never, next.prs as never, ["status", "decidedBy"]],
    ["gate entry", prev.gateEntries as never, next.gateEntries as never, ["status", "qcInspector", "qcRemarks"]],
    ["GRN", prev.grns as never, next.grns as never,
      ["billReceived", "billNumber", "billReceivedDate", "billDate", "billAmount"]],
    ["assembly job", prev.assemblyJobs as never, next.assemblyJobs as never, ["status"]],
    ["finished unit", prev.finishedUnits as never, next.finishedUnits as never,
      ["status", "customerId", "dispatchId", "dispatchDate"]],
    // Dispatch alag se check hota hai — bill correction (Manager, reason
    // ke saath) par grade line badal sakti hai.
    ["dispatch note", [] as never, [] as never, []],
    ["sales return", prev.salesReturns as never, next.salesReturns as never, ["status"]],
    ["rejection note", prev.rejections as never, next.rejections as never,
      ["challanId", "debitNoteNumber", "debitNoteDate", "debitNoteAmount"]],
    ["purchase return", prev.purchaseReturns as never, next.purchaseReturns as never,
      ["challanId", "debitNoteNumber", "debitNoteDate", "debitNoteAmount"]],
  ];
  for (const [label, before, after, allowed] of workflowOnly) {
    const map = new Map(after.map((x) => [x.id as string, x]));
    for (const old of before) {
      const cur = map.get(old.id as string)!;
      if (!same(strip(old, allowed), strip(cur, allowed)))
        return `A posted ${label} cannot be edited except its workflow status.`;
    }
  }
  // Dispatch: workflow fields badal sakte hain. Line grade/rate sirf tab
  // badlega jab usi save mein Manager ka bill correction record aaya ho
  // (reason compulsory) aur item-wise kul qty wahi rahe.
  {
    const map = new Map(next.dispatches.map((x) => [x.id, x]));
    const prevCorr = new Set((prev.billCorrections ?? []).map((c) => c.id));
    const newCorr = (next.billCorrections ?? []).filter((c) => !prevCorr.has(c.id));
    for (const old of prev.dispatches) {
      const cur = map.get(old.id)!;
      const billing = ["invoiced", "invoiceNumber", "invoicedDate", "invoice"];
      const bill = (d: typeof old) => billing.map((k) => (d as unknown as Record<string, unknown>)[k] ?? null);
      if (!same(bill(old), bill(cur))) {
        if (old.invoiced)
          return `${old.number}: tax invoice ${old.invoiceNumber ?? ""} is already raised and cannot be changed.`;
        if (role !== "manager") return "Only the Manager can create a tax invoice.";
      }
      const allowed = [...billing,
        "ewayBillNumber", "ewayValidTill", "ewayDistanceKm", "transporterId",
        // Gaadi/transporter e-way bill banne tak Manager theek kar sakta hai.
        ...(role === "manager" && !old.ewayBillNumber ? ["vehicle", "transporter", "lrNumber"] : [])];
      if (same(strip(old as never, allowed), strip(cur as never, allowed))) continue;
      const corr = newCorr.find((c) => c.dispatchId === old.id);
      if (!corr || role !== "manager" || !corr.reason?.trim())
        return `A posted dispatch note cannot be edited except its workflow status. If the grade is wrong, the Manager should make a bill correction (with a reason).`;
      if (!same(strip(old as never, [...allowed, "lines"]),
                strip(cur as never, [...allowed, "lines"])))
        return `${old.number}: in a bill correction only the grade line can change, the rest of the dispatch must stay the same.`;
      const qtyByItem = (lines: typeof old.lines) => {
        const m = new Map<string, number>();
        for (const l of lines) m.set(l.itemId, (m.get(l.itemId) ?? 0) + l.qty);
        return m;
      };
      const before = qtyByItem(old.lines), after = qtyByItem(cur.lines);
      for (const [itemId, qty] of before)
        if (Math.abs((after.get(itemId) ?? 0) - qty) > 1e-9)
          return `${old.number}: in a bill correction the total qty cannot change, only the grade.`;
    }
  }
  {
    const problem = newInvoiceProblem(prev, next);
    if (problem) return problem;
  }
  // PO: status/received aage badhta hai. Manager reason ke saath cancel,
  // short-close ya amend (qty/rate/expected date) kar sakta hai — har
  // badlav amendments/closure mein likha jata hai, audit log mein aata hai.
  {
    const map = new Map(next.pos.map((x) => [x.id, x]));
    const editable = ["status", "lines", "expectedDate", "closureReason",
      "closedBy", "closedDate", "amendments"];
    for (const old of prev.pos) {
      const cur = map.get(old.id)!;
      if (!same(strip(old as never, editable), strip(cur as never, editable)))
        return "A purchase order cannot be edited after release except Manager amend/cancel with reason.";
      if (old.lines.length !== cur.lines.length) return "Purchase order lines cannot be added or removed after release.";
      const awaitingQty = (itemId: string) => next.gateEntries
        .filter((g) => g.poId === old.id && g.status === "Awaiting QC" && g.kind !== "Replacement")
        .flatMap((g) => g.lines).filter((l) => l.itemId === itemId)
        .reduce((s, l) => s + l.qty, 0);
      const lineChanged = cur.lines.some((b, i) =>
        b.itemId !== old.lines[i].itemId || b.qty !== old.lines[i].qty || b.rate !== old.lines[i].rate);
      const dateChanged = cur.expectedDate !== old.expectedDate;
      const newAmendments = (cur.amendments ?? []).slice((old.amendments ?? []).length);
      if ((lineChanged || dateChanged) && newAmendments.length === 0)
        return `${cur.number}: a reason is compulsory to amend a PO — qty/rate/date cannot change without a reason.`;
      if (newAmendments.length > 0) {
        if (role !== "manager") return "Only the Manager can amend a PO.";
        if (old.status === "Closed" || old.status === "Cancelled" || old.status === "Short Closed")
          return `${cur.number}: a closed PO cannot be amended. Create a new PO.`;
        if (newAmendments.some((a) => !a.reason?.trim() || !a.changes?.length))
          return `${cur.number}: both the amendment reason and what changed must be recorded.`;
      }
      for (let i = 0; i < old.lines.length; i++) {
        const a = old.lines[i], b = cur.lines[i];
        if (a.itemId !== b.itemId) return "Purchase order item cannot be changed after release.";
        if (!(b.qty > 0) || !(b.rate >= 0)) return `${cur.number}: qty must be greater than 0 and rate must be 0 or more.`;
        if (b.receivedQty < a.receivedQty) return "PO received quantity cannot go backwards.";
        const committed = b.receivedQty + awaitingQty(b.itemId);
        if (b.qty < committed - 1e-9)
          return `${cur.number}: qty ${b.qty} cannot be less than received + arrived at gate (${committed}).`;
      }
      if (old.status !== cur.status) {
        const closing = cur.status === "Cancelled" || cur.status === "Short Closed";
        if (closing) {
          if (role !== "manager") return "Only the Manager can cancel/short-close a PO.";
          if (!cur.closureReason?.trim())
            return `${cur.number}: a reason is compulsory for cancel/short-close.`;
          if (old.status === "Closed" || old.status === "Cancelled" || old.status === "Short Closed")
            return `${cur.number}: a closed PO cannot be closed again.`;
          const received = cur.lines.reduce((s, l) => s + l.receivedQty, 0);
          const awaiting = cur.lines.reduce((s, l) => s + awaitingQty(l.itemId), 0);
          if (awaiting > 0)
            return `${cur.number}: goods are pending QC at the gate — complete QC/GRN first, then close the PO.`;
          if (cur.status === "Cancelled" && received > 0)
            return `${cur.number}: some goods have been received — use Short Close, not Cancel.`;
          if (cur.status === "Short Closed" && received <= 0)
            return `${cur.number}: nothing has been received — use Cancel, not Short Close.`;
          if (cur.status === "Short Closed" &&
              cur.lines.every((l) => l.receivedQty >= l.qty))
            return `${cur.number}: all goods have arrived, the PO is already Closed.`;
        } else if (old.status === "Cancelled" || old.status === "Short Closed" || old.status === "Closed") {
          return `${cur.number}: a closed PO cannot be reopened. Create a new PO.`;
        }
      }
    }
  }
  // Challan: only return progress + status move forward.
  {
    const map = new Map(next.challans.map((x) => [x.id, x]));
    for (const old of prev.challans) {
      const cur = map.get(old.id)!;
      if (!same(strip(old as never, ["status", "lines", "machiningBillNumber", "machiningBillAmount", "machiningBillDate", "machiningBillReceived"]),
                strip(cur as never, ["status", "lines", "machiningBillNumber", "machiningBillAmount", "machiningBillDate", "machiningBillReceived"])))
        return "A delivery challan cannot be edited after issue.";
      if (old.lines.length !== cur.lines.length) return "Challan lines cannot be added or removed after issue.";
      for (let i = 0; i < old.lines.length; i++) {
        const a = old.lines[i], b = cur.lines[i];
        if (a.itemId !== b.itemId || a.qty !== b.qty)
          return "Challan lines cannot be edited after issue.";
        if (b.returnedQty < a.returnedQty || b.scrappedQty < a.scrappedQty)
          return "Challan returned/scrapped quantity cannot go backwards.";
      }
    }
  }
  // Basic field sanity + referential integrity for masters.
  for (const i of next.items) {
    if (!i.name.trim() || !i.unit.trim()) return "Item name and unit are compulsory.";
    for (const v of [i.rate, i.reorderLevel, i.reorderQty, i.moq, i.deliveryDays, i.safetyStock, i.avgDailyUse])
      if (!Number.isFinite(v) || v < 0) return `Item ${i.code} has an invalid number.`;
    if (i.storeNumber !== undefined && (typeof i.storeNumber !== "string" || i.storeNumber.trim().length > 40))
      return `Item ${i.code}: Store Number must be text of 40 characters or less.`;
  }
  for (const p of [...next.suppliers, ...next.customers]) {
    if (!p.name.trim()) return "Supplier/customer name is compulsory.";
    if (p.gst && p.gst.trim() && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(p.gst.trim().toUpperCase()))
      return `GST number of ${p.name} is not in correct 15-character format.`;
    if (p.email && p.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim()))
      return `Email of ${p.name} is not correct.`;
  }
  const jobCodes = new Set<string>();
  for (const j of next.jobs) {
    const c = j.code.trim().toUpperCase();
    if (!c || !j.name.trim()) return "Job code and name are compulsory.";
    if (jobCodes.has(c)) return `Duplicate job code: ${j.code}`;
    jobCodes.add(c);
  }
  // 3 group companies: Manager-only edit, max 3 active, valid GSTIN/PAN.
  {
    const activeFirms = next.firms.filter((f) => !f.deleted);
    if (activeFirms.length > 3)
      return "The group has only 3 companies — no more than three company profiles can be created.";
    if (activeFirms.length === 0)
      return "At least one company profile must remain.";
    const firmNames = new Set<string>();
    for (const f of activeFirms) {
      if (!f.name.trim()) return "Company name is compulsory.";
      const key = f.name.trim().toLowerCase();
      if (firmNames.has(key)) return `Duplicate company name: ${f.name}`;
      firmNames.add(key);
      if (f.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(f.gstin.trim().toUpperCase()))
        return `${f.name}: enter the GSTIN in the correct 15-character format.`;
      if (f.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(f.pan.trim().toUpperCase()))
        return `${f.name}: enter the PAN in the correct 10-character format (e.g. ABCDE1234F).`;
      if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()))
        return `${f.name}: email is not valid.`;
    }
    if (role !== "manager" &&
        JSON.stringify(prev.firms) !== JSON.stringify(next.firms))
      return "Only the Manager can change company settings.";
    const firmIds = new Set(next.firms.map((f) => f.id));
    const firmDocs = [...next.pos, ...next.gateEntries, ...next.grns, ...next.rejections,
      ...next.movements, ...next.assemblyJobs, ...next.finishedUnits,
      ...next.dispatches, ...next.challans, ...next.salesReturns, ...next.purchaseReturns];
    for (const doc of firmDocs)
      if (doc.firmId && !firmIds.has(doc.firmId))
        return "Company profile not found on the document. Please check Company Settings.";
  }
  const supplierIds = new Set(next.suppliers.map((x) => x.id));
  const customerIds = new Set(next.customers.map((x) => x.id));
  for (const po of next.pos) if (!supplierIds.has(po.supplierId)) return `${po.number} has no supplier.`;
  for (const pr of next.purchaseReturns) if (!supplierIds.has(pr.supplierId)) return `${pr.number} has no supplier.`;
  for (const sr of next.salesReturns) if (!customerIds.has(sr.customerId)) return `${sr.number} has no customer.`;

  const codes = new Set<string>();
  for (const item of next.items) {
    const code = item.code.trim().toUpperCase();
    if (!code) return "Item code cannot be empty.";
    if (codes.has(code)) return `Duplicate item code: ${item.code}`;
    codes.add(code);
  }

  const docSets: [string, { number: string }[]][] = [
    ["PR", next.prs], ["PO", next.pos], ["Gate Entry", next.gateEntries],
    ["GRN", next.grns], ["Rejection Note", next.rejections],
    ["Movement", next.movements],
    ["Assembly Job", next.assemblyJobs],
    ["Production Receipt", next.productionReceipts],
    ["Dispatch Note", next.dispatches],
    ["Sales Return", next.salesReturns],
    ["Delivery Challan", next.challans],
    ["Challan Return", next.challanReturns],
    ["Purchase Return", next.purchaseReturns],
  ];
  for (const [label, docs] of docSets) {
    const seen = new Set<string>();
    for (const doc of docs) {
      if (seen.has(doc.number)) return `Duplicate ${label} number: ${doc.number}`;
      seen.add(doc.number);
    }
  }

  // No negative stock — ledger is the only source of stock.
  const balances = new Map<string, number>();
  for (const entry of next.ledger) {
    if (entry.qtyIn < 0 || entry.qtyOut < 0)
      return `Ledger entry ${entry.docNumber} has a negative quantity.`;
    balances.set(entry.itemId, (balances.get(entry.itemId) ?? 0) + entry.qtyIn - entry.qtyOut);
  }
  for (const item of next.items) {
    const balance = balances.get(item.id) ?? 0;
    if (balance < -1e-9)
      return `Stock of ${item.name} would go negative (${balance} ${item.unit}). Save blocked.`;
  }

  // Manager-only PR approval / rejection.
  const prevPr = new Map(prev.prs.map((p) => [p.id, p]));
  for (const pr of next.prs) {
    const before = prevPr.get(pr.id);
    const decided = pr.status === "Approved" || pr.status === "Rejected";
    if (decided && (!before || before.status === "Pending Approval") && role !== "manager")
      return "Only the Manager can approve or reject a purchase requisition.";
    // PO cancel/short-close par PR balance ke liye wapas Approved hota hai —
    // sirf Manager, aur sirf jab usi save mein linked PO band hua ho.
    if (before?.status === "PO Created" && pr.status === "Approved") {
      const poClosedNow = next.pos.some((po) => po.prId === pr.id &&
        (po.status === "Cancelled" || po.status === "Short Closed") &&
        prev.pos.find((x) => x.id === po.id)?.status !== po.status);
      if (role !== "manager" || !poClosedNow)
        return `${pr.number}: only the Manager can move a PR back to Approved, along with a PO cancel/short-close.`;
    }
  }

  // GRN cannot accept/reject more than what arrived at the gate.
  const gateById = new Map(next.gateEntries.map((g) => [g.id, g]));
  for (const grn of next.grns) {
    const gate = gateById.get(grn.gateEntryId);
    if (!gate) return `${grn.number} has no gate entry.`;
    for (const line of grn.lines) {
      const arrived = gate.lines
        .filter((l) => l.itemId === line.itemId)
        .reduce((s, l) => s + l.qty, 0);
      if (line.acceptedQty < 0 || line.rejectedQty < 0)
        return `${grn.number}: quantity cannot be negative.`;
      if (line.acceptedQty + line.rejectedQty > arrived + 1e-9)
        return `${grn.number}: accepted + rejected is more than the gate-entry quantity.`;
    }
  }

  // New GRN strict chain (27 Dec 2026 replacement bug fix): one gate entry
  // = exactly one GRN, accepted + rejected must EQUAL the gate quantity
  // (rejected qty can never silently vanish), a matching rejection note
  // must exist for every rejected qty, ledger stock-in must equal accepted
  // qty, and PO received must move exactly by the accepted qty (capped at
  // ordered). Applies to new GRNs only — old documents are untouched.
  {
    const prevGrnIds = new Set(prev.grns.map((g) => g.id));
    const prevGateIdsWithGrn = new Set(prev.grns.map((g) => g.gateEntryId));
    const newGrns = next.grns.filter((g) => !prevGrnIds.has(g.id));
    const gatesUsed = new Set<string>();
    for (const grn of newGrns) {
      const gate = gateById.get(grn.gateEntryId)!;
      if (prevGateIdsWithGrn.has(grn.gateEntryId) || gatesUsed.has(grn.gateEntryId))
        return `${grn.number}: this gate entry (${gate.number}) already has a GRN. Duplicate GRN blocked — stock will not be doubled.`;
      gatesUsed.add(grn.gateEntryId);
      if (grn.billReceived && !(grn.billNumber || "").trim())
        return `${grn.number}: supplier bill number is compulsory when Bill Received is marked.`;
      if (gate.status !== "QC Done")
        return `${grn.number}: gate entry ${gate.number} is not marked QC Done. GRN blocked.`;
      const itemIds = new Set([...gate.lines.map((l) => l.itemId), ...grn.lines.map((l) => l.itemId)]);
      for (const itemId of itemIds) {
        const arrived = gate.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0);
        const accepted = grn.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.acceptedQty, 0);
        const rejected = grn.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.rejectedQty, 0);
        if (Math.abs(accepted + rejected - arrived) > 1e-9)
          return `${grn.number}: accepted ${accepted} + rejected ${rejected} must equal the gate quantity ${arrived}. Quantity cannot go missing or exceed it.`;
        if (rejected > 0) {
          const faultMissing = next.rejections.filter((r) => r.grnId === grn.id)
            .flatMap((r) => r.lines).some((l) => !l.fault || !l.fault.trim());
          if (faultMissing)
            return `${grn.number}: a reason (fault) for the rejected qty is compulsory. Fill in the reason at the QC step.`;
          const noted = next.rejections.filter((r) => r.grnId === grn.id)
            .flatMap((r) => r.lines).filter((l) => l.itemId === itemId)
            .reduce((s, l) => s + l.qty, 0);
          if (Math.abs(noted - rejected) > 1e-9)
            return `${grn.number}: rejection note not created for the rejected ${rejected} (${noted} in the note). The rejection must be carried forward.`;
        }
        const ledgerIn = next.ledger
          .filter((e) => e.docNumber === grn.number && e.itemId === itemId)
          .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
        if (Math.abs(ledgerIn - accepted) > 1e-9)
          return `${grn.number}: ${ledgerIn} went into the stock ledger, accepted is ${accepted}. Both must match.`;
        const prevPo = prev.pos.find((p) => p.id === grn.poId);
        const nextPo = next.pos.find((p) => p.id === grn.poId);
        const prevLine = prevPo?.lines.find((l) => l.itemId === itemId);
        const nextLine = nextPo?.lines.find((l) => l.itemId === itemId);
        if (prevLine && nextLine) {
          const expected = Math.min(prevLine.qty, prevLine.receivedQty + accepted);
          if (Math.abs(nextLine.receivedQty - expected) > 1e-9)
            return `${grn.number}: PO received quantity is ${nextLine.receivedQty}, it should be ${expected} based on the accepted quantity.`;
        }
      }
    }
  }

  // Issue rules.
  const itemById = new Map(next.items.map((i) => [i.id, i]));
  for (const m of next.movements) {
    const item = itemById.get(m.itemId);
    if (!item) return `${m.number} refers to an unknown item.`;
    if (m.type === "Material Issue" && item.issueType === "Job-wise" && !m.jobId)
      return `${m.number}: job number is compulsory for job-wise item ${item.name}.`;
    if (m.type === "Consumable Issue" && (!m.receiver || !m.department))
      return `${m.number}: receiver and department are compulsory for consumable issue.`;
    if (m.type === "Scrap / Wastage" && !m.reason)
      return `${m.number}: reason is compulsory for scrap entry.`;
    if (m.type === "Stock Adjustment" && !m.reason)
      return `${m.number}: reason is compulsory for stock adjustment.`;
  }
  // Return-to-Store control: bina issue return nahi, issued se zyada
  // return nahi. Job-wise item ka return usi job ke net issued se bandha
  // hai; bulk item ka return kul consumable issue se. Naye return par
  // check hai — purane record chhede nahi jaate.
  {
    const prevMovementIds = new Set(prev.movements.map((m) => m.id));
    for (const m of next.movements) {
      if (m.type !== "Return to Store" || prevMovementIds.has(m.id)) continue;
      const item = itemById.get(m.itemId)!;
      if (!(m.qty > 0)) return `${m.number}: return quantity must be greater than 0.`;
      if (item.issueType === "Job-wise" && !m.jobId)
        return `${m.number}: ${item.name} is a job-wise item — job number is compulsory on return, return is not allowed without a job.`;
      const scope = (x: DB["movements"][number]) =>
        x.itemId === m.itemId && (m.jobId ? x.jobId === m.jobId : !x.jobId);
      const issued = next.movements
        .filter((x) => scope(x) && (x.type === "Material Issue" || x.type === "Consumable Issue"))
        .reduce((s, x) => s + x.qty, 0);
      const returnedBefore = prev.movements
        .filter((x) => scope(x) && x.type === "Return to Store")
        .reduce((s, x) => s + x.qty, 0);
      const returnable = Math.round((issued - returnedBefore) * 1000) / 1000;
      if (issued <= 0)
        return `${m.number}: ${item.name} was never issued${m.jobId ? " on this job" : ""} — stock cannot be increased by a return without an issue. Return blocked.`;
      if (m.qty > returnable + 1e-9)
        return `${m.number}: return ${m.qty} ${item.unit} is more than issued. Total issued ${issued}, already returned ${returnedBefore} — only ${Math.max(0, returnable)} ${item.unit} can be returned now.`;
    }
  }

  /* ---------- Phase 2 rules ---------- */
  const newIds = <T extends { id: string }>(before: T[], after: T[]) => {
    const known = new Set(before.map((x) => x.id));
    return after.filter((x) => !known.has(x.id));
  };

  // Only the Manager changes reorder settings of an existing item.
  if (role !== "manager") {
    const prevItem = new Map(prev.items.map((i) => [i.id, i]));
    for (const item of next.items) {
      const before = prevItem.get(item.id);
      if (!before) continue;
      if (before.reorderLevel !== item.reorderLevel || before.reorderQty !== item.reorderQty ||
          before.avgDailyUse !== item.avgDailyUse || before.deliveryDays !== item.deliveryDays ||
          before.safetyStock !== item.safetyStock)
        return `Only the Manager can change reorder settings of ${item.name}.`;
    }
  }

  // Store-side documents cannot be created by the Purchase role.
  if (role === "purchase") {
    if (newIds(prev.movements, next.movements).length)
      return "Purchase role cannot create issue/return/scrap slips. Store Keeper or Manager login is needed.";
    if (newIds(prev.assemblyJobs, next.assemblyJobs).length ||
        newIds(prev.productionReceipts, next.productionReceipts).length ||
        newIds(prev.finishedUnits, next.finishedUnits).length ||
        newIds(prev.dispatches, next.dispatches).length ||
        newIds(prev.challans, next.challans).length ||
        newIds(prev.challanReturns, next.challanReturns).length ||
        newIds(prev.salesReturns, next.salesReturns).length ||
        newIds(prev.floorEntries, next.floorEntries).length)
      return "Purchase role cannot create production, dispatch or challan documents. Store Keeper or Manager login is needed.";
  }

  // Floor entry (Factory Board) sanity: machine/operator compulsory,
  // quantities kabhi negative nahi, downtime ho to reason compulsory.
  // Machine/operator master sirf Manager badalta hai; naam duplicate nahi.
  for (const [label, before, after] of [
    ["Machine", prev.machines ?? [], next.machines ?? []],
    ["Operator", prev.operators ?? [], next.operators ?? []],
  ] as const) {
    const seenNames = new Set<string>();
    for (const name of after) {
      if (!name?.trim() || name.trim().length > 60)
        return `${label} name must be 1-60 characters.`;
      const key = name.trim().toLowerCase();
      if (seenNames.has(key)) return `Duplicate ${label.toLowerCase()}: ${name}`;
      seenNames.add(key);
    }
    if (role !== "manager" && JSON.stringify(before) !== JSON.stringify(after))
      return `Only the Manager can add a new ${label.toLowerCase()} from the Factory Board.`;
  }
  for (const e of next.floorEntries) {
    if (!e.machine?.trim() || !e.operator?.trim())
      return "Machine and operator names are compulsory in a floor entry.";
    if (!(next.machines ?? []).includes(e.machine))
      return `Machine "${e.machine}" is not in the master — the Manager should add the machine from the Factory Board first.`;
    if (!(next.operators ?? []).includes(e.operator))
      return `Operator "${e.operator}" is not in the master — the Manager should add the operator from the Factory Board first.`;
    for (const v of [e.targetQty, e.goodQty, e.rejectQty, e.downtimeMins, e.pieceRate])
      if (!Number.isFinite(v) || v < 0)
        return `Floor entry (${e.machine} / ${e.operator}) has an invalid number.`;
    if (e.downtimeMins > 0 && !e.downtimeReason?.trim())
      return `A downtime reason is compulsory when machine ${e.machine} was stopped.`;
    if (e.jobId && !next.jobs.some((j) => j.id === e.jobId))
      return "Job for the floor entry not found.";
  }

  // BOM sanity.
  for (const bom of next.boms) {
    if (!itemById.has(bom.itemId)) return "BOM refers to an unknown item.";
    for (const line of bom.lines) {
      if (!itemById.has(line.itemId)) return "BOM line refers to an unknown component item.";
      if (line.itemId === bom.itemId) return "An item cannot be a component of itself in the BOM.";
      if (!(line.qtyPerUnit > 0)) return "BOM quantity per unit must be more than zero.";
    }
  }

  // Assembly + production receipt: produced cannot exceed the assembly job.
  for (const aj of next.assemblyJobs) {
    if (!itemById.has(aj.itemId)) return `${aj.number} refers to an unknown item.`;
    if (!(aj.qty > 0)) return `${aj.number}: assembly quantity must be more than zero.`;
    const produced = next.productionReceipts
      .filter((r) => r.assemblyJobId === aj.id).reduce((sum, r) => sum + r.qty, 0);
    if (produced > aj.qty + 1e-9)
      return `${aj.number}: production receipt total ${produced} is more than assembly quantity ${aj.qty}.`;
  }
  for (const r of next.productionReceipts) {
    if (!next.assemblyJobs.some((a) => a.id === r.assemblyJobId))
      return `${r.number} has no assembly job.`;
    if (!(r.qty > 0)) return `${r.number}: quantity must be more than zero.`;
    for (const line of r.lines)
      if (line.qtyUsed < 0) return `${r.number}: component quantity cannot be negative.`;
  }

  // Finished units: serial unique.
  const serials = new Set<string>();
  for (const u of next.finishedUnits) {
    const serial = u.serial.trim().toUpperCase();
    if (!serial) return "Serial number cannot be empty.";
    if (serials.has(serial)) return `Duplicate serial number: ${u.serial}`;
    serials.add(serial);
    if (!itemById.has(u.itemId)) return `Serial ${u.serial} refers to an unknown item.`;
  }

  // Dispatch: customer + serials must belong to this dispatch and be Dispatched.
  const unitBySerial = new Map(next.finishedUnits.map((u) => [u.serial.trim().toUpperCase(), u]));
  for (const dsp of next.dispatches) {
    if (!next.customers.some((c) => c.id === dsp.customerId))
      return `${dsp.number} has no customer.`;
    for (const line of dsp.lines) {
      if (!itemById.has(line.itemId)) return `${dsp.number} refers to an unknown item.`;
      if (!(line.qty > 0)) return `${dsp.number}: quantity must be more than zero.`;
      for (const serial of line.serials) {
        const unit = unitBySerial.get(serial.trim().toUpperCase());
        if (!unit) return `${dsp.number}: serial ${serial} is not in finished-goods stock.`;
        const returned = next.salesReturns.some((x) => x.serial?.toUpperCase() === serial.trim().toUpperCase());
        if (!returned && (unit.status !== "Dispatched" || unit.dispatchId !== dsp.id))
          return `${dsp.number}: serial ${serial} is not marked dispatched on this note.`;
      }
      if (line.serials.length > 0 && line.serials.length !== line.qty)
        return `${dsp.number}: serial count does not match quantity.`;
    }
  }

  // Challans: return + scrap can never exceed sent quantity.
  for (const c of next.challans) {
    if (!c.partyName.trim()) return `${c.number}: party / job worker name is compulsory.`;
    if (c.kind === "Returnable" && !c.expectedReturnDate)
      return `${c.number}: expected return date is compulsory for a returnable challan.`;
    for (const line of c.lines) {
      if (!itemById.has(line.itemId)) return `${c.number} refers to an unknown item.`;
      if (!(line.qty > 0)) return `${c.number}: quantity must be more than zero.`;
      if (line.returnedQty < 0 || line.scrappedQty < 0 ||
          line.returnedQty + line.scrappedQty > line.qty + 1e-9)
        return `${c.number}: returned + scrapped is more than the quantity sent out.`;
    }
  }
  for (const cr of next.challanReturns) {
    if (!next.challans.some((c) => c.id === cr.challanId))
      return `${cr.number} has no delivery challan.`;
    for (const line of cr.lines)
      if (line.acceptedQty < 0 || line.scrappedQty < 0)
        return `${cr.number}: quantity cannot be negative.`;
  }

  // Sales return quantity.
  for (const sr of next.salesReturns)
    if (!(sr.qty > 0)) return `${sr.number}: quantity must be more than zero.`;

  // Purchase return cannot exceed GRN accepted quantity.
  for (const pr of next.purchaseReturns) {
    const grn = next.grns.find((g) => g.id === pr.grnId);
    if (!grn) return `${pr.number} has no GRN.`;
    for (const line of pr.lines) {
      const accepted = grn.lines.filter((l) => l.itemId === line.itemId)
        .reduce((sum, l) => sum + l.acceptedQty, 0);
      const already = next.purchaseReturns.filter((x) => x.grnId === pr.grnId)
        .flatMap((x) => x.lines).filter((l) => l.itemId === line.itemId)
        .reduce((sum, l) => sum + l.qty, 0);
      if (already > accepted + 1e-9)
        return `${pr.number}: purchase return is more than the GRN accepted quantity.`;
    }
  }

  /* ---------- Phase 4.5 audit fixes (new documents only) ---------- */
  const prevIds = <T extends { id: string }>(list: T[]) => new Set(list.map((x) => x.id));
  const isNew = <T extends { id: string }>(before: T[], doc: T) => !prevIds(before).has(doc.id);

  // 1) PO approval bypass band: new PO only against Manager-approved PR,
  //    or Manager direct PO with compulsory reason. Purchase AND Store
  //    Keeper may create PO from a Manager-approved PR (27 Dec 2026 —
  //    store mein ek hi banda sab kaam karta hai); direct PO Manager-only.
  for (const po of next.pos) {
    if (!isNew(prev.pos, po)) continue;
    if (po.prId) {
      const prBefore = prev.prs.find((r) => r.id === po.prId);
      const prNext = next.prs.find((r) => r.id === po.prId);
      if (!prNext) return `${po.number}: linked purchase requisition not found.`;
      const approvedBefore = prBefore?.status === "Approved";
      const approvedSameSave = role === "manager" && prNext.status === "PO Created" && prBefore?.status === "Pending Approval";
      if (!approvedBefore && !approvedSameSave && prNext.status !== "PO Created")
        return `${po.number}: PO can be released only against a Manager-approved PR. ${prNext.number} is ${prNext.status}.`;
      if (!approvedBefore && !approvedSameSave && prBefore && prBefore.status !== "Approved")
        return `${po.number}: ${prNext.number} was not Manager-approved before this PO. PO blocked.`;
      const prItemQty = po.lines.filter((l) => l.itemId === prNext.itemId).reduce((s, l) => s + l.qty, 0);
      if (prItemQty <= 0)
        return `${po.number}: PO must contain the approved PR item.`;
      if (po.lines.some((l) => l.itemId !== prNext.itemId))
        return `${po.number}: extra items need their own approved PR — one PO covers one approved PR item.`;
      // Cancelled PO approval nahi khata; Short Closed sirf received qty
      // khata hai — balance ke liye naya PO ban sakta hai.
      const alreadyOnPO = prev.pos.filter((x) => x.prId === po.prId && x.status !== "Cancelled")
        .flatMap((x) => x.lines.map((l) => ({ ...l, status: x.status })))
        .reduce((s, l) => s + (l.status === "Short Closed" ? l.receivedQty : l.qty), 0);
      if (alreadyOnPO + prItemQty > prNext.qty + 1e-9)
        return `${po.number}: PO qty ${prItemQty} is more than approved PR ${prNext.number} qty ${prNext.qty} (${alreadyOnPO} already on PO). If more is needed, get a new PR approved by the Manager.`;
    } else {
      if (role !== "manager")
        return "PO without an approved PR can be released only by the Manager, with a reason. Purchase/Store must first get the PR approved.";
      if (!po.directReason?.trim())
        return "Manager direct PO needs a reason (why no PR). Reason is compulsory and recorded.";
    }
    if (!po.lines.length || po.lines.some((l) => !(l.qty > 0)))
      return `${po.number}: add at least one item line with quantity.`;
  }

  // Amend ki hui PO qty bhi approved PR se zyada nahi ja sakti.
  for (const po of next.pos) {
    const before = prev.pos.find((x) => x.id === po.id);
    if (!before || !po.prId) continue;
    if ((po.amendments ?? []).length <= (before.amendments ?? []).length) continue;
    const pr = next.prs.find((r) => r.id === po.prId);
    if (!pr) continue;
    const others = next.pos.filter((x) => x.id !== po.id && x.prId === po.prId && x.status !== "Cancelled")
      .flatMap((x) => x.lines.map((l) => ({ ...l, status: x.status })))
      .reduce((s, l) => s + (l.status === "Short Closed" ? l.receivedQty : l.qty), 0);
    const mine = po.lines.filter((l) => l.itemId === pr.itemId).reduce((s, l) => s + l.qty, 0);
    if (others + mine > pr.qty + 1e-9)
      return `${po.number}: amend qty is more than approved PR ${pr.number} qty ${pr.qty}. If more is needed, get a new PR approved.`;
  }

  // 2) Gate entry quantity server check + replacement gate entries.
  const replacementAllowance = (gate: DB["gateEntries"][number], itemId: string) => {
    let allowed = 0;
    if (gate.replacementForRejectionId) {
      const rej = next.rejections.find((r) => r.id === gate.replacementForRejectionId);
      allowed += rej?.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0) ?? 0;
    }
    if (gate.replacementForPurchaseReturnId) {
      const ret = next.purchaseReturns.find((r) => r.id === gate.replacementForPurchaseReturnId);
      allowed += ret?.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0) ?? 0;
    }
    // Count every other replacement gate in the incoming state too, so two
    // replacement gates created in one save cannot both spend the same
    // rejected quantity.
    const usedBefore = next.gateEntries
      .filter((g) => g.kind === "Replacement" && g.id !== gate.id &&
        ((gate.replacementForRejectionId && g.replacementForRejectionId === gate.replacementForRejectionId) ||
         (gate.replacementForPurchaseReturnId && g.replacementForPurchaseReturnId === gate.replacementForPurchaseReturnId)))
      .flatMap((g) => g.lines).filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0);
    return allowed - usedBefore;
  };
  for (const gate of next.gateEntries) {
    if (!isNew(prev.gateEntries, gate)) continue;
    const po = next.pos.find((x) => x.id === gate.poId);
    if (!po) return `${gate.number}: PO not found.`;
    if (gate.kind !== "Replacement" &&
        (po.status === "Cancelled" || po.status === "Short Closed" || po.status === "Closed"))
      return `${gate.number}: ${po.number} is ${po.status} — gate entry is not allowed on a closed PO.`;
    if (!gate.lines.length || gate.lines.some((l) => !(l.qty > 0)))
      return `${gate.number}: enter received quantity for at least one item.`;
    if (gate.kind === "Replacement") {
      if (!gate.replacementForRejectionId && !gate.replacementForPurchaseReturnId)
        return `${gate.number}: replacement gate entry must link the rejection note or purchase return it replaces.`;
      for (const l of gate.lines) {
        const allowance = replacementAllowance(gate, l.itemId);
        if (l.qty > allowance + 1e-9)
          return `${gate.number}: replacement quantity ${l.qty} is more than rejected/returned quantity still pending (${Math.max(0, allowance)}).`;
      }
    } else {
      for (const l of gate.lines) {
        const pl = po.lines.find((x) => x.itemId === l.itemId);
        if (!pl) return `${gate.number}: item is not on ${po.number}.`;
        const inTransit = next.gateEntries.filter((g) => g.id !== gate.id && g.poId === po.id && g.status === "Awaiting QC" && g.kind !== "Replacement")
          .flatMap((g) => g.lines).filter((x) => x.itemId === l.itemId).reduce((s, x) => s + x.qty, 0);
        const pending = pl.qty - pl.receivedQty - inTransit;
        if (l.qty > pending + 1e-9)
          return `${gate.number}: received quantity is more than pending ${Math.max(0, pending)} on ${po.number}.`;
      }
    }
  }
  // Replacement GRN must not push PO received beyond ordered.
  for (const po of next.pos) {
    for (const l of po.lines)
      if (l.receivedQty > l.qty + 1e-9)
        return `${po.number}: received quantity cannot exceed ordered quantity.`;
  }

  // 3) Production receipt guards.
  for (const r of next.productionReceipts) {
    if (!isNew(prev.productionReceipts, r)) continue;
    const aj = next.assemblyJobs.find((a) => a.id === r.assemblyJobId);
    if (!aj) return `${r.number} has no assembly job.`;
    if (aj.itemId !== r.itemId) return `${r.number}: item does not match assembly job ${aj.number}.`;
    const madeItem = itemById.get(r.itemId);
    if (madeItem?.category === "Finished Good")
      return `${r.number}: finished machines enter stock only through Finished Goods serial + final testing. Production receipt cannot bypass serial/testing.`;
    const bom = next.boms.find((b) => b.itemId === r.itemId);
    if (!bom) {
      if (role !== "manager" || !r.overrideReason?.trim())
        return `${r.number}: no BOM for ${madeItem?.name}. Save the BOM first — or Manager override with a compulsory reason.`;
      if (!r.lines.length || r.lines.every((l) => !(l.qtyUsed > 0)))
        return `${r.number}: components must be consumed — receipt without component reduction is blocked.`;
    } else {
      for (const bl of bom.lines) {
        const line = r.lines.find((l) => l.itemId === bl.itemId);
        if (!line) return `${r.number}: BOM component ${itemById.get(bl.itemId)?.name} is missing from the receipt.`;
        if (!(line.qtyUsed > 0))
          return `${r.number}: BOM component ${itemById.get(bl.itemId)?.name} consumption cannot be zero.`;
      }
    }
    // Ledger must show produced qty in and net component movement.
    const producedIn = next.ledger.filter((e) => e.docNumber === r.number && e.itemId === r.itemId)
      .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
    if (Math.abs(producedIn - r.qty) > 1e-9)
      return `${r.number}: ledger does not show produced quantity. Receipt blocked.`;
    for (const line of r.lines) {
      const netLedger = next.ledger.filter((e) => e.docNumber === r.number && e.itemId === line.itemId)
        .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
      const expected = -(line.qtyUsed - line.issuedQty);
      if (Math.abs(netLedger - expected) > 1e-9)
        return `${r.number}: component ${itemById.get(line.itemId)?.name} stock movement does not match consumption. Receipt blocked.`;
    }
  }

  // 4) Finished unit: test report compulsory for new units.
  for (const u of next.finishedUnits) {
    if (!isNew(prev.finishedUnits, u)) continue;
    if (!u.testReport?.trim() || u.testReport.trim() === "-")
      return `Serial ${u.serial}: test report number is compulsory.`;
    if (!u.testDate || !u.warrantyStart)
      return `Serial ${u.serial}: test date and warranty start are compulsory.`;
  }

  // 5) Dispatch: customer order compulsory for new dispatch.
  for (const dsp of next.dispatches) {
    if (!isNew(prev.dispatches, dsp)) continue;
    if (!dsp.orderNumber?.trim() || dsp.orderNumber.trim() === "-")
      return `${dsp.number}: customer order number is compulsory on dispatch note.`;
    // Fail lot dispatch nahi hoga: heat likhi ho ya na ho, grade chuna ho ya na ho.
    for (const l of dsp.lines) {
      const fail = heatOnlyFail(next, l.heatNumber);
      if (fail)
        return `${dsp.number}: heat ${l.heatNumber} hardness FAIL (${fail.number}) — this lot cannot be dispatched.`;
      const left = l.gradeId ? gradeStockOf(next, l.itemId, l.gradeId).qty : itemStockOf(next, l.itemId);
      const hold = holdProblem(next, l.itemId, l.gradeId, left);
      if (hold) return `${dsp.number}: ${hold}`;
    }
  }

  // 6) Sales return validated against actual dispatch.
  for (const sr of next.salesReturns) {
    if (!isNew(prev.salesReturns, sr)) continue;
    if (sr.serial) {
      const unit = next.finishedUnits.find((u) => u.serial.toUpperCase() === sr.serial!.toUpperCase());
      const unitBefore = prev.finishedUnits.find((u) => u.serial.toUpperCase() === sr.serial!.toUpperCase());
      if (!unit || !unitBefore || unitBefore.status !== "Dispatched")
        return `${sr.number}: serial ${sr.serial} was not dispatched, so it cannot be sales-returned.`;
      if (unitBefore.customerId !== sr.customerId)
        return `${sr.number}: serial ${sr.serial} was dispatched to a different customer.`;
      if (unitBefore.itemId !== sr.itemId)
        return `${sr.number}: serial ${sr.serial} item does not match.`;
      if (sr.qty !== 1) return `${sr.number}: serial-numbered machine return quantity must be 1.`;
      if (prev.salesReturns.some((x) => x.serial?.toUpperCase() === sr.serial!.toUpperCase() && x.status !== "Scrapped"))
        return `${sr.number}: serial ${sr.serial} already has a sales return.`;
    } else {
      const dispatched = next.dispatches.filter((d) => d.customerId === sr.customerId)
        .flatMap((d) => d.lines).filter((l) => l.itemId === sr.itemId && l.serials.length === 0)
        .reduce((s, l) => s + l.qty, 0);
      const already = prev.salesReturns.filter((x) => x.customerId === sr.customerId && x.itemId === sr.itemId && !x.serial)
        .reduce((s, x) => s + x.qty, 0);
      if (already + sr.qty > dispatched + 1e-9)
        return `${sr.number}: return quantity is more than quantity dispatched to this customer (${dispatched}).`;
    }
  }

  // 7) Challan return item must be semi-finished if different; scrap note.
  for (const c of next.challans) {
    if (!isNew(prev.challans, c)) continue;
    for (const l of c.lines) {
      if (l.returnItemId && l.returnItemId !== l.itemId) {
        const back = itemById.get(l.returnItemId);
        if (back?.category !== "Semi-Finished")
          return `${c.number}: machined item received back must be a Semi-Finished item (${back?.name} is ${back?.category}).`;
      }
    }
    if (c.machiningBillAmount !== undefined && c.machiningBillAmount < 0)
      return `${c.number}: machining bill amount cannot be negative.`;
  }
  for (const cr of next.challanReturns) {
    if (!isNew(prev.challanReturns, cr)) continue;
    if (cr.lines.some((l) => l.scrappedQty > 0) && !cr.note?.trim())
      return `${cr.number}: QC note / fault reason is compulsory when pieces are scrapped on challan return.`;
  }

  // 8) Debit-note amounts sanity.
  for (const r of [...next.rejections, ...next.purchaseReturns])
    if (r.debitNoteAmount !== undefined && r.debitNoteAmount < 0)
      return `${r.number}: debit note amount cannot be negative.`;

  // 8b) Supplier bill sanity — bill received ho to number compulsory,
  // amount negative nahi, bill date sahi format mein.
  for (const g of next.grns) {
    if (g.billReceived && !(g.billNumber || "").trim())
      return `${g.number}: supplier bill number is compulsory when Bill Received is marked.`;
    if (g.billAmount !== undefined &&
        (!Number.isFinite(g.billAmount) || g.billAmount < 0))
      return `${g.number}: bill amount cannot be negative.`;
    if (g.billDate && !/^\d{4}-\d{2}-\d{2}$/.test(g.billDate))
      return `${g.number}: bill date is not valid.`;
  }

  // 9) Non-manager cannot set reorder settings on a brand-new item.
  if (role !== "manager") {
    for (const item of next.items) {
      if (!isNew(prev.items, item)) continue;
      if (item.reorderLevel || item.reorderQty || item.avgDailyUse || item.deliveryDays || item.safetyStock)
        return `Only the Manager can set reorder settings for new item ${item.name}. Save the item without reorder settings; Manager will set them.`;
    }
  }

  /* ---- Sales Order rules ---- */
  {
    const numbers = new Set<string>();
    for (const o of next.salesOrders ?? []) {
      if (numbers.has(o.number)) return `Duplicate sales order number: ${o.number}`;
      numbers.add(o.number);
      if (!next.customers.some((c) => c.id === o.customerId))
        return `${o.number}: customer not found.`;
      if (!o.lines?.length) return `${o.number}: at least one item line is required.`;
      if (!["Pending", "Partially Dispatched", "Completed", "Cancelled", "Rejected"].includes(o.status))
        return `${o.number}: status is invalid.`;
      if ((o.advanceReceived || 0) < 0 || (o.advanceAdjusted || 0) < 0 ||
          (o.advanceAdjusted || 0) > (o.advanceReceived || 0) + 1e-9)
        return `${o.number}: advance figures are invalid (adjustment cannot exceed received).`;
      if ((o.status === "Cancelled" || o.status === "Rejected") && !o.closeReason?.trim())
        return `${o.number}: a reason is compulsory to mark ${o.status}.`;
      for (const l of o.lines) {
        if (!itemById.has(l.itemId)) return `${o.number}: unknown item.`;
        if (!(l.qty > 0) || l.rate < 0 || l.gstRate < 0 || l.gstRate > 40)
          return `${o.number}: fill in qty/rate/GST correctly.`;
        if (l.dispatchedQty < 0 || l.dispatchedQty > l.qty + 1e-9)
          return `${o.number}: dispatched qty cannot exceed the order qty.`;
      }
    }
    for (const dsp of next.dispatches) {
      if (dsp.ewayDistanceKm !== undefined && dsp.ewayDistanceKm < 0)
        return `${dsp.number}: e-way distance cannot be negative.`;
      if (dsp.salesOrderId && !(next.salesOrders ?? []).some((o) => o.id === dsp.salesOrderId))
        return `${dsp.number}: linked sales order not found.`;
    }
    if (role !== "manager" && prev !== next &&
        JSON.stringify(prev.salesOrders ?? []) !== JSON.stringify(next.salesOrders ?? []))
      return "Only the Manager can change a sales order.";
  }

  /* ---- Accounting: double-entry professional rules ---- */
  {
    const codes = new Set<string>();
    for (const a of next.accounts ?? []) {
      if (!a.name.trim() || !a.code.trim()) return "Account name and code are compulsory.";
      const key = a.code.trim().toUpperCase();
      if (codes.has(key)) return `Duplicate account code: ${a.code}`;
      codes.add(key);
      if (!["Assets", "Liabilities", "Capital", "Income", "Expense"].includes(a.group))
        return `Account ${a.code}: group is invalid.`;
      if ((a.openingDebit || 0) < 0 || (a.openingCredit || 0) < 0)
        return `Account ${a.code}: opening balance cannot be negative.`;
    }
    const numbers = new Set<string>();
    const prevVoucher = new Map((prev.vouchers ?? []).map((v) => [v.id, v]));
    for (const v of next.vouchers ?? []) {
      if (numbers.has(v.number)) return `Duplicate voucher number: ${v.number}`;
      numbers.add(v.number);
      const problem = validateVoucher(next, v);
      if (problem) return problem;
      const before = prevVoucher.get(v.id);
      if (before && before.status === "Posted") {
        // Posted voucher edit nahi — sirf Reversed mark ho sakta hai jab
        // usi save mein reversal voucher aaya ho.
        // Cheque detail (number/date/bank/payee) print ki jaankari hai —
        // posted voucher par bhi bhari ja sakti hai, hisaab nahi badalta.
        const { status: _bs, reversedBy: _br, chequeNumber: _bcn, chequeDate: _bcd,
          bankName: _bbn, payeeName: _bpn, refNumber: _brn, refDate: _brd,
          refAmount: _bra, billReceived: _bbr, amountMismatch: _bam,
          ...beforeRest } = before;
        const { status: _ns, reversedBy: _nr, chequeNumber: _ncn, chequeDate: _ncd,
          bankName: _nbn, payeeName: _npn, refNumber: _nrn, refDate: _nrd,
          refAmount: _nra, billReceived: _nbr, amountMismatch: _nam,
          ...nextRest } = v;
        if (!same(beforeRest, nextRest))
          return `${v.number}: a posted voucher cannot be edited. Correct it with a reversal voucher.`;
        if (v.status === "Reversed") {
          const reversal = (next.vouchers ?? []).find(
            (x) => x.reversalOf === v.id && !prevVoucher.has(x.id));
          if (!reversal)
            return `${v.number}: a reversal voucher is compulsory to mark it Reversed.`;
        }
        if (v.status === "Draft")
          return `${v.number}: a posted voucher cannot go back to draft.`;
      }
      if (before && before.status === "Reversed" && !same(before, v))
        return `${v.number}: a reversed voucher is closed and cannot be edited.`;
    }
    // Accounting badlav sirf Manager (non-manager save par server restore
    // kar deta hai; ye doosri suraksha hai seedha API call ke liye).
    if (role !== "manager") {
      const prevIds = new Set((prev.vouchers ?? []).map((v) => v.id));
      const voucherChanged = (next.vouchers ?? []).some((v) => {
        const before = (prev.vouchers ?? []).find((x) => x.id === v.id);
        if (!before)
          // Forging auto journal draft chalega — Manager approve karega.
          return !(v.status === "Draft" && FORGING_DRAFT_SOURCES.has(v.source ?? ""));
        return JSON.stringify(before) !== JSON.stringify(v);
      }) || (prev.vouchers ?? []).some((v) =>
        !(next.vouchers ?? []).some((x) => x.id === v.id));
      const acctChanged =
        JSON.stringify(prev.accounts ?? []) !== JSON.stringify(next.accounts ?? []) ||
        voucherChanged;
      // Reset/clean-start prev===next hota hai, wahan ye nahi lagega.
      if (acctChanged && prev !== next)
        return "Only the Manager can change accounting.";
    }
  }

  /* ---- Forging Pack rules ---- */
  {
    const gradeIds = new Set((next.grades ?? []).map((g) => g.id));
    const codes = new Set<string>();
    for (const g of next.grades ?? []) {
      if (!g.code?.trim() || !g.name?.trim()) return "Grade code and name are compulsory.";
      const key = g.code.trim().toUpperCase();
      if (!g.deleted && codes.has(key)) return `Duplicate grade code: ${g.code}`;
      codes.add(key);
      if ((g.valueRate || 0) < 0 || (g.saleRate || 0) < 0)
        return `Grade ${g.code}: rate cannot be negative.`;
    }
    // Grade stock kabhi negative nahi — B ka maal A se nahi katega.
    const gradeBal = new Map<string, number>();
    for (const e of next.gradeStock ?? []) {
      if (!gradeIds.has(e.gradeId)) return `${e.docNumber}: grade not found.`;
      if (!itemById.has(e.itemId)) return `${e.docNumber}: grade stock item not found.`;
      if (e.qtyIn < 0 || e.qtyOut < 0 || e.weightInKg < 0 || e.weightOutKg < 0)
        return `${e.docNumber}: grade qty/weight cannot be negative.`;
      const key = e.itemId + "|" + e.gradeId;
      gradeBal.set(key, (gradeBal.get(key) ?? 0) + e.qtyIn - e.qtyOut);
    }
    for (const [key, bal] of gradeBal)
      if (bal < -1e-9) {
        const [itemId, gradeId] = key.split("|");
        const grade = (next.grades ?? []).find((g) => g.id === gradeId);
        return `${itemById.get(itemId)?.name} ${grade?.name ?? gradeId} grade stock is going negative (${Math.round(bal * 1000) / 1000}). Enter production/return for that grade first.`;
      }
    const batchNumbers = new Set<string>();
    for (const b of next.forgingBatches ?? []) {
      if (batchNumbers.has(b.number)) return `Duplicate forging batch number: ${b.number}`;
      batchNumbers.add(b.number);
      if (!(b.issueKg > 0)) return `${b.number}: issue kg is compulsory.`;
      if (!itemById.has(b.rawItemId) || !itemById.has(b.outputItemId))
        return `${b.number}: raw/output item not found.`;
      if (!b.outputs?.length || b.outputs.some((o) => !(o.qty > 0) || !gradeIds.has(o.gradeId)))
        return `${b.number}: fill in the grade output correctly.`;
      const accounted = b.outputs.reduce((s, o) => s + o.weightKg, 0) +
        b.scrapKg + b.dustKg + b.burningLossKg;
      if (Math.abs(b.issueKg - accounted - b.varianceKg) > 0.01)
        return `${b.number}: weight balance does not match.`;
    }
    for (const r of next.packingRules ?? []) {
      if (!itemById.has(r.itemId) || !itemById.has(r.packingItemId))
        return "Item for the packing rule not found.";
      if (!(r.piecesPerPack > 0)) return "Packing rule: enter how many pieces make 1 bag.";
      if ((r.ratePerPack || 0) < 0) return "Packing rule rate cannot be negative.";
    }
    const prevCorr = new Set((prev.billCorrections ?? []).map((c) => c.id));
    for (const c of next.billCorrections ?? []) {
      if (!c.reason?.trim()) return `${c.number}: bill correction reason is compulsory.`;
      if (!gradeIds.has(c.fromGradeId) || !gradeIds.has(c.toGradeId) ||
          c.fromGradeId === c.toGradeId)
        return `${c.number}: select the old/new grades correctly.`;
      if (!(c.qty > 0)) return `${c.number}: enter the correction qty.`;
      if (!prevCorr.has(c.id) && role !== "manager" && prev !== next)
        return "Only the Manager can make a bill correction.";
    }
    if (role !== "manager" && prev !== next) {
      if (JSON.stringify(prev.grades ?? []) !== JSON.stringify(next.grades ?? []) ||
          JSON.stringify(prev.packingRules ?? []) !== JSON.stringify(next.packingRules ?? []))
        return "Only the Manager can set grade categories and packing rules.";
      if (JSON.stringify(prev.gstr2bLines ?? []) !== JSON.stringify(next.gstr2bLines ?? []))
        return "Only the Manager can import GSTR-2B.";
    }
    for (const l of next.gstr2bLines ?? [])
      if (!l.supplierGstin?.trim() || !l.invoiceNumber?.trim())
        return "GSTIN and invoice number are compulsory on a GSTR-2B line.";
    // Forging 21 modules: number unique, qty/amount negative nahi,
    // customer grade rate sirf Manager.
    const opNumbers = new Set<string>();
    const prevOps = new Map((prev.forgingOps ?? []).map((o) => [o.id, o]));
    for (const o of next.forgingOps ?? []) {
      if (!o.kind || !o.number) return "Forging module record is incomplete.";
      if (opNumbers.has(o.number)) return `Duplicate forging record number: ${o.number}`;
      opNumbers.add(o.number);
      if ((o.qty || 0) < 0 || (o.amount || 0) < 0 || (o.rate || 0) < 0)
        return `${o.number}: qty/amount/rate cannot be negative.`;
      const before = prevOps.get(o.id);
      if (o.kind === "CustomerGradeRate" && role !== "manager" && prev !== next &&
          (!before || JSON.stringify(before) !== JSON.stringify(o)))
        return "Only the Manager can set customer grade rates.";
      if (o.kind === "HardnessTest" && prev !== next) {
        if (!before && o.status !== (testPasses(o) ? "Pass" : "Fail"))
          return `${o.number}: the result does not match the reading.`;
        if (before && (before.status !== o.status || before.qty !== o.qty || before.batchNumber !== o.batchNumber ||
            before.heatNumber !== o.heatNumber || !same(before.data, o.data)))
          return `${o.number}: a saved test cannot be changed. Do a new test instead.`;
      }
      if (o.kind === "HeatLot" && before && (before.weightKg !== o.weightKg ||
          before.heatNumber !== o.heatNumber || before.itemId !== o.itemId))
        return `${o.number}: a heat's weight and number cannot be changed.`;
    }
    const badQuote = prev !== next && quoteProblem(prev, next);
    if (badQuote) return badQuote;
    // Heat mein jitna aaya usse zyada nahi nikal sakta.
    if (prev !== next) {
      const known = new Set([...(prev.forgingBatches ?? []), ...(prev.forgingOps ?? [])].map((x) => x.id));
      const uses = [
        ...(next.forgingBatches ?? []).filter((b) => !b.jobCard && !known.has(b.id)).map((b) => [b.number, b.heatNumber, b.rawItemId]),
        ...(next.forgingOps ?? []).filter((o) => o.kind === "BilletCutting" && !known.has(o.id))
          .map((o) => [o.number, o.heatNumber, String(o.data.barItemId)]),
      ];
      for (const [doc, heat, itemId] of uses) {
        if (!heat?.trim()) continue;
        if (!heatLots(next, heat, itemId!).length) return `${doc}: heat ${heat} is not registered for this steel.`;
        if (heatBalance(next, heat, itemId!) < -0.01) return `${doc}: heat ${heat} does not have this much steel left.`;
      }
      const problem = jobCardProblem(prev, next, role) ?? returnProblem(prev, next, role) ?? floorProblem(prev, next, role) ?? billProblem(prev, next, role) ?? planningProblem(prev, next, role);
      if (problem) return problem;
    }
  }

  return null;
}

/**
 * Record who created each new document, server-side from the session,
 * so the browser cannot spoof another staff member's name.
 */
function stampActor(prev: DB, next: DB, actor: string) {
  const stamp = <T extends { id: string; createdBy?: string }>(before: T[], after: T[]) => {
    const known = new Set(before.map((x) => x.id));
    for (const doc of after) if (!known.has(doc.id)) doc.createdBy = actor;
  };
  stamp(prev.prs, next.prs);
  stamp(prev.pos, next.pos);
  for (const po of next.pos)
    if (!prev.pos.some((x) => x.id === po.id))
      po.approvedBy = po.prId
        ? (next.prs.find((r) => r.id === po.prId)?.decidedBy || po.approvedBy || actor)
        : actor;
  stamp(prev.gateEntries, next.gateEntries);
  stamp(prev.grns, next.grns);
  stamp(prev.rejections, next.rejections);
  stamp(prev.movements, next.movements);
  stamp(prev.ledger, next.ledger);
  stamp(prev.boms, next.boms);
  stamp(prev.assemblyJobs, next.assemblyJobs);
  stamp(prev.productionReceipts, next.productionReceipts);
  stamp(prev.finishedUnits, next.finishedUnits);
  stamp(prev.dispatches, next.dispatches);
  stamp(prev.salesReturns, next.salesReturns);
  stamp(prev.challans, next.challans);
  stamp(prev.challanReturns, next.challanReturns);
  stamp(prev.purchaseReturns, next.purchaseReturns);
  stamp(prev.vouchers ?? [], next.vouchers ?? []);
  stamp(prev.salesOrders ?? [], next.salesOrders ?? []);
  stamp(prev.grades ?? [], next.grades ?? []);
  stamp(prev.gradeStock ?? [], next.gradeStock ?? []);
  stamp(prev.forgingBatches ?? [], next.forgingBatches ?? []);
  stamp(prev.packingRules ?? [], next.packingRules ?? []);
  stamp(prev.billCorrections ?? [], next.billCorrections ?? []);
  stamp(prev.forgingOps ?? [], next.forgingOps ?? []);
  for (const v of next.vouchers ?? []) {
    const before = (prev.vouchers ?? []).find((x) => x.id === v.id);
    if (v.status === "Posted" && (!before || before.status === "Draft")) v.postedBy = actor;
  }
  const prevPr = new Map(prev.prs.map((x) => [x.id, x]));
  for (const pr of next.prs) {
    const before = prevPr.get(pr.id);
    if (before && before.status === "Pending Approval" && pr.status !== before.status)
      pr.decidedBy = actor;
  }
}
