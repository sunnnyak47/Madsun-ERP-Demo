import type { DB, Dispatch, ForgingOp } from "./types.ts";
import { todayISO } from "./types.ts";
import { accByCode, profitLoss, r2, unitCost } from "./accounting.ts";
import { dispatchBill } from "./billing.ts";
import { liveBills, readings, unbilledWork, workCost } from "./bills.ts";
import { dieStatus, opsOf, pieceRateMonthly } from "./forging-modules.ts";
import { dataOf, firstsOf, jobCards, reworkOpen } from "./job-card.ts";

/**
 * Profit: kis job, item aur customer se kitna bacha.
 *
 * Steel, heat treatment, die aur packing job ke apne hain. Bijli, fuel aur
 * mazdoori mahine ki hoti hai, isliye us mahine garam kiye loha ke kilo par
 * baant-te hain. Jo kharcha likha nahi, use andaaze se nahi bharte: batate hain.
 */
export type CostState = "ok" | "estimate" | "missing";
export interface CostLine { label: string; amount: number; state: CostState; note?: string }
export interface ProfitRow {
  key: string; kind: "job" | "scrapped" | "stock"; job: string; doc: string; date: string;
  itemId: string; item: string; customer: string; pieces: number;
  sale: number; costs: CostLine[]; cost: number; profit: number;
}
export const pctOf = (part: number, whole: number) => (whole > 0 ? Math.round(part / whole * 1000) / 10 : 0);
const kgText = (v: number) => `${v.toLocaleString("en-IN", { maximumFractionDigits: 0 })} kg`;
const rs = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const s = (v: unknown) => (typeof v === "string" ? v : "");

const logDate = (op: ForgingOp, head: string) => dataOf(op).log?.find((l) => l.head.startsWith(head))?.date;
/** Forging jis din hui: bijli, fuel aur mazdoori usi mahine ki lagti hai. */
const forgedOn = (op: ForgingOp) => logDate(op, "Forging saved") ?? op.date;
const billetKg = (op: ForgingOp) => (dataOf(op).cut?.pcs ?? 0) * dataOf(op).cutKg;

export interface MonthPool {
  kg: number; power: number; powerState: CostState; wages: number; wageState: CostState;
  /** Isme se kitna abhi khaaton mein nahi chadha. */
  powerDue: number; wageDue: number;
}
const monthBefore = (month: string) => new Date(Date.parse(`${month}-01`) - 86400000).toISOString().slice(0, 7);
export function monthPool(db: DB, month: string, back = true): MonthPool {
  const kg = jobCards(db).filter((j) => dataOf(j).forge && forgedOn(j).startsWith(month)).reduce((t, j) => t + billetKg(j), 0) +
    (db.forgingBatches ?? []).filter((b) => !b.jobCard && b.date.startsWith(month)).reduce((t, b) => t + b.issueKg, 0);
  const booked = (code: string, skip: string) => {
    const id = accByCode(db, code)?.id;
    return (db.vouchers ?? []).filter((v) => v.source !== skip && v.date.startsWith(month))
      .flatMap((v) => v.lines).filter((l) => l.accountId === id).reduce((t, l) => t + l.debit - l.credit, 0);
  };
  let power = booked("5005", "ServiceBill"), powerState: CostState = "ok", powerDue = 0;
  for (const type of ["Electricity", "Fuel"] as const) {
    const bills = liveBills(db).filter((b) => b.data.type === type && b.data.month === month);
    if (bills.length) { power += bills.reduce((t, b) => t + b.amount, 0); continue; }
    const read = readings(db, type, month).amount;
    if (read > 0) { power += read; powerDue += read; powerState = "estimate"; }
  }
  if (!(power > 0)) powerState = "missing";
  // Wages ka voucher agle mahine bane to bhi apne hi mahine ka hai.
  const wageOps = new Set(opsOf(db, "PieceRatePayment").filter((o) => s(o.data.month) === month).map((o) => o.number));
  const wageAcc = accByCode(db, "5004")?.id;
  const piece = (db.vouchers ?? []).filter((v) => v.source === "PieceRateWages" && wageOps.has(v.sourceId ?? ""))
    .flatMap((v) => v.lines).filter((l) => l.accountId === wageAcc).reduce((t, l) => t + l.debit - l.credit, 0);
  const paid = booked("5004", "PieceRateWages") + piece;
  let wageDue = piece > 0 ? 0 : pieceRateMonthly(db, month).totalAmount;
  // Mahina abhi chal raha hai: pichhle mahine ki mazdoori per kilo se andaaza, warna profit jhootha bada dikhega.
  if (!(paid > 0) && back && kg > 0) {
    const old = monthPool(db, monthBefore(month), false);
    if (old.wageState === "ok" && old.kg > 0) wageDue = Math.max(wageDue, old.wages / old.kg * kg);
  }
  const wages = r2(paid + wageDue);
  return { kg, power: r2(power), powerState, wages, wageState: !(wages > 0) ? "missing" : wageDue > 0 ? "estimate" : "ok", powerDue: r2(powerDue), wageDue: r2(wageDue) };
}

