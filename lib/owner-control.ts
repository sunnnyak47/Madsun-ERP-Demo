import { openFails } from "./lot-hold.ts";
import { dieState, stopHours } from "./shop-floor.ts";
import type { DB, Item } from "./types.ts";
import { fmtDate, inr, isOpenPO, todayISO } from "./types.ts";
import { draftSummary, paymentDue } from "./accounting.ts";
import { dispatchValue, ewayAlerts, orderBook, orderOverdueDays, orderPendingTaxable } from "./sales.ts";
import {
  burningLossReport, dieSummary, maintenanceAlerts, opsOf,
} from "./forging-modules.ts";

/**
 * Owner Control — "factory jeb mein" wale hisaab, ek jagah.
 * Research (28 Dec 2026) ke top 7 feature yahin se bante hain:
 *  1. "Aaj Kya Atka Hai" control tower + Daily Owner Summary (wa.me)
 *  2. "Bahar Kitna Paisa Phansa" — job-worker ageing + variance + reminder
 *  3. Yield / Leakage Variance Board — expected vs actual, ₹ loss
 *  4. "Rate Badha!" — supplier rate hike alert + saal ka asar
 *  5. Factory Board — job kahan atka, machine target vs actual,
 *     operator output, downtime, piece-rate sirf QC-pass par
 *  6. "Soya Hua Paisa" — dead stock 30/60/90+ din, ₹ value
 *  7. Stockout Shield — days-cover, auto PR, duplicate check, wa.me PO
 * Pure functions hain — UI, seed-check aur server teeno use kar sakte hain.
 * ₹ values yahan hamesha bante hain; Store Keeper ko dikhana ya nahi,
 * ye UI + server masking (maskRates) ka faisla hai.
 */

export const daysBetween = (fromISO: string, toISO: string) =>
  Math.round((Date.parse(toISO + "T00:00:00") - Date.parse(fromISO + "T00:00:00")) / 86400000);
export const daysAgo = (iso: string, today = todayISO()) => daysBetween(iso, today);

export function stockMap(db: DB): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of db.ledger) m.set(e.itemId, (m.get(e.itemId) ?? 0) + e.qtyIn - e.qtyOut);
  return m;
}
export const itemOf = (db: DB, id: string) => db.items.find((i) => i.id === id);
const rateOf = (db: DB, id: string) => itemOf(db, id)?.rate ?? 0;

