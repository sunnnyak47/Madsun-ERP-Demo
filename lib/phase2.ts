import type { DB, Item } from "./types";
import { isOpenPO, todayISO } from "./types";
import { normalizeFirms } from "./firms";
import { ensureChart } from "./accounting.ts";
import { ensureGrades } from "./forging.ts";

/**
 * Phase 2 shared logic (pure functions — used by browser UI and by the
 * server in lib/server-state.ts, so rules cannot drift apart).
 */

/** Backward-compatible state migration: old Phase 1 state gets empty
 *  Phase 2 collections and defaults. Existing data is never overwritten. */
export function normalizeDB(db: DB): DB {
  const d = db as DB & Record<string, unknown>;
  const arr = (k: string) => { if (!Array.isArray(d[k])) d[k] = []; };
  ["items", "suppliers", "customers", "jobs", "prs", "pos", "gateEntries",
   "grns", "rejections", "movements", "ledger", "boms", "assemblyJobs",
   "productionReceipts", "finishedUnits", "dispatches", "salesReturns",
   "challans", "challanReturns", "purchaseReturns", "floorEntries", "firms",
   "accounts", "vouchers", "fixedAssets", "recurringVouchers", "bankStatementLines",
   "salesOrders", "grades", "gradeStock", "forgingBatches", "packingRules",
   "billCorrections", "gstr2bLines", "forgingOps"].forEach(arr);
  if (!d.counters || typeof d.counters !== "object") d.counters = {};
  // Accounting settings: default auto-post OFF (Manager approve kare tab post).
  if (!d.accountingSettings || typeof d.accountingSettings !== "object")
    d.accountingSettings = { autoPostDrafts: false };
  else d.accountingSettings = {
    autoPostDrafts: !!(d.accountingSettings as { autoPostDrafts?: unknown }).autoPostDrafts,
  };
  // Machine/operator masters: purane data mein list nahi thi — floor
  // entries aur jobs se naam utha kar master bana do, taaki dropdown
  // khaali na rahe. Naya naam Manager Factory Board se add karega.
  const masterList = (key: "machines" | "operators", pick: (x: { machine?: string; operator?: string }) => string | undefined) => {
    const names = new Set<string>();
    if (Array.isArray(d[key])) {
      // Master maujood hai — wahi sach hai. Floor entry ka naam chup-chaap
      // master mein nahi ghusega, warna Manager-control bekaar ho jayega.
      for (const v of d[key] as unknown[]) if (typeof v === "string" && v.trim()) names.add(v.trim());
    } else {
      // Purana data jismein master tha hi nahi — ek baar floor/job se banao.
      for (const e of db.floorEntries ?? []) { const v = pick(e); if (v?.trim()) names.add(v.trim()); }
      for (const j of db.jobs ?? []) { const v = pick(j); if (v?.trim()) names.add(v.trim()); }
    }
    d[key] = [...names].sort((a, b) => a.localeCompare(b));
  };
  masterList("machines", (x) => x.machine);
  masterList("operators", (x) => x.operator);
  for (const item of db.items) {
    if (typeof item.avgDailyUse !== "number") item.avgDailyUse = 0;
    if (typeof item.deliveryDays !== "number") item.deliveryDays = 0;
    if (typeof item.safetyStock !== "number") item.safetyStock = 0;
    item.storeNumber = typeof item.storeNumber === "string" ? item.storeNumber.trim() : "";
  }
  for (const grn of db.grns) if (grn.billReceived === undefined) grn.billReceived = false;
  for (const pr of db.prs) pr.auto = !!pr.auto;
  normalizeFirms(db);
  // Accounting chart: purane data mein accounts nahi the — default chart +
  // party accounts bana do (voucher khaali rahenge, hisaab Manager shuru karega).
  ensureChart(db);
  // Forging grades: purane data mein A/B/C default bana do.
  ensureGrades(db);
  return db;
}

export const stockOfDb = (db: DB, itemId: string) =>
  db.ledger.filter((e) => e.itemId === itemId).reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);

/** Average daily use from actual issues in the last 90 days. */
export function usageAvgDaily(db: DB, itemId: string, today = todayISO()): number {
  const from = new Date(today + "T00:00:00"); from.setDate(from.getDate() - 90);
  const fromISO = from.toISOString().slice(0, 10);
  const issued = db.ledger
    .filter((e) => e.itemId === itemId && e.date >= fromISO && e.date <= today &&
      /issue|production|dispatch|challan/i.test(e.type))
    .reduce((s, e) => s + e.qtyOut, 0);
  return Math.round((issued / 90) * 1000) / 1000;
}

/** Suggested reorder level = avg daily use × delivery days + safety stock.
 *  Uses the higher of the manager-entered avg daily use and actual usage. */
export function suggestedReorder(db: DB, item: Item, today = todayISO()) {
  const fromUsage = usageAvgDaily(db, item.id, today);
  const avg = Math.max(item.avgDailyUse || 0, fromUsage);
  const level = Math.ceil(avg * (item.deliveryDays || 0) + (item.safetyStock || 0));
  return { avgDailyUse: avg, usageAvgDaily: fromUsage, level };
}