/** Job ke saare bane piece ki lagat. */
function jobCosts(db: DB, op: ForgingOp, pool: (month: string) => MonthPool): CostLine[] {
  const d = dataOf(op), no = op.number, lines: CostLine[] = [];
  const batch = (db.forgingBatches ?? []).find((b) => b.jobCard === no);
  const steel = (db.vouchers ?? []).find((v) => v.source === "JobSteel" && v.sourceId === no);
  const rateOf = (id: string) => db.items.find((i) => i.id === id)?.rate ?? 0;
  const perKg = steel && d.mat ? steel.lines.reduce((t, l) => t + l.debit, 0) / d.mat.kg : batch?.rawRatePerKg || rateOf(d.rawItemId);
  const used = (d.mat?.kg ?? 0) - (d.cut?.back ?? 0), scrapRate = batch?.scrapRatePerKg ?? rateOf(d.scrapItemId);
  const lost = d.closed === "Rejected" ? (d.ht?.back ?? d.forge?.good ?? 0) * d.pieceKg : 0;
  const scrap = batch ? batch.scrapKg + (d.rw?.rej ?? 0) * d.pieceKg : (d.cut?.scrap ?? 0) + (d.trim?.scrap ?? 0) + lost;
  lines.push({ label: "Steel", amount: r2(used * perKg), state: perKg > 0 ? "ok" : "missing", note: `${kgText(used)} at ${rs(r2(perKg))}` });
  lines.push({ label: "Scrap that came back", amount: -r2(scrap * scrapRate), state: "ok", note: `${kgText(scrap)} at ${rs(scrapRate)}` });

  // B/C apni keemat ke saath stock mein hain: utni lagat pehli quality par nahi.
  const second = new Set((db.grades ?? []).filter((g) => g.isRejection).map((g) => g.id));
  const seconds = (batch?.outputs ?? []).filter((o) => second.has(o.gradeId)).reduce((t, o) => t + o.value, 0) +
    (d.rw ? (db.gradeStock ?? []).filter((e) => e.docNumber === no && e.type === "Rework" && second.has(e.gradeId)).reduce((t, e) => t + e.qtyIn * e.valueRate, 0) : 0);
  if (seconds > 0) lines.push({ label: "Second quality kept for sale", amount: -r2(seconds), state: "ok", note: "At the stock value of those pieces" });

  const sent = [d.ht, ...(d.htOld ?? [])].flatMap((h) => h ? opsOf(db, "HeatTreatment").filter((o) => o.number === h.op) : []);
  if (d.needHt || sent.length) {
    const amount = r2(sent.reduce((t, o) => t + workCost(db, o), 0)), billed = sent.every((o) => liveBills(db).some((b) => (b.data.covers as string[] | undefined)?.includes(o.number)));
    lines.push({ label: "Heat treatment", amount, state: !(amount > 0) ? "missing" : billed ? "ok" : "estimate",
      note: !(amount > 0) ? "No rate or bill yet" : `${sent.length > 1 ? "2 rounds, " : ""}${billed ? "from the bill" : "at the agreed rate, bill not in yet"}` });
  }
  if (d.forge?.die) {
    const die = dieStatus(db, d.forge.die), hits = d.forge.good + d.forge.rej;
    if (die) lines.push({ label: "Die", amount: r2(die.plannedCostPerPiece * hits), state: die.totalCost > 0 ? "ok" : "missing",
      note: `Die ${die.die.dieId}, ${hits.toLocaleString("en-IN")} hits` });
  }
  if (d.pack?.boxItemId) {
    const v = (db.vouchers ?? []).find((x) => x.source === "Packing" && x.sourceId === no);
    lines.push({ label: "Packing", amount: r2(v ? v.lines.reduce((t, l) => t + l.debit, 0) : d.pack.boxes * rateOf(d.pack.boxItemId)), state: "ok", note: `${d.pack.boxes} boxes` });
  }
  if (d.forge) {
    const p = pool(forgedOn(op).slice(0, 7)), kg = billetKg(op), share = (v: number) => r2(p.kg > 0 ? v * kg / p.kg : 0);
    lines.push({ label: "Power and fuel", amount: share(p.power), state: p.powerState,
      note: p.powerState === "missing" ? "No bill or meter reading for that month" : `${pctOf(kg, p.kg)}% of the month, ${p.powerState === "ok" ? "from bills" : "from meter readings, bill not in yet"}` });
    lines.push({ label: "Wages", amount: share(p.wages), state: p.wageState,
      note: p.wageState === "missing" ? "No wages entered for that month" : `${pctOf(kg, p.kg)}% of the month${p.wageState === "estimate" ? ", estimate until wages are booked" : ""}` });
  }
  return lines;
}
const total = (c: CostLine[]) => r2(c.reduce((t, l) => t + l.amount, 0));
const scale = (c: CostLine[], f: number) => f === 1 ? c : c.map((l) => ({ ...l, amount: r2(l.amount * f) }));