/** WhatsApp-ready link — paid API nahi, ek tap par message ready khulta hai. */
export function waLink(phone: string | undefined, text: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  const num = digits.length === 10 ? "91" + digits : digits;
  return num
    ? `https://wa.me/${num}?text=${encodeURIComponent(text)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/* ------------------------------------------------------------------ */
/* 2. Bahar Kitna Paisa Phansa — job-worker ageing                     */
/* ------------------------------------------------------------------ */
export interface JobWorkerRow {
  challanId: string; number: string; party: string; partyPhone?: string;
  date: string; expectedReturnDate: string; daysOut: number; daysOverdue: number;
  lines: {
    itemId: string; itemName: string; unit: string; sentQty: number;
    returnedQty: number; scrappedQty: number; pendingQty: number;
    allowedLossPct: number; allowedLossQty: number; expectedBackQty: number;
    varianceFlag: boolean; value: number;
  }[];
  pendingQty: number; value: number; varianceFlag: boolean;
  reminderText: string; reminderLink: string;
}
export function jobWorkerAgeing(db: DB, today = todayISO()): {
  rows: JobWorkerRow[]; totalValue: number; overdueValue: number; overdueCount: number;
} {
  const rows: JobWorkerRow[] = db.challans
    .filter((c) => c.kind === "Returnable" && c.status !== "Closed")
    .map((c) => {
      const lines = c.lines.map((l) => {
        const it = itemOf(db, l.itemId);
        const pendingQty = Math.max(0, l.qty - l.returnedQty - l.scrappedQty);
        const allowedLossPct = l.allowedLossPct ?? 0;
        const allowedLossQty = Math.round(l.qty * allowedLossPct) / 100;
        return {
          itemId: l.itemId, itemName: it?.name ?? l.itemId, unit: it?.unit ?? "",
          sentQty: l.qty, returnedQty: l.returnedQty, scrappedQty: l.scrappedQty,
          pendingQty, allowedLossPct, allowedLossQty,
          expectedBackQty: Math.max(0, Math.round((l.qty - allowedLossQty - l.returnedQty) * 100) / 100),
          varianceFlag: l.scrappedQty > allowedLossQty + 1e-9,
          value: pendingQty * (it?.rate ?? 0),
        };
      }).filter((l) => l.pendingQty > 0 || l.varianceFlag);
      const value = lines.reduce((s, l) => s + l.value, 0);
      const pendingQty = lines.reduce((s, l) => s + l.pendingQty, 0);
      const daysOut = daysAgo(c.date, today);
      const daysOverdue = c.expectedReturnDate ? Math.max(0, daysAgo(c.expectedReturnDate, today)) : 0;
      const reminderText =
        `Hello, this is ${db.firms[0]?.name ?? "Factory"}. Challan ${c.number} (${fmtDate(c.date)}) for ` +
        lines.map((l) => `${l.itemName} ${l.pendingQty} ${l.unit}`).join(", ") +
        ` is still pending — ${daysOut} days have passed${daysOverdue > 0 ? `, ${daysOverdue} days past the expected date` : ""}. ` +
        `Please let us know when it will be returned. Thank you.`;
      return {
        challanId: c.id, number: c.number, party: c.partyName, partyPhone: c.partyPhone,
        date: c.date, expectedReturnDate: c.expectedReturnDate, daysOut, daysOverdue,
        lines, pendingQty, value, varianceFlag: lines.some((l) => l.varianceFlag),
        reminderText, reminderLink: waLink(c.partyPhone, reminderText),
      };
    })
    .filter((r) => r.pendingQty > 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.value - a.value);
  return {
    rows,
    totalValue: rows.reduce((s, r) => s + r.value, 0),
    overdueValue: rows.filter((r) => r.daysOverdue > 0).reduce((s, r) => s + r.value, 0),
    overdueCount: rows.filter((r) => r.daysOverdue > 0).length,
  };
}

/* ------------------------------------------------------------------ */
/* 4. Rate Badha! — supplier rate hike                                 */
/* ------------------------------------------------------------------ */
export interface RateHike {
  itemId: string; itemName: string; unit: string;
  supplierName: string; prevRate: number; prevDate: string;
  newRate: number; newDate: string; hikePct: number;
  /** Saal ka asar: rate farak × roz ka use × 300 working din (estimate). */
  annualImpact: number;
}
export function lastPoRate(db: DB, itemId: string, supplierId?: string) {
  const lines = db.pos
    .filter((p) => !supplierId || p.supplierId === supplierId)
    .flatMap((p) => p.lines.filter((l) => l.itemId === itemId)
      .map((l) => ({ rate: l.rate, date: p.date, supplierId: p.supplierId, poNumber: p.number })))
    .sort((a, b) => b.date.localeCompare(a.date));
  return lines[0] ?? null;
}
export function rateHikes(db: DB, today = todayISO()): RateHike[] {
  const out: RateHike[] = [];
  for (const item of db.items) {
    if (item.deleted) continue;
    const lines = db.pos
      .flatMap((p) => p.lines.filter((l) => l.itemId === item.id)
        .map((l) => ({ rate: l.rate, date: p.date, supplierId: p.supplierId })))
      .sort((a, b) => b.date.localeCompare(a.date));
    if (lines.length < 2) continue;
    const [latest, prev] = lines;
    if (latest.rate <= prev.rate || prev.rate <= 0) continue;
    if (daysAgo(latest.date, today) > 60) continue;
    const hikePct = ((latest.rate - prev.rate) / prev.rate) * 100;
    if (hikePct < 2) continue;
    out.push({
      itemId: item.id, itemName: item.name, unit: item.unit,
      supplierName: db.suppliers.find((s) => s.id === latest.supplierId)?.name ?? "-",
      prevRate: prev.rate, prevDate: prev.date, newRate: latest.rate, newDate: latest.date,
      hikePct: Math.round(hikePct * 10) / 10,
      annualImpact: Math.round((latest.rate - prev.rate) * (item.avgDailyUse || 0) * 300),
    });
  }
  return out.sort((a, b) => b.annualImpact - a.annualImpact);
}

/* ------------------------------------------------------------------ */
/* 6. Soya Hua Paisa — dead stock ageing                               */
/* ------------------------------------------------------------------ */
export interface DeadStockRow {
  item: Item; stock: number; value: number; lastMovement: string; idleDays: number;
  bucket: "30-60" | "60-90" | "90+";
}
export function deadStock(db: DB, today = todayISO()): {
  rows: DeadStockRow[];
  buckets: { label: string; count: number; value: number }[];
  totalValue: number; value90: number;
} {
  const stock = stockMap(db);
  const lastMove = new Map<string, string>();
  for (const e of db.ledger) {
    const cur = lastMove.get(e.itemId);
    if (!cur || e.date > cur) lastMove.set(e.itemId, e.date);
  }
  const rows: DeadStockRow[] = [];
  for (const item of db.items) {
    if (item.deleted) continue;
    const s = stock.get(item.id) ?? 0;
    if (s <= 0) continue;
    const last = lastMove.get(item.id);
    if (!last) continue;
    const idleDays = daysAgo(last, today);
    if (idleDays < 30) continue;
    rows.push({
      item, stock: s, value: s * item.rate, lastMovement: last, idleDays,
      bucket: idleDays >= 90 ? "90+" : idleDays >= 60 ? "60-90" : "30-60",
    });
  }
  rows.sort((a, b) => b.value - a.value);
  const buckets = (["30-60", "60-90", "90+"] as const).map((label) => ({
    label: label === "90+" ? "90+ days" : `${label} days`,
    count: rows.filter((r) => r.bucket === label).length,
    value: rows.filter((r) => r.bucket === label).reduce((s, r) => s + r.value, 0),
  }));
  return {
    rows, buckets,
    totalValue: rows.reduce((s, r) => s + r.value, 0),
    value90: rows.filter((r) => r.bucket === "90+").reduce((s, r) => s + r.value, 0),
  };
}
/** PR banate time warning ke liye: ye item pehle se soya pada hai kya? */
export function deadStockOf(db: DB, itemId: string, today = todayISO()): DeadStockRow | null {
  return deadStock(db, today).rows.find((r) => r.item.id === itemId) ?? null;
}

/* ------------------------------------------------------------------ */
/* 7. Stockout Shield — days-cover + duplicate check                   */
/* ------------------------------------------------------------------ */
export interface StockoutRow {
  item: Item; stock: number; daysCover: number | null;
  openPoQty: number; openPoNumbers: string[]; pendingPrQty: number;
  supplierName: string; supplierPhone?: string;
  poMessage: string; poLink: string;
}
export function openPoCover(db: DB, itemId: string) {
  const pos = db.pos.filter((p) => isOpenPO(p) &&
    p.lines.some((l) => l.itemId === itemId && l.qty > l.receivedQty));
  return {
    qty: pos.flatMap((p) => p.lines).filter((l) => l.itemId === itemId)
      .reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0),
    numbers: pos.map((p) => p.number),
  };
}
export function stockoutShield(db: DB): StockoutRow[] {
  const stock = stockMap(db);
  const rows: StockoutRow[] = [];
  for (const item of db.items) {
    if (item.deleted || item.category === "Finished Good" || item.reorderLevel <= 0) continue;
    const s = stock.get(item.id) ?? 0;
    const daysCover = item.avgDailyUse > 0 ? Math.round((s / item.avgDailyUse) * 10) / 10 : null;
    if (!(s <= item.reorderLevel || (daysCover !== null && daysCover <= 7))) continue;
    const cover = openPoCover(db, item.id);
    const pendingPrQty = db.prs
      .filter((r) => r.itemId === item.id && (r.status === "Pending Approval" || r.status === "Approved"))
      .reduce((sum, r) => sum + r.qty, 0);
    const lastSupplierId = lastPoRate(db, item.id)?.supplierId;
    const supplier = db.suppliers.find((x) => x.id === lastSupplierId) ?? db.suppliers[0];
    const poMessage =
      `Hello, purchase order request from ${db.firms[0]?.name ?? "Factory"}:\n` +
      `Item: ${item.name} (${item.code})\nQty: ${item.reorderQty} ${item.unit}\n` +
      `Please confirm the rate and delivery date. Thank you.`;
    rows.push({
      item, stock: s, daysCover,
      openPoQty: cover.qty, openPoNumbers: cover.numbers, pendingPrQty,
      supplierName: supplier?.name ?? "-", supplierPhone: supplier?.whatsapp || supplier?.phone,
      poMessage, poLink: waLink(supplier?.whatsapp || supplier?.phone, poMessage),
    });
  }
  return rows.sort((a, b) => (a.daysCover ?? 999) - (b.daysCover ?? 999));
}

/* ------------------------------------------------------------------ */
/* 3. Yield / Leakage Variance Board                                   */
/* ------------------------------------------------------------------ */
export interface YieldRow {
  receiptNumber: string; date: string; assemblyNumber: string; madeItem: string;
  machine: string; operator: string; producedQty: number;
  lines: {
    itemName: string; unit: string; expectedQty: number; actualQty: number;
    extraQty: number; extraPct: number; extraValue: number;
  }[];
  extraValue: number; scrapPct: number; redFlag: boolean;
}
export function yieldBoard(db: DB, today = todayISO()): {
  rows: YieldRow[]; monthExtraValue: number;
  byMachine: { machine: string; extraValue: number; receipts: number; redFlag: boolean }[];
} {
  const rows: YieldRow[] = db.productionReceipts.map((r) => {
    const lines = r.lines.map((l) => {
      const it = itemOf(db, l.itemId);
      const extraQty = Math.round((l.qtyUsed - l.bomQty) * 100) / 100;
      return {
        itemName: it?.name ?? l.itemId, unit: it?.unit ?? "",
        expectedQty: l.bomQty, actualQty: l.qtyUsed, extraQty,
        extraPct: l.bomQty > 0 ? Math.round((extraQty / l.bomQty) * 1000) / 10 : 0,
        extraValue: Math.round(extraQty * (it?.rate ?? 0)),
      };
    });
    const expectedValue = r.lines.reduce((s, l) => s + l.bomQty * rateOf(db, l.itemId), 0);
    const extraValue = lines.reduce((s, l) => s + l.extraValue, 0);
    const scrapPct = expectedValue > 0 ? Math.round((extraValue / expectedValue) * 1000) / 10 : 0;
    return {
      receiptNumber: r.number, date: r.date,
      assemblyNumber: db.assemblyJobs.find((a) => a.id === r.assemblyJobId)?.number ?? "-",
      madeItem: itemOf(db, r.itemId)?.name ?? r.itemId,
      machine: r.machine ?? "—", operator: r.operator ?? "—",
      producedQty: r.qty, lines, extraValue, scrapPct, redFlag: scrapPct > 3,
    };
  }).sort((a, b) => b.extraValue - a.extraValue);
  const monthExtraValue = rows
    .filter((r) => daysAgo(r.date, today) <= 30)
    .reduce((s, r) => s + r.extraValue, 0);
  const machineMap = new Map<string, { machine: string; extraValue: number; receipts: number; redFlag: boolean }>();
  for (const r of rows) {
    const cur = machineMap.get(r.machine) ?? { machine: r.machine, extraValue: 0, receipts: 0, redFlag: false };
    cur.extraValue += r.extraValue; cur.receipts++; cur.redFlag = cur.redFlag || r.redFlag;
    machineMap.set(r.machine, cur);
  }
  return {
    rows, monthExtraValue,
    byMachine: [...machineMap.values()].sort((a, b) => b.extraValue - a.extraValue),
  };
}

/* ------------------------------------------------------------------ */
/* 5. Factory Board — production surveillance                          */
/* ------------------------------------------------------------------ */
export function factoryBoard(db: DB, today = todayISO()) {
  const entries = db.floorEntries ?? [];
  const todayEntries = entries.filter((e) => e.date === today);
  const stuckJobs = db.jobs
    .filter((j) => !j.deleted && j.status !== "Completed" && j.stage)
    .map((j) => ({ job: j, stuckDays: j.stageSince ? daysAgo(j.stageSince, today) : 0 }))
    .sort((a, b) => b.stuckDays - a.stuckDays);
  const machineMap = new Map<string, {
    machine: string; target: number; good: number; reject: number;
    downtimeMins: number; reasons: string[]; operators: string[];
  }>();
  for (const e of todayEntries) {
    const cur = machineMap.get(e.machine) ?? {
      machine: e.machine, target: 0, good: 0, reject: 0, downtimeMins: 0, reasons: [], operators: [],
    };
    cur.target += e.targetQty; cur.good += e.goodQty; cur.reject += e.rejectQty;
    cur.downtimeMins += e.downtimeMins;
    if (e.downtimeMins > 0 && e.downtimeReason) cur.reasons.push(`${e.downtimeReason} (${e.downtimeMins} min)`);
    if (!cur.operators.includes(e.operator)) cur.operators.push(e.operator);
    machineMap.set(e.machine, cur);
  }
  // Piece-rate hisaab: pichle 7 din, sirf QC-pass piece ke paise.
  const week = entries.filter((e) => daysAgo(e.date, today) < 7 && daysAgo(e.date, today) >= 0);
  const opMap = new Map<string, {
    operator: string; good: number; reject: number; earned: number; advance: number; net: number;
  }>();
  for (const e of week) {
    const cur = opMap.get(e.operator) ?? { operator: e.operator, good: 0, reject: 0, earned: 0, advance: 0, net: 0 };
    cur.good += e.goodQty; cur.reject += e.rejectQty;
    cur.earned += e.goodQty * e.pieceRate; cur.advance += e.advance ?? 0;
    cur.net = cur.earned - cur.advance;
    opMap.set(e.operator, cur);
  }
  const todayTarget = todayEntries.reduce((s, e) => s + e.targetQty, 0);
  const todayGood = todayEntries.reduce((s, e) => s + e.goodQty, 0);
  return {
    todayEntries, stuckJobs,
    machines: [...machineMap.values()].sort((a, b) => a.machine.localeCompare(b.machine)),
    operators: [...opMap.values()].sort((a, b) => b.good - a.good),
    todayTarget, todayGood,
    todayPct: todayTarget > 0 ? Math.round((todayGood / todayTarget) * 100) : 0,
    downtimeToday: todayEntries.reduce((s, e) => s + e.downtimeMins, 0),
  };
}

/* ------------------------------------------------------------------ */
/* 1. "Aaj Kya Atka Hai" — control tower                               */
/* ------------------------------------------------------------------ */
export interface TowerRow {
  key: string; title: string; detail: string;
  value: number | null; days: number; href: string; action: string;
  tone: "red" | "amber" | "green";
}
export function controlTower(db: DB, today = todayISO()): TowerRow[] {
  const rows: TowerRow[] = [];
  const valueOf = (lines: { itemId: string; qty: number }[]) =>
    lines.reduce((s, l) => s + l.qty * rateOf(db, l.itemId), 0);

  const pendingPR = db.prs.filter((p) => p.status === "Pending Approval");
  if (pendingPR.length) rows.push({
    key: "approval", title: `Approval pending — ${pendingPR.length} PR`,
    detail: pendingPR.map((p) => `${p.number} ${itemOf(db, p.itemId)?.name ?? ""}`).join(" · "),
    value: pendingPR.reduce((s, p) => s + p.qty * rateOf(db, p.itemId), 0),
    days: Math.max(...pendingPR.map((p) => daysAgo(p.date, today))),
    href: "/purchase?filter=pending-pr", action: "Approve", tone: "amber",
  });

  const qc = db.gateEntries.filter((g) => g.status === "Awaiting QC");
  if (qc.length) rows.push({
    key: "qc", title: `QC pending — ${qc.length} gate entry`,
    detail: qc.map((g) => `${g.number} (${g.lines.map((l) => itemOf(db, l.itemId)?.name ?? "").join(", ")})`).join(" · "),
    value: qc.reduce((s, g) => s + valueOf(g.lines), 0),
    days: Math.max(...qc.map((g) => daysAgo(g.date, today))),
    href: "/purchase?filter=qc-pending", action: "Do QC", tone: "amber",
  });

  const bahar = jobWorkerAgeing(db, today);
  if (bahar.overdueCount) rows.push({
    key: "jobworker", title: `Job-worker overdue — ${bahar.overdueCount} challan`,
    detail: bahar.rows.filter((r) => r.daysOverdue > 0)
      .map((r) => `${r.number} ${r.party} (${r.daysOverdue} days overdue)`).join(" · "),
    value: bahar.overdueValue,
    days: Math.max(...bahar.rows.map((r) => r.daysOverdue)),
    href: "/control#bahar", action: "Send reminder", tone: "red",
  });

  const unbilled = db.dispatches.filter((d) => !d.invoiced);
  if (unbilled.length) rows.push({
    key: "unbilled", title: `Dispatched, not billed — ${unbilled.length}`,
    detail: unbilled.map((d) => `${d.number} (${d.lines.map((l) => itemOf(db, l.itemId)?.name ?? "").join(", ")})`).join(" · "),
    value: unbilled.reduce((s, d) => s + valueOf(d.lines), 0),
    days: Math.max(...unbilled.map((d) => daysAgo(d.date, today))),
    href: "/dispatch?filter=not-invoiced", action: "Create bill", tone: "red",
  });

  const shield = stockoutShield(db).filter((r) => r.daysCover !== null && r.daysCover <= 3);
  if (shield.length) rows.push({
    key: "stockout", title: `Stock running out — ${shield.length} items`,
    detail: shield.map((r) => `${r.item.name}: only ${r.daysCover} days of stock`).join(" · "),
    value: shield.reduce((s, r) => s + r.item.reorderQty * r.item.rate, 0),
    days: 0, href: "/control#stockout", action: "Create PR", tone: "red",
  });

  const hikes = rateHikes(db, today);
  if (hikes.length) rows.push({
    key: "rate", title: `Rate increase — ${hikes.length} items`,
    detail: hikes.map((h) => `${h.itemName} +${h.hikePct}% (${inr(h.prevRate)} → ${inr(h.newRate)})`).join(" · "),
    value: hikes.reduce((s, h) => s + h.annualImpact, 0),
    days: Math.min(...hikes.map((h) => daysAgo(h.newDate, today))),
    href: "/control#rate", action: "View rates", tone: "amber",
  });

  const overduePO = db.pos.filter((p) => isOpenPO(p) && p.expectedDate < today &&
    p.lines.some((l) => l.qty > l.receivedQty));
  if (overduePO.length) rows.push({
    key: "po", title: `Supplier delivery overdue — ${overduePO.length} PO`,
    detail: overduePO.map((p) => `${p.number} ${db.suppliers.find((s) => s.id === p.supplierId)?.name ?? ""}`).join(" · "),
    value: overduePO.reduce((s, p) => s + p.lines.reduce(
      (a, l) => a + Math.max(0, l.qty - l.receivedQty) * l.rate, 0), 0),
    days: Math.max(...overduePO.map((p) => daysAgo(p.expectedDate, today))),
    href: "/purchase?filter=open-pos", action: "View POs", tone: "amber",
  });

  const dead = deadStock(db, today);
  if (dead.value90 > 0) rows.push({
    key: "dead", title: `Idle money — stock lying idle for over 90 days`,
    detail: dead.rows.filter((r) => r.bucket === "90+")
      .map((r) => `${r.item.name} (${r.idleDays} days)`).join(" · "),
    value: dead.value90,
    days: Math.max(...dead.rows.filter((r) => r.bucket === "90+").map((r) => r.idleDays)),
    href: "/control#dead", action: "View dead stock", tone: "amber",
  });

  const board = factoryBoard(db, today);
  const atke = board.stuckJobs.filter((x) => x.stuckDays >= 2);
  if (atke.length) rows.push({
    key: "job", title: `Jobs stuck — ${atke.length} jobs at one stage for 2+ days`,
    detail: atke.map((x) => `${x.job.code} ${x.job.stage} (${x.stuckDays} days)`).join(" · "),
    value: null,
    days: Math.max(...atke.map((x) => x.stuckDays)),
    href: "/control#factory", action: "Factory Board", tone: "red",
  });

  const drafts = draftSummary(db);
  if (drafts.count > 0) rows.push({
    key: "draft-vouchers",
    title: `Draft vouchers awaiting approval — ${drafts.count}`,
    detail: "Accounts will update only after approval — ledger, payable and P&L do not include drafts yet",
    value: drafts.total,
    days: drafts.oldestDate ? Math.max(0, daysAgo(drafts.oldestDate, today)) : 0,
    href: "/accounts", action: "Approve drafts", tone: "amber",
  });

  const payDue = paymentDue(db, today);
  if (payDue.overdue > 0 || payDue.dueSoon > 0) rows.push({
    key: "paydue",
    title: `Supplier payment due — ${payDue.overdueCount} overdue`,
    detail: payDue.rows.filter((r) => r.overdue > 0 || r.dueSoon > 0)
      .map((r) => `${r.account.name}: ${inr(r.overdue || r.dueSoon)}${r.overdue ? " overdue" : " due in 7 days"}`)
      .join(" · "),
    value: payDue.overdue || payDue.dueSoon,
    days: Math.max(0, ...payDue.rows.map((r) => r.oldestDays)),
    href: "/accounts", action: "View payments",
    tone: payDue.overdue > 0 ? "red" : "amber",
  });

  const eway = ewayAlerts(db, today);
  if (eway.missing.length) rows.push({
    key: "eway-missing",
    title: `E-way bill required — ${eway.missing.length} dispatches above 50,000, no bill number`,
    detail: eway.missing.map((d) => `${d.number} (${inr(Math.round(dispatchValue(db, d)))})`).join(" · "),
    value: eway.missing.reduce((s, d) => s + dispatchValue(db, d), 0),
    days: Math.max(...eway.missing.map((d) => daysAgo(d.date, today))),
    href: "/dispatch", action: "Export e-way data", tone: "red",
  });
  if (eway.expiring.length) rows.push({
    key: "eway-expiry",
    title: `E-way bill validity expiring — ${eway.expiring.length}`,
    detail: eway.expiring.map((d) =>
      `${d.number} bill ${d.ewayBillNumber} valid till ${d.ewayValidTill}`).join(" · "),
    value: eway.expiring.reduce((s, d) => s + dispatchValue(db, d), 0),
    days: 0, href: "/dispatch", action: "Check validity", tone: "red",
  });

  const book = orderBook(db, today);
  if (book.overdue.length) rows.push({
    key: "order-overdue",
    title: `Sales order delivery overdue — ${book.overdue.length} order`,
    detail: book.overdue.map((o) =>
      `${o.number} ${db.customers.find((c) => c.id === o.customerId)?.name ?? ""} (${orderOverdueDays(db, o, today)} days overdue)`).join(" · "),
    value: book.overdue.reduce((s, o) => s + orderPendingTaxable(o), 0),
    days: Math.max(...book.overdue.map((o) => orderOverdueDays(db, o, today))),
    href: "/sales", action: "View order book", tone: "red",
  });

  // Forging 21 modules alerts: die life, maintenance, hardness fail, burning.
  const dieAlerts = dieSummary(db).filter((d) => ["Plan repair", "Life finished"].includes(dieState(db, d.die.dieId!)));
  if (dieAlerts.length) rows.push({
    key: "die-life",
    title: `Die life ending — ${dieAlerts.length} dies at 80%+ use`,
    detail: dieAlerts.map((d) => `${d.die.dieId} ${d.usedPct}% (${d.remainingShots} shots left)`).join(" · "),
    value: null, days: 0, href: "/machines", action: "Plan repair",
    tone: dieAlerts.some((d) => d.usedPct >= 100) ? "red" : "amber",
  });
  const stops = opsOf(db, "Breakdown").filter((o) => o.status === "Stopped");
  if (stops.length) rows.push({
    key: "machine-stopped",
    title: `Machine stopped — ${stops.length}`,
    detail: stops.map((o) => `${o.machine}: ${String(o.data.reason)} (${stopHours(o)} hours)`).join(" · "),
    value: null, days: Math.floor(Math.max(...stops.map((o) => stopHours(o))) / 24), href: "/machines", action: "See machine", tone: "red",
  });
  const maintDue = maintenanceAlerts(db, today).filter((m) => m.daysLeft <= 3);
  if (maintDue.length) rows.push({
    key: "maintenance",
    title: `Maintenance due — ${maintDue.length} tasks`,
    detail: maintDue.map((m) => `${m.op.machine} ${String(m.op.data.task ?? "")} (${m.daysLeft <= 0 ? "due now" : m.daysLeft + " days"})`).join(" · "),
    value: maintDue.reduce((sum, m) => sum + m.op.amount, 0),
    days: Math.max(0, ...maintDue.map((m) => -m.daysLeft)),
    href: "/machines", action: "View service",
    tone: maintDue.some((m) => m.daysLeft <= 0) ? "red" : "amber",
  });
  const fails = openFails(db);
  if (fails.length) rows.push({
    key: "hardness-fail",
    title: `Hardness FAIL — ${fails.length} lot dispatch block`,
    detail: fails
      .map((t) => `${t.number} ${t.note}`).join(" · "),
    value: null, days: 0, href: "/quality", action: "View quality", tone: "red",
  });
  const burning = burningLossReport(db);
  if (burning.overTargetCount > 0) rows.push({
    key: "burning",
    title: `Burning loss above target — ${burning.overTargetCount} batches (${burning.overallPct}%)`,
    detail: burning.rows.filter((r) => r.overTarget)
      .map((r) => `${r.batchNumber} ${r.burningPct}%`).join(" · "),
    value: burning.totalLossValue, days: 0,
    href: "/reports?tab=burning", action: "Burning report", tone: "amber",
  });

  const toneRank = { red: 0, amber: 1, green: 2 } as const;
  return rows.sort((a, b) =>
    toneRank[a.tone] - toneRank[b.tone] || (b.value ?? 0) - (a.value ?? 0));
}

/* ------------------------------------------------------------------ */
/* 1b. Daily Owner Summary — WhatsApp-ready text                       */
/* ------------------------------------------------------------------ */
export function dailySummaryText(db: DB, showMoney: boolean, today = todayISO()): string {
  const money = (n: number) => (showMoney ? ` (${inr(Math.round(n))})` : "");
  const firm = db.firms.find((f) => f.isDefault)?.name ?? db.firms[0]?.name ?? "Factory";
  const grnToday = db.grns.filter((g) => g.date === today);
  const purchaseValue = grnToday.reduce((s, g) => s + g.lines.reduce(
    (a, l) => a + l.acceptedQty * rateOf(db, l.itemId), 0), 0);
  const issueToday = db.movements.filter((m) => m.date === today &&
    (m.type === "Material Issue" || m.type === "Consumable Issue"));
  const issueValue = issueToday.reduce((s, m) => s + m.qty * rateOf(db, m.itemId), 0);
  const board = factoryBoard(db, today);
  const shield = stockoutShield(db).slice(0, 5);
  const bahar = jobWorkerAgeing(db, today);
  const tower = controlTower(db, today);

  const lines: string[] = [
    `${firm} — Daily Summary (${fmtDate(today)})`,
    `• Today's purchases (GRN): ${grnToday.length} entries${money(purchaseValue)}`,
    `• Today's material issues: ${issueToday.length} slips${money(issueValue)}`,
    `• Today's production: target ${board.todayTarget} pieces, QC-pass ${board.todayGood} (${board.todayPct}%)` +
      (board.downtimeToday > 0 ? `, machine downtime ${board.downtimeToday} min` : ""),
  ];
  if (shield.length) {
    lines.push(`• Low stock / running out:`);
    for (const r of shield)
      lines.push(`   - ${r.item.name}: ${r.stock} ${r.item.unit} left` +
        (r.daysCover !== null ? ` (only ${r.daysCover} days of cover)` : "") +
        (r.openPoQty > 0 ? ` — PO ${r.openPoNumbers.join(",")} on the way` : ""));
  }
  lines.push(`• Out with job-workers: ${bahar.rows.length} challans${money(bahar.totalValue)}` +
    (bahar.overdueCount ? ` — ${bahar.overdueCount} overdue${money(bahar.overdueValue)}` : ""));
  if (tower.length) {
    lines.push(`• Pending today:`);
    for (const t of tower)
      lines.push(`   - ${t.title}` +
        (showMoney && t.value !== null ? ` — ${inr(Math.round(t.value))}` : "") +
        (t.days > 0 ? ` (${t.days} days)` : ""));
  } else {
    lines.push(`• Nothing is pending today`);
  }
  lines.push(`— Madsun Factory ERP`);
  return lines.join("\n");
}
