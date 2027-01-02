import type { DB, ForgingOp, SalesOrder, SalesOrderLine } from "./types.ts";
import { isOpenPO, todayISO } from "./types.ts";
import { orderLineFor } from "./billing.ts";
import { gradeStockOf, itemStockOf } from "./forging.ts";
import { addOp, dieStatus, opsOf } from "./forging-modules.ts";
import { dataOf, goodOf, isRunning, isStopped, jobByNumber, jobCards, planOf, recipeFor, stageOf, type JobData, type PlanData } from "./job-card.ts";
import { deliveriesOf, isOpenOrder, lineKey, type Part } from "./sales.ts";
import { diesFor, machineNames, openStop } from "./shop-floor.ts";

/**
 * Planning: kis grahak ko kab kitna (delivery), kaunsi machine par kab kya
 * (machine plan), aur uske liye steel kitna kam hai.
 *
 * Yahan koi tareekh haath se nahi likhi jaati. Manager sirf machine, ek din ke
 * piece aur line mein jagah batata hai; baaki sab job card, stock, khareed aur
 * pichhle kaam se nikalta hai, isliye kaam aage badhte hi plan khud badalta hai.
 */
const DAY = 86400000;
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const gap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v));
const later = (a: string, b: string) => (a > b ? a : b);
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/* ---------------- Chhutti ka din ---------------- */

const calendar = (db: DB) => opsOf(db, "MachinePlan").find((o) => o.status === "Calendar");
/** 0 = Sunday. null = har din kaam. */
export const dayOff = (db: DB): number | null => { const c = calendar(db); return c ? (c.data.off as number | null) : 0; };
export function setDayOff(db: DB, off: number | null, by?: string) {
  const c = calendar(db);
  if (c) c.data = { off };
  else addOp(db, { prefix: "PLAN", kind: "MachinePlan", date: todayISO(), status: "Calendar", qty: 0, qty2: 0, weightKg: 0, amount: 0, rate: 0, data: { off }, note: "Weekly day off", createdBy: by });
}
const works = (d: string, off: number | null) => new Date(Date.parse(d)).getUTCDay() !== off;
/** n kaam ke din baad ki tareekh (0 = isi din, chhutti ho to agla din). */
export function workDay(from: string, n: number, off: number | null): string {
  let d = from;
  while (!works(d, off)) d = addDays(d, 1);
  for (let i = 0; i < n; i++) do d = addDays(d, 1); while (!works(d, off));
  return d;
}
function workDaysUntil(from: string, to: string, off: number | null) {
  let n = 0;
  for (let d = workDay(from, 0, off); d < to; d = workDay(addDays(d, 1), 0, off)) n++;
  return n;
}

/* ---------------- Machine plan ---------------- */

/** Forging se pehle wala job: isi ki jagah machine par banti hai. */
export const beforeForging = (op: ForgingOp) => isRunning(op) && ["mat", "cut", "forge"].includes(stageOf(dataOf(op)));
const toForge = (op: ForgingOp) => dataOf(op).cut?.pcs ?? op.qty;
const loggedOn = (d: JobData, head: string) => d.log?.find((l) => l.head.startsWith(head))?.date;
/** Forging se dispatch tak aam taur par kitne din: isi item ke pichhle paanch job se. */
export function daysAfterForging(db: DB, itemId: string | undefined, needHt: boolean) {
  const past = jobCards(db).filter((j) => j.itemId === itemId).map(dataOf).filter((d) => d.disp)
    .map((d) => [loggedOn(d, "Forging"), loggedOn(d, "Sent on ")]).filter((x): x is [string, string] => !!x[0] && !!x[1]).slice(0, 5).map(([a, b]) => gap(a, b)).sort((a, b) => a - b);
  return past.length ? { days: past[Math.floor(past.length / 2)], from: past.length } : { days: needHt ? 7 : 3, from: 0 };
}