const madeBy = (db: DB, j: ForgingOp) => (db.forgingBatches ?? []).find((b) => b.jobCard === j.number)?.outputs.length ? firstsOf(dataOf(j), j.qty) + reworkOpen(dataOf(j)) : 0;
export interface MadeJob { job: ForgingOp; made: number; cutPcs: number; cutKg: number; pieceKg: number; usedKg: number; burnKg: number; costs: CostLine[] }
/** Jin job ke piece ban chuke: asli lagat aur asli wazan, naya pehle. */
export function madeJobs(db: DB): MadeJob[] {
  const pools = new Map<string, MonthPool>();
  const pool = (m: string) => { if (!pools.has(m)) pools.set(m, monthPool(db, m)); return pools.get(m)!; };
  return jobCards(db).filter((j) => madeBy(db, j) > 0 && dataOf(j).cut?.pcs).map((j) => {
    const d = dataOf(j), batch = (db.forgingBatches ?? []).find((b) => b.jobCard === j.number)!;
    return { job: j, made: madeBy(db, j), cutPcs: d.cut!.pcs, cutKg: d.cutKg, pieceKg: d.pieceKg, usedKg: (d.mat?.kg ?? 0) - (d.cut!.back ?? 0),
      burnKg: batch.burningLossKg, costs: jobCosts(db, j, pool) };
  }).sort((a, b) => b.job.number.localeCompare(a.job.number, "en", { numeric: true }));
}