const nextNum = (db: DB, prefix: string) => {
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`;
};
const uid = () => Math.random().toString(36).slice(2, 10);

/**
 * Auto-PR engine (idempotent). For every item at/below reorder level,
 * create a purchase requisition for the reorder quantity — unless an
 * open PO or an already-open PR covers the shortage, or the Manager
 * rejected an auto-PR for this item in the last 7 days.
 * Returns numbers of PRs created.
 */
export function runAutoPR(db: DB, today = todayISO()): string[] {
  normalizeDB(db);
  const created: string[] = [];
  const weekAgo = new Date(today + "T00:00:00"); weekAgo.setDate(weekAgo.getDate() - 7);
  const weekAgoISO = weekAgo.toISOString().slice(0, 10);
  for (const item of db.items) {
    if (item.category === "Finished Good" || item.reorderLevel <= 0) continue;
    const stock = stockOfDb(db, item.id);
    if (stock > item.reorderLevel) continue;
    const suggestedQty = Math.max(item.reorderQty || 0, item.moq || 0, 1);
    const poCover = db.pos.filter((p) => isOpenPO(p))
      .flatMap((p) => p.lines).filter((l) => l.itemId === item.id)
      .reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);
    const prCover = db.prs
      .filter((r) => r.itemId === item.id && (r.status === "Pending Approval" || r.status === "Approved"))
      .reduce((s, r) => s + r.qty, 0);
    if (poCover + prCover >= suggestedQty) continue;
    const recentlyRejected = db.prs.some((r) =>
      r.itemId === item.id && r.auto && r.status === "Rejected" && r.date >= weekAgoISO);
    if (recentlyRejected) continue;
    const s = suggestedReorder(db, item, today);
    const number = nextNum(db, "PR");
    db.prs.unshift({
      id: uid(), number, date: today, itemId: item.id, qty: suggestedQty,
      requestedBy: "System (Auto reorder)", auto: true, status: "Pending Approval",
      reason: `Auto-PR: stock ${Math.round(stock * 1000) / 1000} ${item.unit} at/below reorder level ${item.reorderLevel}. ` +
        `Avg daily use ${s.avgDailyUse} × delivery ${item.deliveryDays} days + safety ${item.safetyStock} = suggested reorder ${s.level}.`,
    });
    created.push(number);
  }
  return created;
}

/** Qty of an item currently lying with job workers / outside on returnable challans. */
export function withPartyQty(db: DB, itemId: string): number {
  return db.challans.filter((c) => c.kind === "Returnable" && c.status !== "Closed")
    .flatMap((c) => c.lines).filter((l) => l.itemId === itemId)
    .reduce((s, l) => s + Math.max(0, l.qty - l.returnedQty - l.scrappedQty), 0);
}

export function challanPending(c: DB["challans"][number]): number {
  return c.lines.reduce((s, l) => s + Math.max(0, l.qty - l.returnedQty - l.scrappedQty), 0);
}

/** Component qty already issued to an assembly job (material issue slips). */
export function issuedToAssembly(db: DB, assemblyJobId: string, itemId: string): number {
  return db.movements
    .filter((m) => m.jobId === assemblyJobId && m.itemId === itemId && m.type === "Material Issue")
    .reduce((s, m) => s + m.qty, 0);
}

/** Return-to-Store cap: kitna maal wapas aa sakta hai.
 *  Job-wise item usi job ke net issued se bandha hai; bulk item kul
 *  consumable issue se. Server bhi yahi hisaab dobara check karta hai. */
export function returnableQty(db: DB, itemId: string, jobId?: string) {
  const scope = (m: DB["movements"][number]) =>
    m.itemId === itemId && (jobId ? m.jobId === jobId : !m.jobId);
  const issued = db.movements
    .filter((m) => scope(m) && (m.type === "Material Issue" || m.type === "Consumable Issue"))
    .reduce((s, m) => s + m.qty, 0);
  const returned = db.movements
    .filter((m) => scope(m) && m.type === "Return to Store")
    .reduce((s, m) => s + m.qty, 0);
  return { issued, returned, returnable: Math.max(0, Math.round((issued - returned) * 1000) / 1000) };
}

/** Khaali factory: naya grahak, aur server ka data aane tak ki screen. */
export function emptyDB(): DB {
  return normalizeDB({
    items: [], suppliers: [], customers: [], jobs: [], prs: [], pos: [],
    gateEntries: [], grns: [], rejections: [], movements: [], ledger: [],
    boms: [], assemblyJobs: [], productionReceipts: [], finishedUnits: [],
    dispatches: [], salesReturns: [], salesOrders: [], challans: [], challanReturns: [],
    purchaseReturns: [], floorEntries: [], machines: [], operators: [], firms: [], counters: {},
    accounts: [], vouchers: [], fixedAssets: [], recurringVouchers: [], bankStatementLines: [],
    grades: [], gradeStock: [], forgingBatches: [], packingRules: [],
    billCorrections: [], gstr2bLines: [], forgingOps: [],
  } as DB);
}