export interface SteelNeed { itemId: string; forJobs: number; forOrders: number; inStore: number; coming: { qty: number; date: string; doc: string }[]; asked: number; short: number }
/** Har steel: job aur bina job wale order ko kitna chahiye, store mein kitna, raaste mein kitna. */
function steel(db: DB, today: string) {
  const buckets = new Map<string, { date: string; left: number; doc: string }[]>();
  const supply = (id: string) => {
    let b = buckets.get(id);
    if (!b) {
      b = [{ date: today, left: Math.max(0, itemStockOf(db, id)), doc: "" }];
      for (const p of db.pos) if (isOpenPO(p)) for (const l of p.lines) if (l.itemId === id && l.qty > l.receivedQty) {
        // Gate par aa chuka, bas jaanch baaki: kal mil jayega. Baaki supplier ki tareekh par.
        const left = l.qty - l.receivedQty, here = Math.min(left, db.gateEntries.filter((g) => g.poId === p.id && g.status === "Awaiting QC").flatMap((g) => g.lines).filter((x) => x.itemId === id).reduce((t, x) => t + x.qty, 0));
        if (here) b.push({ date: addDays(today, 1), left: here, doc: p.number });
        if (left > here) b.push({ date: later(p.expectedDate, addDays(today, 1)), left: left - here, doc: p.number });
      }
      b.sort((x, y) => x.date.localeCompare(y.date)); buckets.set(id, b);
    }
    return b;
  };
  /** Itna steel kab tak poora hoga, aur kitna hai hi nahi. */
  const take = (id: string, kg: number) => {
    let need = kg, date = today, doc = "";
    for (const b of supply(id)) { if (need <= 0.01) break; const q = Math.min(b.left, need); if (q > 0) { b.left -= q; need -= q; date = b.date; doc = b.doc; } }
    return { date, doc, short: need > 0.01 ? need : 0 };
  };
  return { take, supply };
}
const steelFor = (pcs: number, cutKg: number) => Math.ceil(pcs * cutKg * 1.03);

export interface PlanRow {
  job: ForgingOp; plan?: PlanData; pcs: number; start: string; end: string; ready: string; late: number;
  steel?: { kg: number; date: string; doc: string; short: number }; warn: string[];
}
const sortQueue = (a: PlanRow, b: PlanRow) => a.plan!.pos - b.plan!.pos || a.job.number.localeCompare(b.job.number);
export function machinePlan(db: DB, today = todayISO()) {
  const off = dayOff(db), jobs = jobCards(db).filter(isRunning), open = jobs.filter(beforeForging);
  const S = steel(db, today), byDue = [...open].sort((a, b) => dataOf(a).due.localeCompare(dataOf(b).due) || a.number.localeCompare(b.number));
  const rows = new Map<string, PlanRow>();
  for (const job of byDue) {
    const d = dataOf(job), plan = planOf(db, job.number), pcs = Math.max(0, toForge(job) - (plan?.made ?? 0));
    const row: PlanRow = { job, plan, pcs, start: "", end: "", ready: "", late: 0, warn: [] };
    if (!d.mat) { const kg = steelFor(job.qty, d.cutKg); row.steel = { kg, ...S.take(d.rawItemId, kg) }; }
    rows.set(job.number, row);
  }
  const machines = machineNames(db).map((name) => {
    const list = [...rows.values()].filter((r) => r.plan?.machine === name).sort(sortQueue), stop = openStop(db, name);
    let at = stop ? 1 : 0; // ruki machine par aaj ka din nahi ginte
    for (const r of list) {
      const wait = r.steel && r.steel.date > today ? r.steel.date : "";
      if (wait) at = Math.max(at, workDaysUntil(today, wait, off));
      if (!dataOf(r.job).cut) at = Math.max(at, dataOf(r.job).mat ? 0 : 1); // steel dena aur kaatna baaki
      const days = r.pcs / r.plan!.perDay, done = at + days;
      r.start = workDay(today, Math.floor(at + 1e-9), off); r.end = workDay(today, Math.max(Math.floor(at + 1e-9), Math.ceil(done - 1e-9) - 1), off);
      at = done;
    }
    return { name, stop, list, free: workDay(today, Math.ceil(at - 1e-9), off) };
  });
  const ready = new Map<string, string>();
  for (const r of rows.values()) {
    const d = dataOf(r.job), dies = diesFor(db, r.job.itemId).filter((x) => x.itemId === r.job.itemId);
    if (r.end) { r.ready = addDays(r.end, daysAfterForging(db, r.job.itemId, d.needHt).days); r.late = Math.max(0, gap(d.due, r.ready)); ready.set(r.job.number, r.ready); }
    if (r.steel?.short) r.warn.push(`${Math.round(r.steel.short).toLocaleString("en-IN")} kg steel is short`);
    else if (r.steel && r.steel.date > today) r.warn.push("Waits for steel");
    const hits = Math.max(0, ...dies.map((x) => dieStatus(db, x.dieId!)!.remainingShots));
    if (opsOf(db, "Die").some((x) => x.itemId === r.job.itemId && !/trim/i.test(String(x.data.name ?? "")))) {
      if (!dies.length) r.warn.push("No die is ready"); else if (hits < r.pcs) r.warn.push("Die life will not last");
    }
  }
  for (const job of jobs) if (!beforeForging(job)) {
    const d = dataOf(job), k = stageOf(d);
    if (isStopped(d)) continue;
    const forged = loggedOn(d, "Forging") ?? job.date, soon = addDays(today, k === "disp" ? 0 : 1);
    const back = d.ht && d.ht.back === undefined ? addDays(later(d.ht.due, today), 2) : soon;
    ready.set(job.number, k === "disp" ? today : later(later(addDays(forged, daysAfterForging(db, job.itemId, d.needHt).days), soon), back));
  }
  return { machines, rows, ready, unplanned: byDue.map((j) => rows.get(j.number)!).filter((r) => !r.plan), steel: S };
}

