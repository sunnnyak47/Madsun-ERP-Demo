import type { DB, ForgingOp } from "./types.ts";
import { todayISO } from "./types.ts";
import { r2 } from "./accounting.ts";
import { r3 } from "./forging.ts";
import { stampFirm } from "./firms.ts";
import { addOp, dieStatus, opsOf } from "./forging-modules.ts";
import { dataOf, recipeFor } from "./job-card.ts";
import { madeJobs, monthProfit, profitMonths, type CostState, type MadeJob } from "./profit.ts";

/**
 * Quotation: ek achhe piece ki lagat aur rate.
 *
 * Kharche ke naam aur baantne ka tareeka wahi hai jo Profit mein hai, isliye
 * quotation aur asli kharch seedhe milte hain. Reject piece ka kharcha achhe
 * piece uthate hain: 100 achhe ke liye jitne banane pade, utna steel aur kaam.
 */
export const COST_KEYS = ["steelRate", "cutKg", "endPct", "burnPct", "pieceKg", "scrapRate", "rejPct", "htRate", "dieCost", "dieLife",
  "power", "wages", "packing", "transport", "other", "officePct", "profitPct"] as const;
export type CostKey = (typeof COST_KEYS)[number];
export type CostInput = Record<CostKey, number>;
export interface QuoteData {
  buyer: string; part: string; drawing: string; rawItemId: string; cost: CostInput;
  dieBy: "rate" | "customer"; showSteel: boolean;
  validTill: string; delivery: string; payment: string;
  /** Quotation save karte waqt factory ka steel rate kya tha. Manager apna alag rate bhi likh sakta hai. */
  market: number;
  /** Mol-bhaav: pehle kaun sa rate diya tha. */
  past: { date: string; rate: number }[];
  orderId?: string; why?: string; closedOn?: string;
}
export const quoteOf = (op: ForgingOp) => op.data as unknown as QuoteData;
export const quotes = (db: DB) => opsOf(db, "Quotation");
export const buyerName = (db: DB, op: ForgingOp) => db.customers.find((c) => c.id === op.customerId)?.name ?? quoteOf(op).buyer;
export const partName = (db: DB, op: ForgingOp) => db.items.find((i) => i.id === op.itemId)?.name ?? quoteOf(op).part;