/** Us mahine ke saare invoice aur scrap hue lot. Khaali month = sab. */
export function profitRows(db: DB, month = ""): ProfitRow[] {
  const pools = new Map<string, MonthPool>();
  const pool = (m: string) => { if (!pools.has(m)) pools.set(m, monthPool(db, m)); return pools.get(m)!; };
  const itemOf = (id: string) => db.items.find((i) => i.id === id);
  const customer = (id?: string) => db.customers.find((c) => c.id === id)?.name ?? "-";
  const jobs = jobCards(db), cache = new Map<string, CostLine[]>();
  const costsOf = (j: ForgingOp) => { if (!cache.has(j.number)) cache.set(j.number, jobCosts(db, j, pool)); return cache.get(j.number)!; };
  const madeOf = (j: ForgingOp) => madeBy(db, j);
  const freight = (dsp: Dispatch): CostLine[] => {
    const amount = r2(opsOf(db, "Freight").filter((o) => o.batchNumber === dsp.number && o.data.paidBy === "Us").reduce((t, o) => t + o.amount, 0));
    return amount ? [{ label: "Transport paid by us", amount, state: "ok" }] : [];
  };
  const row = (x: Omit<ProfitRow, "cost" | "profit" | "item">): ProfitRow => {
    const cost = total(x.costs);
    return { ...x, item: itemOf(x.itemId)?.name ?? "-", cost, profit: r2(x.sale - cost) };
  };
  const rows: ProfitRow[] = [];
  const byDispatch = new Map(jobs.filter((j) => dataOf(j).disp).map((j) => [dataOf(j).disp!.dsp, j]));
  for (const dsp of db.dispatches ?? []) {
    const date = dsp.invoicedDate ?? dsp.date;
    if (!dsp.invoiced || !date.startsWith(month)) continue;
    const back = (db.salesReturns ?? []).filter((r) => r.dispatchId === dsp.id);
    dispatchBill(db, dsp).invoice.lines.forEach((l, i) => {
      if (itemOf(l.itemId)?.forgingKind) return; // scrap ki bikri mahine ke hisaab mein hai
      const gone = back.filter((r) => r.itemId === l.itemId && r.gradeId === l.gradeId);
      const sale = r2(l.taxable - gone.reduce((t, r) => t + r.qty * (r.rate ?? l.rate), 0));
      const cameBack = r2((db.vouchers ?? []).filter((v) => v.source === "GradeReturnCOGS" && gone.some((r) => r.id === v.sourceId)).flatMap((v) => v.lines).reduce((t, x) => t + x.debit, 0));
      const j = byDispatch.get(dsp.number), extra = [...(i === 0 ? freight(dsp) : []),
        ...(cameBack ? [{ label: "Returned goods, back in stock", amount: -cameBack, state: "ok" as const }] : [])];
      const base = { doc: dsp.invoiceNumber ?? dsp.number, date, itemId: l.itemId, customer: customer(dsp.customerId), pieces: l.qty, sale };
      if (j && j.itemId === l.itemId) {
        const made = madeOf(j);
        rows.push(row({ ...base, key: j.number, kind: "job", job: j.number, costs: [...scale(costsOf(j), made > 0 ? l.qty / made : 1), ...extra] }));
        return;
      }
      if ((db.grades ?? []).find((g) => g.id === l.gradeId)?.isRejection) {
        rows.push(row({ ...base, key: `${dsp.number}-${i}`, kind: "stock", job: "", costs: [{ label: "Stock value", amount: r2(unitCost(db, dsp.lines[i] ?? l) * l.qty), state: "ok", note: "Second quality. The rest of its cost is on the job card" }, ...extra] }));
        return;
      }
      // Bina job card ka maal: is item ke job card ki ausat lagat, warna sirf stock ki keemat.
      const same = jobs.filter((x) => x.itemId === l.itemId && madeOf(x) > 0), made = same.reduce((t, x) => t + madeOf(x), 0);
      const cogs = (db.vouchers ?? []).filter((v) => v.source === "DispatchCOGS" && v.sourceId === dsp.id).flatMap((v) => v.lines).reduce((t, x) => t + x.debit, 0);
      const cost: CostLine = made > 0
        ? { label: "Cost of making", amount: r2(same.reduce((t, x) => t + total(costsOf(x)), 0) / made * l.qty), state: "estimate", note: "Sold from stock. Average of this item's job cards" }
        : { label: "Stock value", amount: r2(i === 0 ? cogs : 0), state: "missing", note: "No job card for this item, so making cost is not known" };
      rows.push(row({ ...base, key: `${dsp.number}-${i}`, kind: "stock", job: "", costs: [cost, ...extra] }));
    });
  }
  for (const j of jobs) {
    const d = dataOf(j), date = logDate(j, "Failed lot scrapped") ?? j.date;
    if (d.closed !== "Rejected" || !date.startsWith(month)) continue;
    rows.push(row({ key: j.number, kind: "scrapped", job: j.number, doc: "Lot scrapped", date, itemId: j.itemId!, pieces: 0, sale: 0,
      customer: customer(db.salesOrders.find((o) => o.id === d.orderId)?.customerId), costs: costsOf(j) }));
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
}

export interface ProfitGroup { name: string; pieces: number; sale: number; cost: number; profit: number; jobs: number; open: boolean }
export function profitBy(rows: ProfitRow[], by: "item" | "customer"): ProfitGroup[] {
  const m = new Map<string, ProfitGroup>();
  for (const r of rows) {
    const g = m.get(r[by]) ?? { name: r[by], pieces: 0, sale: 0, cost: 0, profit: 0, jobs: 0, open: false };
    m.set(r[by], { ...g, pieces: g.pieces + r.pieces, sale: r2(g.sale + r.sale), cost: r2(g.cost + r.cost), profit: r2(g.profit + r.profit),
      jobs: g.jobs + 1, open: g.open || isOpen(r) });
  }
  return [...m.values()].sort((a, b) => b.profit - a.profit);
}
/** Koi kharcha abhi likha nahi gaya: asli profit isse kam hoga. */
export const isOpen = (r: ProfitRow) => r.costs.some((c) => c.state === "missing");

/* ---------------- Poora mahina, khaaton se ---------------- */

const HEADS: [string, string[]][] = [
  ["Steel in the goods sold", ["5001", "5002"]], ["Burning and saw loss", ["5007"]], ["Failed lots", ["5009"]],
  ["Heat treatment and job work", ["5003", "5011"]], ["Power and fuel", ["5005"]], ["Wages", ["5004"]],
  ["Dies", ["5010"]], ["Packing", ["5008"]], ["Repairs and consumables", ["6006", "5012"]], ["Transport", ["5006", "6003"]],
  ["Rent, salary and office", ["6001", "6002", "6007", "6009"]],
];
export interface MonthLine { label: string; amount: number; due: number }
export interface MonthProfit {
  sales: number; other: [string, number][]; costs: MonthLine[];
  /** booked = khaate; due = jo bill aur mazdoori abhi aani hai; profit = booked - due. */
  booked: number; due: number; profit: number; waiting: number;
}
export function monthProfit(db: DB, month: string, today = todayISO()): MonthProfit {
  const pl = profitLoss(db, `${month}-01`, `${month}-31`), left = new Map(pl.expense.map((x) => [x.account.code, x.amount]));
  const income = (codes: string[]) => pl.income.filter((x) => codes.includes(x.account.code)).reduce((t, x) => t + x.amount, 0);
  // Scrap ki apni keemat bhi COGS mein jaati hai: use scrap ki kamai se hi ghatao.
  const cogs = accByCode(db, "5002")?.id, scrapStock = accByCode(db, "1204")?.id;
  const scrapCost = r2((db.vouchers ?? []).filter((v) => v.status !== "Draft" && v.source !== "GradeReturnCOGS" && v.date.startsWith(month) && v.lines.some((l) => l.accountId === cogs))
    .flatMap((v) => v.lines).filter((l) => l.accountId === scrapStock).reduce((t, l) => t + l.credit - l.debit, 0));
  // Jo kaam ho gaya par bill nahi aaya. Bahar ke kaam ka bill chalte mahine mein hi chadhega.
  const pool = monthPool(db, month), due = new Map<string, number>([["5005", pool.powerDue], ["5004", pool.wageDue]]);
  if (today.startsWith(month)) for (const w of unbilledWork(db)) due.set(w.account, (due.get(w.account) ?? 0) + w.expected);
  const costs = HEADS.map(([label, codes], i): MonthLine => {
    const amount = codes.reduce((t, c) => { const v = left.get(c) ?? 0; left.delete(c); return t + v; }, 0) - (i === 0 ? scrapCost : 0);
    const later = r2(codes.reduce((t, c) => t + (due.get(c) ?? 0), 0));
    return { label, amount: r2(amount + later), due: later };
  });
  costs.push({ label: "Other costs", amount: r2([...left.values()].reduce((t, v) => t + v, 0)), due: 0 });
  const sales = r2(income(["4001", "4005", "4002"])), scrap = r2(income(["4003"]) - scrapCost);
  const rest = r2(pl.totalIncome - sales - income(["4003"])), dueAll = r2(costs.reduce((t, c) => t + c.due, 0));
  return {
    sales, other: ([["Scrap sold, above its stock value", scrap], ["Other income", rest]] as [string, number][]).filter(([, v]) => Math.abs(v) >= 1),
    costs: costs.filter((c) => Math.abs(c.amount) >= 1), booked: pl.netProfit, due: dueAll, profit: r2(pl.netProfit - dueAll),
    waiting: (db.vouchers ?? []).filter((v) => v.status === "Draft" && v.date.startsWith(month)).length,
  };
}
export function profitMonths(db: DB): string[] {
  const set = new Set((db.vouchers ?? []).filter((v) => ["Sales Invoice", "Purchase Invoice"].includes(v.type)).map((v) => v.date.slice(0, 7)));
  return [...set].sort().reverse();
}