/** Is item ki pichhli forging kis machine par hui, aur pichhle plan mein ek din ke kitne piece the. */
export function planGuess(db: DB, op: ForgingOp) {
  const plans = opsOf(db, "MachinePlan").filter((o) => o.itemId === op.itemId && o.status !== "Calendar").sort((a, b) => b.number.localeCompare(a.number));
  const last = plans[0]?.data as unknown as PlanData | undefined;
  return { machine: jobCards(db).filter((j) => j.itemId === op.itemId).map((j) => dataOf(j).forge?.machine).find(Boolean) ?? last?.machine ?? "", perDay: last?.perDay ?? 0 };
}
const queueOf = (db: DB, machine: string) => jobCards(db).filter(beforeForging).map((j) => opsOf(db, "MachinePlan").find((o) => o.batchNumber === j.number && o.status === "Planned"))
  .filter((o): o is ForgingOp => !!o && o.data.machine === machine).sort((a, b) => Number(a.data.pos) - Number(b.data.pos));
/** place = machine ki line mein kaunsa number (1 = sabse pehle). */
export function savePlan(db: DB, x: { job: string; machine: string; perDay: number; place: number; made?: number; by?: string }): string | void {
  const job = jobByNumber(db, x.job);
  if (!job || !beforeForging(job)) return "This job is not waiting for forging.";
  const machine = machineNames(db).find((m) => m === x.machine);
  if (!machine) return "Choose the machine.";
  if (!Number.isInteger(x.perDay) || x.perDay < 1) return "Enter how many pieces this machine makes in one day.";
  const made = x.made ?? 0;
  if (!Number.isInteger(made) || made < 0 || made > toForge(job)) return "Pieces already forged cannot be more than the job.";
  let op = opsOf(db, "MachinePlan").find((o) => o.batchNumber === job.number);
  const others = queueOf(db, machine).filter((o) => o.batchNumber !== job.number);
  const data = { machine, perDay: x.perDay, pos: 0, ...(made ? { made } : {}) };
  if (op) { op.status = "Planned"; op.data = data; }
  else op = addOp(db, { prefix: "PLAN", kind: "MachinePlan", date: todayISO(), status: "Planned", itemId: job.itemId, batchNumber: job.number, qty: job.qty, qty2: 0, weightKg: 0, amount: 0, rate: 0, data, note: `${job.number} on ${machine}`, createdBy: x.by });
  op.note = `${job.number} on ${machine}`;
  others.splice(Math.max(0, Math.min(others.length, Math.round(x.place) - 1)), 0, op);
  others.forEach((o, i) => { if (o.data.pos !== i + 1) o.data = { ...o.data, pos: i + 1 }; });
}
export function dropPlan(db: DB, job: string): string | void {
  const op = opsOf(db, "MachinePlan").find((o) => o.batchNumber === job && o.status === "Planned");
  if (!op) return "This job is not in the plan.";
  op.status = "Removed";
}
/** Store Keeper ka kaam: lambe lot mein ab tak kitne piece ban chuke. */
export function setMade(db: DB, job: string, made: number): string | void {
  const op = jobByNumber(db, job), plan = opsOf(db, "MachinePlan").find((o) => o.batchNumber === job && o.status === "Planned");
  if (!op || !plan || stageOf(dataOf(op)) !== "forge") return "Enter this after the billets are cut.";
  if (!Number.isInteger(made) || made < 0 || made > toForge(op)) return "Pieces already forged cannot be more than the job.";
  plan.data = { ...plan.data, made };
}
/** Baaki sab job pichhli machine par, due date ke hisaab se. Jinki raftaar pata nahi wo chhod do. */
export function planAll(db: DB, by?: string): { planned: number; left: number } {
  let planned = 0, left = 0;
  for (const r of machinePlan(db).unplanned) {
    const g = planGuess(db, r.job);
    if (!g.perDay || !machineNames(db).includes(g.machine)) { left++; continue; }
    const due = dataOf(r.job).due, queue = queueOf(db, g.machine), before = queue.findIndex((o) => { const j = jobByNumber(db, o.batchNumber!)!; return stageOf(dataOf(j)) !== "forge" && dataOf(j).due > due; });
    if (savePlan(db, { job: r.job.number, machine: g.machine, perDay: g.perDay, place: before < 0 ? queue.length + 1 : before + 1, by })) left++; else planned++;
  }
  return { planned, left };
}