export type Head = "Steel" | "Scrap sold back" | "Heat treatment" | "Die" | "Power and fuel" | "Wages" | "Packing" | "Transport" | "Machining and other work";
export interface Sheet { lines: { label: Head; amount: number; note: string }[]; direct: number; office: number; cost: number; rate: number; steelKg: number }
const kg = (v: number) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 3 })} kg`;
const rs = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** Ek achhe piece ki lagat. Galat aankda ho to text lautata hai. */
export function costSheet(c: CostInput, dieBy: QuoteData["dieBy"] = "rate"): Sheet | string {
  if (COST_KEYS.some((k) => !Number.isFinite(c[k]) || c[k] < 0)) return "A cost cannot be less than zero.";
  if (!(c.steelRate > 0)) return "Enter the steel rate.";
  if (!(c.cutKg > 0) || !(c.pieceKg > 0)) return "Enter the cut weight and the piece weight.";
  if (c.rejPct > 60 || c.endPct > 60 || c.burnPct > 30 || c.officePct > 100) return "A percentage looks too high. Check it.";
  if (c.profitPct > 80) return "Profit cannot be more than ₹80 out of ₹100.";
  const flash = c.cutKg * (1 + (c.endPct - c.burnPct) / 100) - c.pieceKg;
  if (flash < -0.0005) return `The piece cannot weigh more than the steel left after burning. Cut weight ${kg(c.cutKg)}, piece ${kg(c.pieceKg)}.`;
  if (c.dieCost > 0 && dieBy === "rate" && !(c.dieLife > 0)) return "Enter how many pieces the die will make.";
  const n = 100 / (100 - c.rejPct), steelKg = c.cutKg * (1 + c.endPct / 100) * n, scrapKg = flash * n + c.pieceKg * (n - 1);
  const die = dieBy === "rate" && c.dieLife > 0 ? c.dieCost / c.dieLife * n : 0;
  const lines: Sheet["lines"] = ([
    ["Steel", steelKg * c.steelRate, `${kg(r3(steelKg))} at ${rs(c.steelRate)}`],
    ["Scrap sold back", -scrapKg * c.scrapRate, `${kg(r3(scrapKg))} at ${rs(c.scrapRate)}`],
    ["Heat treatment", c.pieceKg * n * c.htRate, `${rs(c.htRate)} per kg`],
    ["Die", die, dieBy === "customer" ? "Customer pays for the die separately" : `${rs(c.dieCost)} over ${c.dieLife.toLocaleString("en-IN")} pieces`],
    ["Power and fuel", c.cutKg * n * c.power, `${rs(c.power)} per kg of steel`],
    ["Wages", c.cutKg * n * c.wages, `${rs(c.wages)} per kg of steel`],
    ["Packing", c.packing, ""], ["Transport", c.transport, ""], ["Machining and other work", c.other, ""],
  ] as [Head, number, string][]).map(([label, amount, note]) => ({ label, amount: r2(amount), note }));
  const direct = r2(lines.reduce((t, l) => t + l.amount, 0)), office = r2(direct * c.officePct / 100), cost = r2(direct + office);
  return { lines, direct, office, cost, rate: r2(cost / (1 - c.profitPct / 100)), steelKg: r3(steelKg) };
}

/* ---------------- Apne aap bhara hua: factory ka apna tajurba ---------------- */

/** Naya steel kis rate par aa raha hai: sabse naya PO, warna item ka rate. */
export function steelRateNow(db: DB, itemId: string): { rate: number; from: string } {
  const po = (db.pos ?? []).filter((p) => p.lines.some((l) => l.itemId === itemId && l.rate > 0))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))[0];
  return po ? { rate: po.lines.find((l) => l.itemId === itemId)!.rate, from: po.number }
    : { rate: db.items.find((i) => i.id === itemId)?.rate ?? 0, from: "Item rate" };
}
const avg = (jobs: MadeJob[], top: (m: MadeJob) => number, base: (m: MadeJob) => number) => {
  const below = jobs.reduce((t, m) => t + base(m), 0);
  return below > 0 ? jobs.reduce((t, m) => t + top(m), 0) / below : 0;
};
const head = (m: MadeJob, label: string) => m.costs.filter((c) => c.label === label).reduce((t, c) => t + c.amount, 0);
const known = (jobs: MadeJob[], label: string) => jobs.filter((m) => m.costs.some((c) => c.label === label && c.state !== "missing" && c.amount > 0));

export interface Filled { cost: CostInput; rawItemId: string; from: Partial<Record<CostKey, string>> }
/** Isi item ke pichhle job se; naya part ho to poori factory ki ausat se. Jo pata nahi wo 0 rehta hai aur bataya jata hai. */
export function quoteDefaults(db: DB, itemId = "", rawId = "", all = madeJobs(db)): Filled {
  const mine = all.filter((m) => m.job.itemId === itemId).slice(0, 5), jobs = mine.length ? mine : all.slice(0, 10);
  const label = mine.length ? `Last ${mine.length} ${mine.length === 1 ? "job" : "jobs"} of this item` : "Average of your recent jobs";
  const recipe = itemId ? recipeFor(db, itemId) : null, rawItemId = rawId || recipe?.rawItemId || "";
  const from: Filled["from"] = {}, cost = Object.fromEntries(COST_KEYS.map((k) => [k, 0])) as CostInput;
  const put = (k: CostKey, v: number, why: string, digits = 100) => { if (v > 0) { cost[k] = Math.round(v * digits) / digits; from[k] = why; } };
  const cutKg = (m: MadeJob) => m.cutPcs * m.cutKg;
  if (rawItemId) { const s = steelRateNow(db, rawItemId); put("steelRate", s.rate, s.from); }
  put("scrapRate", db.items.find((i) => i.forgingKind === "Scrap" && !i.deleted)?.rate ?? 0, "Item rate");
  put("cutKg", recipe?.cutKg ?? 0, mine.length ? "Last job card" : "Saved for this item", 1000);
  put("pieceKg", recipe?.pieceKg ?? 0, "Saved for this item", 1000);
  if (jobs.length) put("endPct", (avg(jobs, (m) => m.usedKg, cutKg) - 1) * 100, label);
  put("burnPct", avg(jobs, (m) => m.burnKg, cutKg) * 100, label);
  if (jobs.length) put("rejPct", (1 - avg(jobs, (m) => m.made, (m) => m.cutPcs)) * 100, label);
  put("htRate", avg(known(jobs, "Heat treatment"), (m) => head(m, "Heat treatment"), (m) => m.cutPcs * m.pieceKg), label);
  put("power", avg(known(jobs, "Power and fuel"), (m) => head(m, "Power and fuel"), cutKg), label);
  put("wages", avg(known(jobs, "Wages"), (m) => head(m, "Wages"), cutKg), label);
  if (mine.length) put("packing", avg(known(mine, "Packing"), (m) => head(m, "Packing"), (m) => m.made), label);
  const dieId = mine.map((m) => dataOf(m.job).forge?.die).find(Boolean) ?? opsOf(db, "Die").find((d) => d.itemId === itemId && itemId)?.dieId;
  const die = dieId ? dieStatus(db, dieId) : null;
  if (die) { put("dieCost", die.totalCost, `Die ${die.die.dieId}`); put("dieLife", die.pastShots + die.lifeShots, `Die ${die.die.dieId}`); }
  // Kiraya, office aur marammat kisi job ke nahi hote: pichhle poore mahine mein kitne pade.
  const month = profitMonths(db).find((m) => m < todayISO().slice(0, 7));
  if (month) {
    const costs = monthProfit(db, month).costs, office = ["Rent, salary and office", "Repairs and consumables", "Other costs"];
    const sum = (test: boolean) => costs.filter((c) => office.includes(c.label) === test).reduce((t, c) => t + c.amount, 0);
    if (sum(false) > 0) put("officePct", Math.min(100, sum(true) / sum(false) * 100), "Last full month in Profit", 10);
  }
  const last = quotes(db)[0];
  cost.profitPct = last ? quoteOf(last).cost.profitPct : 10;
  from.profitPct = last ? "Last quotation" : "Change it as you like";
  return { cost, rawItemId, from };
}

/* ---------------- Save, haan, na ---------------- */

export interface QuoteInput {
  customerId: string; buyer: string; itemId: string; part: string; drawing: string; rawItemId: string;
  qty: number; cost: CostInput; dieBy: QuoteData["dieBy"]; showSteel: boolean;
  /** 0 = hisaab wala rate. */
  rate: number; validTill: string; delivery: string; payment: string; by?: string;
}
type Made = { op: ForgingOp } | { error: string };
export function saveQuote(db: DB, x: QuoteInput, id = ""): Made {
  const old = id ? quotes(db).find((o) => o.id === id) : undefined;
  if (id && !old) return { error: "Quotation not found." };
  if (old && old.status !== "Open") return { error: `${old.number} is closed. Make a new quotation from it.` };
  const customer = db.customers.find((c) => c.id === x.customerId), item = db.items.find((i) => i.id === x.itemId);
  if (!customer && !x.buyer.trim()) return { error: "Choose the customer, or write the new customer's name." };
  if (!item && !x.part.trim()) return { error: "Choose the item, or write the new part's name." };
  if (!db.items.some((i) => i.id === x.rawItemId)) return { error: "Choose the steel." };
  if (!(x.qty > 0)) return { error: "Enter the quantity." };
  const sheet = costSheet(x.cost, x.dieBy);
  if (typeof sheet === "string") return { error: sheet };
  if (!x.validTill || x.validTill < (old?.date ?? todayISO())) return { error: "The rate must be valid till today or later." };
  const rate = r2(x.rate > 0 ? x.rate : sheet.rate), before = old ? quoteOf(old) : undefined;
  const data: QuoteData = {
    buyer: customer ? "" : x.buyer.trim(), part: item ? "" : x.part.trim(), drawing: x.drawing.trim(), rawItemId: x.rawItemId,
    cost: { ...x.cost }, dieBy: x.dieBy, showSteel: x.showSteel, validTill: x.validTill, delivery: x.delivery.trim(), payment: x.payment.trim(),
    market: steelRateNow(db, x.rawItemId).rate,
    past: [...(before?.past ?? []), ...(old && old.rate !== rate ? [{ date: todayISO(), rate: old.rate }] : [])],
  };
  const fields = { customerId: customer?.id, itemId: item?.id, qty: x.qty, rate, amount: r2(rate * x.qty), weightKg: r3(x.cost.pieceKg * x.qty), data: data as unknown as Record<string, unknown> };
  if (old) { Object.assign(old, fields); return { op: old }; }
  return { op: addOp(db, { prefix: "QT", kind: "Quotation", date: todayISO(), status: "Open", qty2: 0, note: "", createdBy: x.by, ...fields }) };
}
export function quoteLost(db: DB, id: string, why: string): string | null {
  const op = quotes(db).find((o) => o.id === id);
  if (!op || op.status !== "Open") return "This quotation is already closed.";
  if (!why.trim()) return "Write why the customer refused.";
  op.status = "Lost"; Object.assign(op.data, { why: why.trim(), closedOn: todayISO() });
  return null;
}
/** Customer ne haan ki: sales order banta hai. Naya customer ya naya part ho to wo bhi. */
export function quoteWon(db: DB, id: string, x: { orderNo: string; delivery: string; advance: number; code: string; customerId: string; stateCode: string; firmId?: string },
  uid: () => string, number: (db: DB, prefix: string) => string): string | null {
  const op = quotes(db).find((o) => o.id === id), d = op && quoteOf(op);
  if (!op || !d || op.status !== "Open") return "This quotation is already closed.";
  if (!x.orderNo.trim()) return "Enter the customer's order number.";
  if (!x.delivery || x.delivery < todayISO()) return "Enter a delivery date, today or later.";
  if (!(x.advance >= 0)) return "Advance cannot be less than zero.";
  let customerId = op.customerId || x.customerId, itemId = op.itemId;
  if (!customerId) {
    if (!x.stateCode) return "Choose the new customer's state. GST depends on it.";
    customerId = uid();
    db.customers.push({ id: customerId, name: d.buyer, gst: "", address: "", phone: "", email: "", stateCode: x.stateCode });
  }
  if (!itemId) {
    const code = x.code.trim().toUpperCase();
    if (!code) return "Enter an item code for the new part.";
    if (db.items.some((i) => i.code.toUpperCase() === code)) return `Item code ${code} is already used.`;
    const sheet = costSheet(d.cost, d.dieBy);
    itemId = uid();
    db.items.push({ id: itemId, code, name: d.part, category: "Finished Good", unit: "Nos", reorderLevel: 0, reorderQty: 0, moq: 0, binLocation: "-",
      rate: typeof sheet === "string" ? 0 : r2(sheet.lines[0].amount + sheet.lines[1].amount),
      deliveryDays: 0, safetyStock: 0, avgDailyUse: 0, issueType: "Job-wise", gstRate: 18, weightPerPieceKg: d.cost.pieceKg });
  }
  const order = { id: uid(), number: number(db, "SO"), date: todayISO(), customerId, customerOrderNumber: x.orderNo.trim(), deliveryDate: x.delivery,
    lines: [{ itemId, qty: op.qty, rate: op.rate, gstRate: db.items.find((i) => i.id === itemId)?.gstRate ?? 18, dispatchedQty: 0,
      gradeId: (db.grades ?? []).find((g) => !g.deleted && !g.isRejection)?.id }],
    status: "Pending" as const, advanceReceived: x.advance, advanceAdjusted: 0, invoicedTaxable: 0 };
  stampFirm(db, order, x.firmId);
  db.salesOrders.unshift(order);
  Object.assign(op, { status: "Won", customerId, itemId }); Object.assign(op.data, { orderId: order.id, closedOn: todayISO() });
  return null;
}
/** Server ka niyam: band quotation nahi badalti, haan wali ka order hona chahiye. */
export function quoteProblem(prev: DB, next: DB): string | null {
  const old = new Map(quotes(prev).map((o) => [o.id, o]));
  for (const o of quotes(next)) {
    const before = old.get(o.id), d = quoteOf(o);
    if (before && JSON.stringify(before) === JSON.stringify(o)) continue;
    if (before && before.status !== "Open") return `${o.number}: a closed quotation cannot be changed.`;
    if (!["Open", "Won", "Lost"].includes(o.status ?? "")) return `${o.number}: status is invalid.`;
    if (!(o.qty > 0) || !(o.rate > 0) || Math.abs(o.amount - r2(o.qty * o.rate)) > 0.01) return `${o.number}: quantity or rate is wrong.`;
    const sheet = costSheet(d.cost ?? ({} as CostInput), d.dieBy);
    if (typeof sheet === "string") return `${o.number}: ${sheet}`;
    if (o.status === "Lost" && !d.why?.trim()) return `${o.number}: write why the customer refused.`;
    if (o.status === "Won" && !next.salesOrders.some((s) => s.id === d.orderId && s.customerId === o.customerId && s.lines.some((l) => l.itemId === o.itemId)))
      return `${o.number}: its sales order is missing.`;
  }
  return null;
}

/* ---------------- Quotation ke saamne asli kharch ---------------- */

const SAME: Partial<Record<string, Head>> = { "Scrap that came back": "Scrap sold back", "Second quality kept for sale": "Scrap sold back" };
export interface ActualLine { label: string; quoted: number; actual: number | null; state: CostState }
export interface QuoteActual {
  jobs: string[]; made: number; lines: ActualLine[];
  quotedCost: number; actualCost: number; quotedProfit: number; actualProfit: number; open: boolean;
  why: { label: string; unit: "rate" | "kg" | "pct"; quoted: number; actual: number }[];
}
/** Sab kuch ek achhe piece par, office kharche se pehle (wo kisi ek job ka nahi hota). Job nahi bana to null. */
export function quoteActual(db: DB, op: ForgingOp, all = madeJobs(db)): QuoteActual | null {
  const d = quoteOf(op), sheet = costSheet(d.cost, d.dieBy);
  if (op.status !== "Won" || typeof sheet === "string") return null;
  const jobs = all.filter((m) => dataOf(m.job).orderId === d.orderId && m.job.itemId === op.itemId), made = jobs.reduce((t, m) => t + m.made, 0);
  if (!made) return null;
  const sum = new Map<string, number>(), missing = new Set<string>(), rough = new Set<string>();
  for (const m of jobs) for (const c of m.costs) {
    const label = SAME[c.label] ?? c.label;
    if (label === "Die" && d.dieBy === "customer") continue; // wo paisa customer alag se deta hai
    sum.set(label, (sum.get(label) ?? 0) + c.amount);
    if (c.state === "missing") missing.add(label); else if (c.state === "estimate") rough.add(label);
  }
  // Transport order ke bheje maal ka hai, job ka nahi.
  const sent = (db.dispatches ?? []).filter((x) => x.salesOrderId === d.orderId), pieces = sent.flatMap((x) => x.lines).filter((l) => l.itemId === op.itemId).reduce((t, l) => t + l.qty, 0);
  const freight = opsOf(db, "Freight").filter((o) => o.data.paidBy === "Us" && sent.some((x) => x.number === o.batchNumber)).reduce((t, o) => t + o.amount, 0);
  const lines: ActualLine[] = sheet.lines.map((l) => {
    if (l.label === "Transport") return { label: l.label, quoted: l.amount, actual: pieces ? r2(freight / pieces) : null, state: pieces ? "ok" : "missing" };
    const has = sum.has(l.label) && !(missing.has(l.label) && !sum.get(l.label));
    // Jiska record hi nahi (jaise bahar ki machining) use muft nahi maante.
    return { label: l.label, quoted: l.amount, actual: has ? r2(sum.get(l.label)! / made) : l.amount ? null : 0, state: !has && l.amount ? "missing" : rough.has(l.label) ? "estimate" : "ok" };
  }).filter((l) => l.quoted || l.actual) as ActualLine[];
  const actualCost = r2(lines.reduce((t, l) => t + (l.actual ?? l.quoted), 0)), used = jobs.reduce((t, m) => t + m.usedKg, 0), cut = jobs.reduce((t, m) => t + m.cutPcs, 0);
  const steel = jobs.reduce((t, m) => t + head(m, "Steel"), 0);
  return {
    jobs: jobs.map((m) => m.job.number), made, lines, quotedCost: sheet.direct, actualCost,
    quotedProfit: r2(op.rate - sheet.direct), actualProfit: r2(op.rate - actualCost), open: lines.some((l) => l.state !== "ok"),
    why: [
      { label: "Steel rate for one kg", unit: "rate", quoted: d.cost.steelRate, actual: r2(used ? steel / used : 0) },
      { label: "Steel for one good piece", unit: "kg", quoted: sheet.steelKg, actual: r3(used / made) },
      { label: "Pieces lost out of 100", unit: "pct", quoted: d.cost.rejPct, actual: r2(cut ? (1 - made / cut) * 100 : 0) },
    ],
  };
}
/** Steel ab mehnga hai: utne hi profit ke liye rate kya hona chahiye. */
export function steelMoved(db: DB, op: ForgingOp): { was: number; now: number; rate: number } | null {
  const d = quoteOf(op), now = steelRateNow(db, d.rawItemId).rate;
  if (op.status !== "Open" || !(now > 0) || Math.abs(now - d.market) < 0.5 || Math.abs(now - d.cost.steelRate) < 0.5) return null;
  const a = costSheet(d.cost, d.dieBy), b = costSheet({ ...d.cost, steelRate: now }, d.dieBy);
  return typeof a === "string" || typeof b === "string" ? null : { was: d.cost.steelRate, now, rate: r2(op.rate + b.rate - a.rate) };
}