/* ---------------- Delivery ---------------- */

export type DeliveryState = "Ready" | "On time" | "Will be late" | "Late" | "No job" | "Not planned" | "Stopped";
export interface DeliveryRow {
  key: string; order: SalesOrder; line: SalesOrderLine; date: string; qty: number; left: number;
  short: number; ready: string; job: string; state: DeliveryState; days: number;
}
/** Har khule order ki har delivery: maal kahan se aayega aur kab taiyar hoga. */
export function deliveryRows(db: DB, today = todayISO(), plan = machinePlan(db, today)): DeliveryRow[] {
  const good = db.grades?.find((g) => !g.deleted && !g.isRejection)?.id ?? "", running = jobCards(db).filter(isRunning);
  const free = new Map<string, number>();
  const stock = (itemId: string, gradeId = good) => {
    const k = `${itemId}|${gradeId}`;
    if (!free.has(k)) {
      // Pass hue job ka maal stock mein aa chuka hai par wo apne order ka hai. Bahar gaya maal bhi haath mein nahi.
      const held = running.filter((j) => j.itemId === itemId && dataOf(j).qc?.pass).reduce((t, j) => t + (dataOf(j).gradeId === gradeId ? goodOf(dataOf(j), j.qty) : 0), 0);
      const graded = (db.gradeStock ?? []).some((e) => e.itemId === itemId), all = itemStockOf(db, itemId);
      free.set(k, Math.max(0, (graded ? Math.min(gradeStockOf(db, itemId, gradeId).qty, all) : all) - held));
    }
    return { left: free.get(k)!, take: (q: number) => free.set(k, r3(free.get(k)! - q)) };
  };
  const rows: (DeliveryRow & { dates: string[]; stopped: string; waits: string })[] = [];
  for (const order of (db.salesOrders ?? []).filter(isOpenOrder)) for (const line of order.lines) {
    const jobs = running.filter((j) => dataOf(j).orderId === order.id && j.itemId === line.itemId && orderLineFor(order, { itemId: line.itemId, gradeId: dataOf(j).gradeId }) === line)
      .map((j) => ({ no: j.number, left: goodOf(dataOf(j), j.qty), bad: isStopped(dataOf(j)), ready: plan.ready.get(j.number) ?? "" }))
      .sort((a, b) => Number(a.bad) - Number(b.bad) || (a.ready || "9").localeCompare(b.ready || "9"));
    deliveriesOf(db, order, line).filter((p) => p.left > 0).forEach((p, i) => {
      const row = { key: `${order.id}|${lineKey(line)}|${i}`, order, line, date: p.date, qty: p.qty, left: p.left, short: p.left, ready: today, job: "", state: "Ready" as DeliveryState, days: 0, dates: [] as string[], stopped: "", waits: "" };
      for (const j of jobs) {
        const q = Math.min(j.left, row.short);
        if (q <= 0) continue;
        j.left -= q; row.short = r3(row.short - q); row.job ||= j.no;
        if (j.bad) row.stopped ||= j.no; else if (!j.ready) row.waits ||= j.no; else row.dates.push(j.ready);
      }
      rows.push(row);
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.order.number.localeCompare(b.order.number));
  for (const r of rows) if (r.short > 0) { const s = stock(r.line.itemId, r.line.gradeId), q = Math.min(s.left, r.short); if (q > 0) { s.take(q); r.short = r3(r.short - q); } }
  return rows.map(({ dates, stopped, waits, ...r }) => {
    r.ready = r.short || stopped || waits ? "" : dates.reduce(later, today);
    r.job = stopped || waits || r.job;
    r.days = r.date < today ? gap(r.date, today) : r.ready ? Math.max(0, gap(r.date, r.ready)) : 0;
    r.state = r.short ? "No job" : stopped ? "Stopped" : waits ? "Not planned" : r.ready <= today ? "Ready" : r.date < today ? "Late" : r.ready > r.date ? "Will be late" : "On time";
    return r;
  });
}
export const needsWork = (r: DeliveryRow) => !["On time", "Ready"].includes(r.state) || (r.state === "Ready" && r.days > 0);

const lineOf = (order: SalesOrder | undefined, key: string) => order?.lines.find((l) => lineKey(l) === key);
export function partsProblem(line: SalesOrderLine, parts: Part[], whole = true): string {
  if (!parts.length || parts.length > 60) return "Enter at least one delivery, and not more than 60.";
  if (parts.some((p) => !isDay(p.date))) return "Enter the date of every delivery.";
  if (parts.some((p) => !(p.qty > 0) || (whole && !Number.isInteger(p.qty)))) return "Enter the pieces of every delivery.";
  if (new Set(parts.map((p) => p.date)).size !== parts.length) return "Two deliveries have the same date. Put them together.";
  const total = r3(parts.reduce((t, p) => t + p.qty, 0)), diff = r3(line.qty - total), n = Math.abs(diff).toLocaleString("en-IN");
  return diff ? (diff > 0 ? `${n} of the order have no date yet.` : `This is ${n} more than the order.`) : "";
}
const isKg = (db: DB, id: string) => /kg/i.test(db.items.find((i) => i.id === id)?.unit ?? "");
/** Nayi tareekhein. Is line ke chalte job ki due date bhi saath badalti hai, taaki floor ko wahi dikhe. */
export function saveDeliveries(db: DB, orderId: string, key: string, list: Part[], by?: string): string | void {
  const order = db.salesOrders.find((o) => o.id === orderId), line = lineOf(order, key);
  if (!order || !line || !isOpenOrder(order)) return "This order is not open.";
  const parts = list.map((p) => ({ date: p.date, qty: p.qty })).sort((a, b) => a.date.localeCompare(b.date)), bad = partsProblem(line, parts, !isKg(db, line.itemId));
  if (bad) return bad;
  const old = opsOf(db, "Delivery").find((o) => o.data.orderId === orderId && o.data.line === key);
  if (old) old.data = { ...old.data, parts };
  else addOp(db, { prefix: "DS", kind: "Delivery", date: todayISO(), status: "Open", itemId: line.itemId, gradeId: line.gradeId, qty: line.qty, qty2: 0, weightKg: 0, amount: 0, rate: 0, data: { orderId, orderNumber: order.number, line: key, parts }, note: `Delivery dates for ${order.number}`, createdBy: by });
  let covered = line.dispatchedQty;
  const jobs = jobCards(db).filter((j) => isRunning(j) && dataOf(j).orderId === orderId && j.itemId === line.itemId && orderLineFor(order, { itemId: line.itemId, gradeId: dataOf(j).gradeId }) === line).sort((a, b) => a.number.localeCompare(b.number));
  for (const j of jobs) {
    const d = dataOf(j), due = dueAfter(parts, covered);
    covered += goodOf(d, j.qty);
    if (due !== d.due) j.data = { ...d, due, log: [{ date: todayISO(), by: by ?? "", head: "Due date changed", auto: [`Customer wants it by ${due}`] }, ...(d.log ?? [])] } as unknown as Record<string, unknown>;
  }
}
/** Itne piece ka intezaam ho chuka: agle piece kis tareekh ko chahiye. */
export function dueAfter(parts: Part[], covered: number) {
  let sum = 0;
  for (const p of parts) { sum += p.qty; if (sum > covered + 1e-9) return p.date; }
  return parts[parts.length - 1]?.date ?? "";
}
/** Naye job ki due date: jo piece abhi kisi job mein nahi, unki pehli delivery. */
export function jobDue(db: DB, order: SalesOrder, line: SalesOrderLine, free: number) {
  return dueAfter(deliveriesOf(db, order, line), line.qty - free) || order.deliveryDate;
}
/** Barabar hisse: kitni delivery, kitne din ke faasle par. Jo bach jaye wo pehli mein. */
export function splitEvenly(qty: number, first: string, count: number, every: number): Part[] {
  const each = Math.floor(qty / count), extra = r3(qty - each * count);
  return Array.from({ length: count }, (_, i) => ({ date: addDays(first, i * every), qty: r3(each + (i ? 0 : extra)) }));
}

/* ---------------- Steel kitna chahiye ---------------- */

export function steelNeeds(db: DB, today = todayISO()): SteelNeed[] {
  const sum = new Map<string, SteelNeed>();
  const row = (id: string) => {
    if (!sum.has(id)) {
      const all = steel(db, today).supply(id);
      sum.set(id, { itemId: id, forJobs: 0, forOrders: 0, inStore: r3(Math.max(0, itemStockOf(db, id))), coming: all.filter((b) => b.doc && b.left > 0).map((b) => ({ qty: b.left, date: b.date, doc: b.doc })),
        asked: db.prs.filter((p) => p.itemId === id && ["Pending Approval", "Approved"].includes(p.status)).reduce((t, p) => t + p.qty, 0), short: 0 });
    }
    return sum.get(id)!;
  };
  for (const j of jobCards(db)) { const d = dataOf(j); if (isRunning(j) && !d.mat) row(d.rawItemId).forJobs += steelFor(j.qty, d.cutKg); }
  // Order ke jo piece kisi job mein nahi aur taiyar stock mein bhi nahi.
  const short = new Map<string, number>();
  for (const r of deliveryRows(db, today)) if (r.short > 0) short.set(r.line.itemId, (short.get(r.line.itemId) ?? 0) + r.short);
  for (const [itemId, pcs] of short) { const q = recipeFor(db, itemId); if (q.rawItemId && q.cutKg) row(q.rawItemId).forOrders += steelFor(pcs, q.cutKg); }
  for (const s of sum.values()) s.short = Math.max(0, Math.ceil(s.forJobs + s.forOrders - s.inStore - s.coming.reduce((t, c) => t + c.qty, 0) - s.asked));
  return [...sum.values()].sort((a, b) => b.short - a.short || b.forJobs + b.forOrders - a.forJobs - a.forOrders);
}

/* ---------------- Server ki jaanch ---------------- */

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strip = (o: ForgingOp, ...keys: string[]) => Object.entries({ ...o, createdBy: "", data: { ...o.data } }).filter(([k, v]) => v !== undefined && !keys.includes(k)).map(([k, v]) =>
  [k, k === "data" ? Object.entries(v as object).filter(([x, y]) => y !== undefined && !keys.includes(x)).sort(([a], [b]) => (a < b ? -1 : 1)) : v]).sort(([a], [b]) => ((a as string) < (b as string) ? -1 : 1));
export function planningProblem(prev: DB, next: DB, role: string): string | null {
  const old = new Map((prev.forgingOps ?? []).map((o) => [o.id, o]));
  const once = (kind: "Delivery" | "MachinePlan", key: (o: ForgingOp) => string) => { const all = opsOf(next, kind).map(key); return new Set(all).size === all.length; };
  for (const o of opsOf(next, "Delivery")) {
    const b = old.get(o.id);
    if (b && same(strip(b), strip(o))) continue;
    const order = next.salesOrders.find((s) => s.id === o.data.orderId), line = lineOf(order, String(o.data.line)), parts = o.data.parts;
    if (b && (b.data.orderId !== o.data.orderId || b.data.line !== o.data.line)) return `${o.number}: these dates belong to another order.`;
    if (!order || !line || !isOpenOrder(order)) return `${o.number}: the order is not open.`;
    const bad = !Array.isArray(parts) ? "Enter at least one delivery, and not more than 60." : partsProblem(line, parts as Part[], !isKg(next, line.itemId));
    if (bad) return `${order.number}: ${bad}`;
  }
  if (!once("Delivery", (o) => `${o.data.orderId}|${o.data.line}`)) return "This order already has delivery dates. Refresh and try again.";
  for (const o of opsOf(next, "MachinePlan")) {
    const b = old.get(o.id);
    if (b && same(strip(b), strip(o))) continue;
    if (role !== "manager" && !(role === "store_keeper" && b && same(strip(b, "made"), strip(o, "made")))) return "Only the Manager can change the machine plan.";
    if (o.status === "Calendar") { const off = o.data.off; if (off !== null && !(Number.isInteger(off) && Number(off) >= 0 && Number(off) <= 6)) return "Choose the weekly day off."; continue; }
    const job = jobByNumber(prev, o.batchNumber ?? "") ?? jobByNumber(next, o.batchNumber ?? ""), d = o.data as unknown as PlanData, made = d.made ?? 0;
    if (!job || b && b.batchNumber !== o.batchNumber || o.itemId !== job.itemId) return `${o.number}: job card not found.`;
    if (!["Planned", "Removed"].includes(o.status ?? "") || !machineNames(next).includes(d.machine)) return `${o.number}: choose the machine.`;
    if (!Number.isInteger(d.perDay) || d.perDay < 1 || !(d.pos >= 0)) return `${o.number}: enter how many pieces this machine makes in one day.`;
    if (!Number.isInteger(made) || made < 0 || made > toForge(job)) return `${o.number}: pieces already forged cannot be more than the job.`;
    if (!beforeForging(job)) return `${o.number}: ${job.number} is already forged.`;
  }
  if (!once("MachinePlan", (o) => (o.status === "Calendar" ? "calendar" : o.batchNumber ?? ""))) return "This job is already in the plan. Refresh and try again.";
  return null;
}
