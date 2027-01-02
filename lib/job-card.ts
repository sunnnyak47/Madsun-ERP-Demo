import type { DB, Dispatch, ForgingOp, SalesOrder, SalesOrderLine } from "./types.ts";
import { fmtDate, inr, todayISO } from "./types.ts";
import { r2 } from "./accounting.ts";
import { orderLineFor } from "./billing.ts";
import {
  applyPacking, ensureGrades, gradeLabel, gradeStockOf, itemStockOf, packingRuleFor,
  postForgingBatch, pushGradeEntry, r3, recordGradeSale,
} from "./forging.ts";
import {
  dieByCode, dieStatus, dieSummary, opsOf, recordDieUsage, recordHardnessTest, recordHeatTreatment,
  recordWeighbridge, returnHeatTreatment, setHeatTreatmentRate,
} from "./forging-modules.ts";
import { heatBalance, heatLots, heatOnlyFail, heatProblem, LIMITS, openFails } from "./lot-hold.ts";
import { applyDispatchToOrder, isOpenOrder } from "./sales.ts";
import { dieProblem, dieState, diesFor, machineProblem, needsDie, openStop, repairsOf, servicesOf, stopHours } from "./shop-floor.ts";

/**
 * Job Card: ek order line ka poora safar, steel se invoice tak.
 *
 * Har stage ka niyam `stageCalc` mein hai. Screen wahi dikhati hai aur server
 * save se pehle wahi dobara chalata hai (`jobCardProblem`), isliye browser se
 * galat entry andar nahi ja sakti. Customer ka naam aur rate card mein kabhi
 * nahi rakhte: Store Keeper bhi card dekhta hai.
 */
export type StageKey = "mat" | "cut" | "forge" | "trim" | "ht" | "qc" | "pack" | "disp";
export const STAGES: [StageKey, string][] = [
  ["mat", "Material"], ["cut", "Cutting"], ["forge", "Forging"], ["trim", "Trimming"],
  ["ht", "Heat treatment"], ["qc", "Quality"], ["pack", "Packing"], ["disp", "Dispatch"],
];
export const stageLabel = (k: StageKey | "done") => STAGES.find(([x]) => x === k)?.[1] ?? "Finished";

export { LIMITS };

/** Reject ki wajah: report isi se banti hai, isliye khula likhna nahi. */
export const REJECT_REASONS = ["Not filled", "Lap or fold", "Crack", "Die shift", "Wrong size", "Overheated", "Scale pits", "Handling dent", "Other"];
export const CRACK_METHODS = ["By eye", "MPI (magnetic)", "Dye test"];
export const SIZE_CHECKS = ["OK", "Not OK", "Not checked"];

/** Seconds ke khaane: "g_<grade id>" = kitne piece. Grade client banata hai, isliye naam pehle se tay nahi. */
type Seconds = { [grade: `g_${string}`]: number | undefined };
type HtEntry = { party: string; due: string; qty: number; op: string; back?: number; why?: string };
export interface JobData {
  orderId: string; orderNumber: string; gradeId: string; due: string;
  rawItemId: string; scrapItemId: string; cutKg: number; pieceKg: number;
  unit: "HRC" | "BHN"; lo: number; hi: number; needHt: boolean;
  mat?: { heat: string; kg: number; cert?: string };
  cut?: { pcs: number; scrap: number; back: number; why?: string };
  forge?: { good: number; rej: number; rejWhy?: string; machine: string; die: string; operator: string; why?: string };
  trim?: { scrap: number; why?: string };
  ht?: HtEntry; htOld?: HtEntry[];
  /** read = sabse kam reading, high = sabse zyada. Purane card mein naye khaane khaali hain.
   *  rej = scrap mein gaye, rew = sudhaar (rework) mein gaye, g_* = B/C mein gaye. */
  qc?: { read: number; high?: number; tested?: number; crack: string; method?: string; size?: string; rej?: number; rew?: number; rejWhy?: string; by: string; pass: boolean; test: string } & Seconds;
  /** Rework se wapas. joined = packing se pehle aaye, isliye isi lot ke saath jayenge. */
  rw?: { good: number; rej: number; rejWhy?: string; by: string; joined?: boolean } & Seconds;
  pack?: { per: number; boxes: number; boxItemId: string; tare: number };
  disp?: { qty: number; vehicle: string; kata: number; km: number; transporter: string; why?: string; dsp: string; inv: string };
  closed?: "Cancelled" | "Rejected" | "Stock"; closeWhy?: string;
  log?: { date: string; by: string; head: string; auto: string[] }[];
}
export type Input = Record<string, string | number | undefined>;
export interface Calc {
  rows: [string, string][]; err: string; warn: string; auto: string[]; needWhy: boolean;
}

const N = (n: number, d = 1) => n.toLocaleString("en-IN", { maximumFractionDigits: d });
const P = (v: number) => `${N(v)} ${v === 1 ? "piece" : "pieces"}`;
export const dataOf = (op: ForgingOp) => op.data as unknown as JobData;
/** Machine plan mein is job ki jagah (lib/planning.ts). */
export interface PlanData { machine: string; perDay: number; pos: number; made?: number }
export const planOf = (db: DB, job: string) => opsOf(db, "MachinePlan").find((o) => o.batchNumber === job && o.status === "Planned")?.data as unknown as PlanData | undefined;
export const jobCards = (db: DB) => opsOf(db, "JobCard");
export const jobByNumber = (db: DB, number: string) => jobCards(db).find((j) => j.number === number);
const itemName = (db: DB, id?: string) => db.items.find((i) => i.id === id)?.name ?? "-";
const isKg = (unit?: string) => /kg/i.test(unit ?? "");

const complete = (d: JobData, k: StageKey): boolean =>
  k === "ht" ? !d.needHt || d.ht?.back !== undefined
    : k === "qc" ? !!d.qc?.pass
    : d[k] !== undefined;
export function stageOf(d: JobData): StageKey | "done" {
  if (d.closed) return "done";
  return STAGES.find(([k]) => !complete(d, k))?.[0] ?? "done";
}
export const isStopped = (d: JobData) => !d.closed && !!d.qc && !d.qc.pass;
export const isRunning = (op: ForgingOp) => stageOf(dataOf(op)) !== "done";
/** Abhi kitne achhe piece hain. */
export const goodOf = (d: JobData, planned: number) => inHand(d, planned) - sortedOut(d) + (d.rw?.joined ? d.rw.good : 0);
/** B/C mein gaye piece: [grade, kitne]. */
export const secondsOf = (x?: object): [string, number][] =>
  Object.entries(x ?? {}).filter(([k, v]) => k.startsWith("g_") && Number(v) > 0).map(([k, v]) => [k.slice(2), Number(v)]);
export const piecesIn = (list: [string, number][]) => list.reduce((s, [, q]) => s + q, 0);
/** Pass hue lot se chhaant kar alag kiye piece: rework, B/C aur scrap. */
export const sortedOut = (d: JobData) => (d.qc?.pass ? (d.qc.rej ?? 0) + (d.qc.rew ?? 0) + piecesIn(secondsOf(d.qc)) : 0);
/** Kitne piece abhi rework mein pade hain. */
export const reworkOpen = (d: JobData) => (d.qc?.pass && !d.rw ? d.qc.rew ?? 0 : 0);
/** Pehli quality ke kul piece, rework ke baad theek hue bhi. */
export const firstsOf = (d: JobData, planned: number) => goodOf(d, planned) + (d.rw && !d.rw.joined ? d.rw.good : 0);
export const secondGrades = (db: DB) => (db.grades ?? []).filter((g) => !g.deleted && g.isRejection);
const inHand = (d: JobData, planned: number) =>
  d.ht?.back ?? d.ht?.qty ?? d.htOld?.[d.htOld.length - 1]?.back ?? d.forge?.good ?? planned;
export const jobStatus = (d: JobData) =>
  d.closed === "Cancelled" ? "Cancelled" : d.closed === "Rejected" ? "Scrapped"
    : d.closed === "Stock" ? "Kept in stock" : isStopped(d) ? "Stopped"
    : d.disp ? "Dispatched" : "Running";
const usedKg = (d: JobData) => r3((d.mat?.kg ?? 0) - (d.cut?.back ?? 0));

/* ---------------- Naya job ---------------- */

/** Khule order ki wo lines jinka maal abhi kisi job mein nahi hai. */
export function openOrderLines(db: DB) {
  const rows: { key: string; order: SalesOrder; line: SalesOrderLine; free: number }[] = [];
  for (const order of (db.salesOrders ?? []).filter(isOpenOrder))
    order.lines.forEach((line, i) => {
      if (isKg(db.items.find((x) => x.id === line.itemId)?.unit)) return;
      const running = jobCards(db).filter((j) => isRunning(j) && dataOf(j).orderId === order.id &&
        j.itemId === line.itemId && orderLineFor(order, { itemId: line.itemId, gradeId: dataOf(j).gradeId }) === line)
        .reduce((s, j) => s + j.qty, 0);
      const free = r3(line.qty - line.dispatchedQty - running);
      if (free > 0) rows.push({ key: `${order.id}|${i}`, order, line, free });
    });
  // Jin piece ka wazan pata hai (forging wale) wo pehle, assembly baad mein.
  const forged = (id: string) => (db.items.find((i) => i.id === id)?.weightPerPieceKg ? 0 : 1);
  return rows.sort((a, b) => forged(a.line.itemId) - forged(b.line.itemId));
}
/** Pichhli baar ke hisaab se pehle se bhara hua: steel, wazan, hardness. */
export function recipeFor(db: DB, itemId: string) {
  const last = jobCards(db).find((j) => j.itemId === itemId);
  const d = last ? dataOf(last) : undefined;
  const bom = db.boms.find((b) => b.itemId === itemId)?.lines
    .find((l) => (l.kind ?? "Raw") !== "Byproduct" && isKg(db.items.find((i) => i.id === l.itemId)?.unit));
  const test = opsOf(db, "HardnessTest").find((t) => t.itemId === itemId);
  // Naya part: quotation mein steel aur wazan pehle hi likha ja chuka hai.
  const q = opsOf(db, "Quotation").find((x) => x.itemId === itemId && x.status === "Won")?.data as { rawItemId: string; cost: { cutKg: number } } | undefined;
  return {
    rawItemId: d?.rawItemId ?? (db.forgingBatches ?? []).find((b) => b.outputItemId === itemId)?.rawItemId ?? bom?.itemId ?? q?.rawItemId ?? "",
    cutKg: d?.cutKg ?? bom?.qtyPerUnit ?? q?.cost.cutKg ?? 0,
    pieceKg: db.items.find((i) => i.id === itemId)?.weightPerPieceKg ?? d?.pieceKg ?? 0,
    unit: d?.unit ?? (test?.data.unit === "BHN" ? "BHN" : "HRC") as "HRC" | "BHN",
    lo: d?.lo ?? Number(test?.data.minLimit ?? 0), hi: d?.hi ?? Number(test?.data.maxLimit ?? 0),
    needHt: d?.needHt ?? true,
  };
}
export const steelItems = (db: DB) => db.items.filter((i) => !i.deleted && isKg(i.unit) && !i.forgingKind);
export const scrapItem = (db: DB) => db.items.find((i) => !i.deleted && i.forgingKind === "Scrap" && isKg(i.unit));

function headProblem(db: DB, itemId: string | undefined, pcs: number, d: JobData): string {
  const item = db.items.find((i) => i.id === itemId), raw = db.items.find((i) => i.id === d.rawItemId);
  if (!item) return "Select an order line.";
  if (!raw || !isKg(raw.unit)) return "Select the steel (an item kept in kg).";
  if (raw.id === item.id) return "The steel and the finished piece cannot be the same item.";
  if (!Number.isInteger(pcs) || pcs < 1) return "Enter how many pieces to make.";
  if (!(d.pieceKg > 0)) return "Enter the finished weight of one piece.";
  if (!(d.cutKg >= d.pieceKg)) return "The billet must weigh at least as much as the finished piece.";
  if (!(d.lo > 0) || !(d.hi > d.lo)) return "Enter the hardness limits, lowest and highest.";
  if (db.items.find((i) => i.id === d.scrapItemId)?.forgingKind !== "Scrap")
    return "Add a scrap item in Items first (unit kg, forging type Scrap). Cutting and trimming scrap goes there.";
  return "";
}
export function createJob(db: DB, x: {
  lineKey: string; pcs: number; due: string; rawItemId: string; cutKg: number; pieceKg: number;
  unit: "HRC" | "BHN"; lo: number; hi: number; needHt: boolean; by?: string;
}): { job: ForgingOp } | { error: string } {
  ensureGrades(db);
  const row = openOrderLines(db).find((r) => r.key === x.lineKey);
  if (!row) return { error: "Select an order line." };
  const grade = row.line.gradeId ?? db.grades.find((g) => !g.deleted && !g.isRejection)?.id ?? "";
  const data: JobData = {
    orderId: row.order.id, orderNumber: row.order.number, gradeId: grade, due: x.due || row.order.deliveryDate,
    rawItemId: x.rawItemId, scrapItemId: scrapItem(db)?.id ?? "", cutKg: r3(x.cutKg), pieceKg: r3(x.pieceKg),
    unit: x.unit, lo: x.lo, hi: x.hi, needHt: x.needHt,
    log: [{ date: todayISO(), by: x.by ?? "", head: "Job card made", auto: [`${P(x.pcs)} for order ${row.order.number}`] }],
  };
  const err = headProblem(db, row.line.itemId, x.pcs, data);
  if (err) return { error: err };
  const item = db.items.find((i) => i.id === row.line.itemId)!;
  if (!item.weightPerPieceKg) item.weightPerPieceKg = data.pieceKg;
  db.counters.JC = (db.counters.JC || 0) + 1;
  const job: ForgingOp = {
    id: "fop-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
    kind: "JobCard", number: `JC-${String(db.counters.JC).padStart(3, "0")}`, date: todayISO(),
    status: "Running", itemId: item.id, qty: x.pcs, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: data as unknown as Record<string, unknown>, note: `${N(x.pcs)} ${item.name} for ${row.order.number}`,
    createdBy: x.by,
  };
  db.forgingOps.unshift(job);
  return { job };
}

/* ---------------- Har stage ka hisaab ---------------- */

/** Sirf wahi pehle se bharo jo gina ya chuna jata hai. Tola aur naapa hua
 *  khaali rehta hai, warna log andaaza hi save kar denge. */
export function stageDefaults(db: DB, op: ForgingOp): Input {
  const d = dataOf(op), k = stageOf(d), good = goodOf(d, op.qty);
  if (k === "mat") {
    const need = Math.ceil(op.qty * d.cutKg * 1.03);
    const lots = [...new Set(opsOf(db, "HeatLot").filter((o) => o.itemId === d.rawItemId).map((o) => o.heatNumber ?? ""))]
      .map((h) => ({ h, left: heatBalance(db, h, d.rawItemId), cert: certOf(db, h, d.rawItemId), bad: heatOnlyFail(db, h) }))
      .filter((l) => l.left > 0 && !l.bad);
    return { heat: (lots.find((l) => l.cert && l.left >= need) ?? lots[0])?.h ?? "", kg: need, cert: "" };
  }
  if (k === "cut") return { pcs: Math.min(op.qty, Math.floor(d.mat!.kg / d.cutKg)), scrap: "", back: 0, why: "" };
  if (k === "forge") {
    const last = jobCards(db).map(dataOf).find((x) => x.forge && x.rawItemId === d.rawItemId)?.forge;
    const die = needsDie(db, op.itemId) ? diesFor(db, op.itemId)[0] : undefined;
    const machine = [planOf(db, op.number)?.machine, last?.machine, ...(db.machines ?? [])].find((m) => m && !openStop(db, m));
    return { good: d.cut!.pcs, rej: 0, rejWhy: "", machine: machine ?? "", die: die?.dieId ?? "", operator: last?.operator ?? "", why: "" };
  }
  if (k === "trim") return { scrap: "", why: "" };
  if (k === "ht") {
    if (d.ht) return { back: d.ht.qty, rate: "", why: "" };
    const last = opsOf(db, "HeatTreatment")[0];
    return { party: String(last?.data.partyName ?? ""), rate: last?.rate || "", due: plusDays(3) };
  }
  if (k === "qc") return { tested: "", read: "", high: "", crack: "", method: "By eye", size: "", rew: 0, ...zeroSeconds(db), rej: 0, rejWhy: "", by: "" };
  if (k === "pack") {
    const rule = packingRuleFor(db, op.itemId!);
    return { per: rule?.piecesPerPack ?? "", boxItemId: rule?.packingItemId ?? "", tare: "" };
  }
  if (k === "disp") return { qty: Math.min(good, pendingOf(db, op)), vehicle: "", kata: "", km: "", transporter: "", why: "" };
  return {};
}
const zeroSeconds = (db: DB): Input => Object.fromEntries(secondGrades(db).map((g) => [`g_${g.id}`, 0]));
export const plusDays = (n: number) => new Date(Date.parse(todayISO()) + n * 86400000).toISOString().slice(0, 10);
export const certOf = (db: DB, heat: string, itemId: string) =>
  String(heatLots(db, heat, itemId).find((o) => o.data.millCertificate)?.data.millCertificate ?? "");
const orderOfJob = (db: DB, d: JobData) => (db.salesOrders ?? []).find((o) => o.id === d.orderId);
const lineOfJob = (db: DB, op: ForgingOp) =>
  orderLineFor(orderOfJob(db, dataOf(op)), { itemId: op.itemId!, gradeId: dataOf(op).gradeId });
const pendingOf = (db: DB, op: ForgingOp) => {
  const l = lineOfJob(db, op);
  return l ? Math.max(0, r3(l.qty - l.dispatchedQty)) : 0;
};

/** Chhaante hue piece ke khaane: galat ho to wajah. Khaali khaana = 0. */
function sortProblem(db: DB, x: Input, fields: string[]): string {
  for (const f of [...fields, ...Object.keys(x).filter((k) => k.startsWith("g_"))]) {
    const v = x[f] === undefined || x[f] === "" ? 0 : Number(x[f]);
    if (!Number.isInteger(v) || v < 0) return "Enter whole pieces, or 0.";
    if (v && f.startsWith("g_") && !secondGrades(db).some((g) => g.id === f.slice(2))) return "Choose a grade that is for rejected pieces.";
  }
  return "";
}
const gradeText = (db: DB, list: [string, number][]) => list.map(([g, q]) => `${P(q)} ${q === 1 ? "goes" : "go"} to ${gradeLabel(db, g)}`);

/** Rework se wapas aaye piece ka hisaab. */
export function reworkCalc(db: DB, op: ForgingOp, x: Input): Calc {
  const d = dataOf(op), open = reworkOpen(d), o: Calc = { rows: [], err: "", warn: "", auto: [], needWhy: false };
  if (!open) return { ...o, err: "No pieces are in rework on this job." };
  const bad = sortProblem(db, x, ["good", "rej"]);
  if (bad) return { ...o, err: bad };
  const good = Number(x.good || 0), rej = Number(x.rej || 0), seconds = secondsOf(x), all = good + rej + piecesIn(seconds), by = String(x.by ?? "").trim();
  o.rows = [["In rework", N(open)], ["Entered", N(all)]];
  if (all !== open) o.err = all < open ? `${P(open - all)} are not accounted for.` : `Only ${P(open)} are in rework.`;
  else if (rej + piecesIn(seconds) && !REJECT_REASONS.includes(String(x.rejWhy ?? ""))) o.err = "Choose why the pieces were rejected.";
  else if (!by) o.err = "Enter who checked the pieces again.";
  if (good) o.auto.push(joins(d) ? `${P(good)} join this lot and go for packing` : `Stock: ${P(good)} are added to good stock`);
  o.auto.push(...gradeText(db, seconds));
  if (rej) o.auto.push(`Stock: ${P(rej)}, ${N(rej * d.pieceKg)} kg goes to scrap`);
  o.auto.push("Accounts: a draft entry closes the value that was in rework");
  return o;
}
const joins = (d: JobData) => !d.pack && !d.closed;
export function saveRework(db: DB, number: string, x: Input, by = ""): string | void {
  const op = jobByNumber(db, number);
  if (!op) return "Job card not found.";
  const d = dataOf(op), c = reworkCalc(db, op, x);
  if (c.err) return c.err;
  const good = Number(x.good || 0), rej = Number(x.rej || 0), seconds = secondsOf(x), into: [string, number][] = [...(good ? [[d.gradeId, good] as [string, number]] : []), ...seconds];
  const kg = (q: number) => r3(q * d.pieceKg);
  push(db, number, op.itemId!, piecesIn(into), 0, `${number} back from rework`);
  push(db, number, d.scrapItemId, kg(rej), 0, `${number} scrapped after rework`);
  for (const [gradeId, qty] of into) pushGradeEntry(db, {
    date: todayISO(), itemId: op.itemId!, gradeId, docNumber: number, type: "Rework", qtyIn: qty, qtyOut: 0,
    weightInKg: kg(qty), weightOutKg: 0, valueRate: 0, note: `${number} back from rework`, createdBy: by,
  });
  const rw = { good, rej, ...Object.fromEntries(seconds.map(([g, q]) => [`g_${g}`, q])), ...(rej + piecesIn(seconds) ? { rejWhy: String(x.rejWhy) } : {}),
    by: String(x.by).trim(), ...(joins(d) ? { joined: true } : {}) };
  commit(op, { ...d, rw }, "Back from rework", c.auto, by);
}

export function stageCalc(db: DB, op: ForgingOp, x: Input): Calc {
  const d = dataOf(op), k = stageOf(d), good = goodOf(d, op.qty);
  const o: Calc = { rows: [], err: "", warn: "", auto: [], needWhy: false };
  const n = (f: string) => {
    const s = x[f], v = Number(s);
    return s === undefined || s === "" || !Number.isFinite(v) || v < 0 ? NaN : v;
  };
  const bad = (...f: string[]) => f.some((q) => Number.isNaN(n(q)));
  const whole = (...f: string[]) => f.every((q) => Number.isInteger(n(q)));
  const text = (f: string) => String(x[f] ?? "").trim();
  const stop = (err: string) => ({ ...o, err });

  if (k === "mat") {
    const heat = text("heat").toUpperCase(), kg = n("kg");
    if (!heat) return stop("Choose the heat number of the steel.");
    if (bad("kg") || !kg) return stop("Enter the steel weight in kg.");
    const left = heatBalance(db, heat, d.rawItemId), stock = itemStockOf(db, d.rawItemId);
    o.rows = [[`Needed for ${P(op.qty)}`, `${N(op.qty * d.cutKg)} kg`],
      [`Heat ${heat} has`, `${N(left)} kg`], ["Steel in store, all heats", `${N(stock)} kg`],
      ["Heat left after this job", `${N(left - kg)} kg`]];
    const fail = heatOnlyFail(db, heat);
    o.err = heatProblem(db, heat, d.rawItemId, kg) ||
      (kg > stock ? `Only ${N(stock)} kg of this steel is in the store.` : "") ||
      (fail ? `Heat ${heat} failed test ${fail.number}, so it cannot be used.` : "") ||
      (!certOf(db, heat, d.rawItemId) && !text("cert") ? `Heat ${heat} has no mill certificate. Enter the certificate number to use it.` : "");
    if (!o.err && kg < op.qty * d.cutKg - 0.01) o.warn = `This is less steel than ${P(op.qty)} need.`;
    o.auto = [`Stock: ${N(kg)} kg steel goes out of the store`, `Heat ${heat} stays with this job up to the invoice`, "Accounts: a draft entry moves the steel into work in progress"];
  }
  if (k === "cut") {
    if (bad("pcs") || !n("pcs") || !whole("pcs")) return stop("Enter how many billets were cut.");
    if (bad("scrap")) return stop("Weigh the end pieces and enter the kg.");
    if (bad("back")) return stop("Enter the good bar returned to the store, or 0.");
    const kg = d.mat!.kg, billets = n("pcs") * d.cutKg, used = kg - n("back"), loss = used - billets - n("scrap"), pct = used > 0 ? loss / used * 100 : 0;
    o.rows = [["Steel given", `${N(kg)} kg`], ["Billets", `${N(billets)} kg`], ["End pieces", `${N(n("scrap"))} kg`],
      ["Good bar returned", `${N(n("back"))} kg`], ["Saw loss", `${N(loss)} kg (${N(pct)}%)`]];
    if (loss < -0.05) o.err = "More came out than went in. Check the pieces and the weights.";
    else if (pct > LIMITS.sawPct) { o.needWhy = true; o.warn = `${N(loss)} kg is missing. Saw loss is normally under ${LIMITS.sawPct}%.`; }
    o.auto = [`Stock: ${N(n("scrap"))} kg end pieces go to scrap`];
    if (n("back")) o.auto.push(`Stock: ${N(n("back"))} kg good bar goes back to the store, same heat`);
  }
  if (k === "forge") {
    if (bad("good", "rej") || !whole("good", "rej")) return stop("Enter good and rejected pieces.");
    const all = n("good") + n("rej"), miss = d.cut!.pcs - all, die = text("die") ? dieStatus(db, text("die")) : null;
    o.rows = [["Billets given", N(d.cut!.pcs)], ["Good + rejected", N(all)], ["Rejection", `${N(all ? n("rej") / all * 100 : 0)}%`]];
    if (die) o.rows.push([`Die ${die.die.dieId}, hits left after this`, N(Math.max(0, die.remainingShots - all))]);
    const blocked = (text("die") && dieProblem(db, text("die"), op.itemId)) || machineProblem(db, text("machine"));
    const late = servicesOf(db, text("machine")).find((m) => String(m.data.dueDate) < todayISO());
    if (blocked) o.err = blocked;
    else if (miss) o.err = miss > 0 ? `${P(miss)} are not accounted for.` : `${N(-miss)} more pieces than billets.`;
    else if (!n("good")) o.err = "There must be at least one good piece.";
    else if (n("rej") && !REJECT_REASONS.includes(text("rejWhy"))) o.err = "Choose why the pieces were rejected.";
    else if (!text("machine")) o.err = "Choose the machine.";
    else if (!text("die") && needsDie(db, op.itemId)) o.err = "Choose the die. Its hits are counted from here.";
    else if (!text("operator")) o.err = "Enter the operator's name.";
    else if (die && die.remainingShots <= 0) { o.needWhy = true; o.warn = `Die ${die.die.dieId} has already finished its life. Send it for repair, or write why it is used again.`; }
    else if (die && die.remainingShots < all) o.warn = `Die ${die.die.dieId} runs out ${N(all - die.remainingShots)} hits before this job ends. Plan its repair.`;
    else if (late) o.warn = `${text("machine")} service is late: ${String(late.data.task)}, due ${fmtDate(String(late.data.dueDate))}.`;
    o.auto = [...(die ? [`Die ${die.die.dieId}: ${N(all)} hits are added`] : []), "Rejected pieces are weighed with the scrap in the next step"];
  }
  if (k === "trim") {
    if (bad("scrap")) return stop("Weigh the scrap and enter the kg.");
    const billets = d.cut!.pcs * d.cutKg, pieces = d.forge!.good * d.pieceKg, loss = billets - pieces - n("scrap"), pct = loss / billets * 100;
    o.rows = [["Billets went in", `${N(billets)} kg`], [`${N(d.forge!.good)} good pieces`, `${N(pieces)} kg`],
      ["Scrap weighed", `${N(n("scrap"))} kg`], ["Burning loss", `${N(loss)} kg (${N(pct)}%)`]];
    if (loss < -0.05) o.err = "More came out than went in. Check the scrap weight.";
    else if (pct > LIMITS.burnPct) { o.needWhy = true; o.warn = `${N(loss)} kg is gone. Above ${LIMITS.burnPct}% needs a reason, and the owner sees it.`; }
    o.auto = [`Stock: ${N(n("scrap"))} kg goes to scrap`];
  }
  if (k === "ht" && !d.ht) {
    if (!text("party")) return stop("Enter who does the heat treatment.");
    if (!/^\d{4}-\d\d-\d\d$/.test(text("due"))) return stop("Enter the date it is due back.");
    if (x.rate !== undefined && x.rate !== "" && bad("rate")) return stop("The rate is not correct.");
    o.rows = [["Pieces to send", N(good)], ["Weight", `${N(good * d.pieceKg)} kg`], ["Due back", fmtDate(text("due"))]];
    if (n("rate")) o.rows.push(["Expected charge", inr(r2(good * d.pieceKg * n("rate")))]);
    o.auto = [`${P(good)} are listed as outside, for the ITC-04 return`, "They are not in sale stock, so nobody can sell them by mistake"];
    if (n("rate")) o.auto.push("This rate is kept, to check the party's bill when it comes");
  }
  if (k === "ht" && d.ht) {
    if (bad("back") || !n("back") || !whole("back")) return stop("Enter how many pieces came back.");
    const short = d.ht.qty - n("back");
    o.rows = [["Sent", N(d.ht.qty)], ["Received", N(n("back"))], ["Short", N(short)]];
    if (short < 0) o.err = `Only ${P(d.ht.qty)} were sent.`;
    else if (short) { o.needWhy = true; o.warn = `${P(short)} are short. Write what happened.`; }
    o.auto = [`${P(n("back"))} are back in the factory`];
  }
  if (k === "qc") {
    if (bad("tested") || !n("tested") || !whole("tested")) return stop("Enter how many pieces were tested.");
    if (n("tested") > good) return stop(`This lot has only ${P(good)}.`);
    if (bad("read") || !n("read")) return stop("Enter the lowest hardness reading.");
    if (bad("high") || !n("high")) return stop("Enter the highest hardness reading.");
    if (n("high") < n("read")) return stop("The highest reading cannot be below the lowest.");
    if (!["No crack", "Crack found"].includes(text("crack"))) return stop("Choose the result of the crack check.");
    if (!CRACK_METHODS.includes(text("method"))) return stop("Choose how cracks were checked.");
    if (!SIZE_CHECKS.includes(text("size"))) return stop("Choose the result of the size check.");
    const wrong = sortProblem(db, x, ["rej", "rew"]);
    if (wrong) return stop(wrong);
    const rej = Number(x.rej || 0), rew = Number(x.rew || 0), seconds = secondsOf(x), out = rej + rew + piecesIn(seconds);
    if (out && !REJECT_REASONS.includes(text("rejWhy"))) return stop("Choose why the pieces were rejected.");
    if (!text("by")) return stop("Enter who did the test.");
    const pass = qcPass(d, x), left = good - out;
    o.rows = [["Hardness must be", `${d.lo} to ${d.hi} ${d.unit}`], ["Readings", `${N(n("read"))} to ${N(n("high"))} ${d.unit}, ${P(n("tested"))}`],
      ["Crack check", `${text("crack")}, ${text("method")}`], ["Size check", text("size")],
      ...(pass ? [["Good pieces", N(Math.max(0, left))] as [string, string], ...(out ? [["Sorted out", N(out)] as [string, string]] : [])] : []), ["Result", pass ? "Pass" : "Fail"]];
    if (pass && left < 0) return { ...o, err: `Only ${P(good)} are in this lot, ${N(out)} are sorted out.` };
    if (pass && left < 1) return { ...o, err: "No good piece is left. Record the test as failed, then scrap the lot." };
    if (!pass && out) return { ...o, err: "This result is a fail, so the whole lot stops and nothing is sorted out. Enter 0 in the sorted-out boxes to save the failed test, or test again after removing the bad pieces." };
    if (!pass) o.warn = "This lot will be stopped. It cannot be packed, sent or billed until a new test passes.";
    o.auto = pass ? [`Stock: ${N(left)} finished pieces are added`, ...gradeText(db, seconds).map((t) => `Stock: ${t}`),
      ...(rew ? [`${P(rew)} wait for rework. They are not in sale stock`] : []), ...(rej ? [`Stock: ${P(rej)} rejected, ${N(rej * d.pieceKg)} kg goes to scrap`] : []), "Accounts: a draft entry moves the job from work in progress to finished goods", "Packing opens for this lot"]
      : ["The lot is stopped", "The owner sees it on Today"];
  }
  if (k === "pack") {
    if (bad("per") || !n("per") || !whole("per")) return stop("Enter pieces in one box.");
    if (bad("tare")) return stop("Enter the weight of one empty box.");
    const boxes = Math.ceil(good / n("per")), box = db.items.find((i) => i.id === text("boxItemId"));
    o.rows = [["Pieces", N(good)], ["Boxes", N(boxes)], ["Net weight", `${N(good * d.pieceKg)} kg`],
      ["Gross weight", `${N(good * d.pieceKg + boxes * n("tare"))} kg`]];
    if (text("boxItemId") && !box) o.err = "Choose the box again.";
    else if (box && itemStockOf(db, box.id) < boxes) o.err = `${N(boxes)} boxes are needed, ${N(itemStockOf(db, box.id))} are in the store.`;
    o.auto = box ? [`Stock: ${N(boxes)} ${box.name} go out of the store`] : ["No box is taken from the store"];
  }
  if (k === "disp") {
    const order = orderOfJob(db, d), line = lineOfJob(db, op), pending = pendingOf(db, op);
    if (!order || !line || !isOpenOrder(order)) return stop(`Order ${d.orderNumber} is not open any more. Keep the pieces in stock to finish this job.`);
    if (bad("qty") || !n("qty") || !whole("qty")) return stop("Enter how many pieces to send.");
    if (n("qty") > good) return stop(`This job has only ${P(good)}.`);
    if (n("qty") > pending) return stop(`Order ${d.orderNumber} needs only ${N(pending)} more pieces.`);
    if (gradeStockOf(db, op.itemId!, d.gradeId).qty < n("qty")) return stop("These pieces are not in stock any more. They were sold or moved from another screen.");
    if (!text("vehicle")) return stop("Enter the vehicle number.");
    if (bad("kata") || !n("kata")) return stop("Enter the weighbridge weight of the goods.");
    if (bad("km")) return stop("Enter the distance in km.");
    const net = n("qty") * d.pieceKg, want = net + Math.ceil(n("qty") / d.pack!.per) * d.pack!.tare;
    const diff = n("kata") - want, pct = Math.abs(diff) / want * 100, value = r2(n("qty") * line.rate);
    o.rows = [["Expected weight", `${N(want)} kg`], ["Weighbridge", `${N(n("kata"))} kg`], ["Difference", `${N(diff)} kg (${N(pct)}%)`],
      ["Order rate", inr(line.rate)], ["Value before GST", inr(value)]];
    if (pct > LIMITS.weighPct) { o.needWhy = true; o.warn = "The weight does not match. You can save with a reason, and the slip is kept."; }
    o.auto = ["Tax invoice is made at the order rate, one time only", "E-way data takes the same vehicle, distance and value",
      `Order ${d.orderNumber}: ${P(n("qty"))} are marked sent`];
    if (good > n("qty")) o.auto.push(`${N(good - n("qty"))} extra pieces stay in stock`);
  }
  if (o.needWhy && !o.err && !text("why")) o.auto = [];
  return o;
}
/** Pass tabhi jab sabse kam aur sabse zyada dono reading limit mein hon. */
const qcPass = (d: JobData, x: Input) => Number(x.read) >= d.lo && Number(x.high ?? x.read) <= d.hi &&
  x.crack === "No crack" && x.size !== "Not OK";
export const whyMissing = (c: Calc, x: Input) => c.needWhy && !String(x.why ?? "").trim();

/* ---------------- Save ---------------- */

const push = (db: DB, card: string, itemId: string, qtyIn: number, qtyOut: number, note: string) => {
  if (qtyIn || qtyOut) db.ledger.push({
    id: "led-" + Math.random().toString(36).slice(2, 10) + db.ledger.length.toString(36), date: todayISO(), itemId,
    docNumber: card, type: "Job Card", qtyIn: r3(qtyIn), qtyOut: r3(qtyOut), note,
  });
};
const reduce = (d: JobData, k: StageKey, entry: unknown): JobData =>
  ({ ...d, [k]: k === "ht" && d.ht ? { ...d.ht, ...(entry as object) } : entry });
const commit = (op: ForgingOp, d: JobData, head: string, auto: string[], by: string) => {
  d.log = [{ date: todayISO(), by, head, auto }, ...(d.log ?? [])];
  op.data = d as unknown as Record<string, unknown>;
  op.status = jobStatus(d); op.qty2 = d.forge ? goodOf(d, op.qty) : 0; op.weightKg = usedKg(d);
};

/** Agla stage save karo. Error aaye to kuch save nahi hota. */
export function saveStage(db: DB, number: string, x: Input, by = ""): string | void {
  const op = jobByNumber(db, number);
  if (!op) return "Job card not found.";
  const d = dataOf(op), k = stageOf(d);
  if (k === "done") return `${number} is already finished.`;
  const c = stageCalc(db, op, x);
  if (c.err) return c.err;
  if (whyMissing(c, x)) return "Write the reason to save.";
  const num = (f: string) => Number(x[f]), text = (f: string) => String(x[f] ?? "").trim();
  const why = c.needWhy ? { why: text("why") } : {};
  const good = goodOf(d, op.qty);
  let entry: unknown, head = `${stageLabel(k)} saved`;

  if (k === "mat") {
    const heat = text("heat").toUpperCase(), cert = certOf(db, heat, d.rawItemId) ? "" : text("cert");
    if (cert) for (const l of heatLots(db, heat, d.rawItemId)) l.data = { ...l.data, millCertificate: cert };
    push(db, number, d.rawItemId, 0, num("kg"), `${number} steel given, heat ${heat}`);
    entry = { heat, kg: r3(num("kg")), ...(cert ? { cert } : {}) };
    head = `${N(num("kg"))} kg steel given`;
  }
  if (k === "cut") {
    push(db, number, d.scrapItemId, num("scrap"), 0, `${number} cutting end pieces`);
    push(db, number, d.rawItemId, num("back"), 0, `${number} good bar returned, heat ${d.mat!.heat}`);
    entry = { pcs: num("pcs"), scrap: r3(num("scrap")), back: r3(num("back")), ...why };
  }
  if (k === "forge") {
    if (text("die")) {
      const r = recordDieUsage(db, { dieCode: text("die"), shots: num("good") + num("rej"), batchNumber: number, createdBy: by });
      if ("error" in r) return r.error;
    }
    entry = { good: num("good"), rej: num("rej"), ...(num("rej") ? { rejWhy: text("rejWhy") } : {}), machine: text("machine"), die: text("die").toUpperCase(), operator: text("operator"), ...why };
  }
  if (k === "trim") {
    push(db, number, d.scrapItemId, num("scrap"), 0, `${number} flash and rejected pieces`);
    entry = { scrap: r3(num("scrap")), ...why };
  }
  if (k === "ht" && !d.ht) {
    const r = recordHeatTreatment(db, {
      partyName: text("party"), itemId: op.itemId!, qty: good, weightKg: r3(good * d.pieceKg), process: "Heat treatment",
      ratePerKg: num("rate") || 0, expectedReturnDate: text("due"), heatNumber: d.mat!.heat, jobCard: number, createdBy: by,
    });
    if ("error" in r) return r.error;
    entry = { party: text("party"), due: text("due"), qty: good, op: r.op.number };
    head = "Sent for heat treatment";
  } else if (k === "ht") {
    const sent = opsOf(db, "HeatTreatment").find((o) => o.number === d.ht!.op);
    if (!sent) return "The heat treatment entry was not found.";
    if (!sent.rate && num("rate") > 0) setHeatTreatmentRate(sent, num("rate"));
    // Jo kam aaye wo bhi challan mein band hone chahiye, warna hamesha bahar dikhenge.
    const r = returnHeatTreatment(db, { opId: sent.id, returnedQty: d.ht!.qty, returnedWeightKg: r3(num("back") * d.pieceKg), rejectedQty: d.ht!.qty - num("back") });
    if ("error" in r) return r.error;
    entry = { back: num("back"), ...why };
    head = "Received from heat treatment";
  }
  if (k === "qc") {
    const r = recordHardnessTest(db, {
      itemId: op.itemId!, batchNumber: number, heatNumber: d.mat!.heat, reading: num("read"), unit: d.unit,
      minLimit: d.lo, maxLimit: d.hi, mpiResult: text("crack") === "No crack" ? "Pass" : "Fail", testedBy: text("by"), createdBy: by,
      high: num("high"), tested: num("tested"), method: text("method"), size: text("size"),
    });
    if ("error" in r) return r.error;
    const rej = num("rej") || 0, rew = num("rew") || 0, seconds = secondsOf(x), out = rej + rew + piecesIn(seconds);
    entry = { tested: num("tested"), read: num("read"), high: num("high"), crack: text("crack"), method: text("method"), size: text("size"),
      rej, ...(rew ? { rew } : {}), ...Object.fromEntries(seconds.map(([g, q]) => [`g_${g}`, q])), ...(out ? { rejWhy: text("rejWhy") } : {}), by: text("by"), pass: r.pass, test: r.op.number };
    head = r.pass ? "Quality passed" : "Quality failed, lot stopped";
    if (r.pass) {
      const scrapKg = r3(d.cut!.scrap + d.trim!.scrap), rejKg = r3(rej * d.pieceKg);
      push(db, number, d.scrapItemId, rejKg, 0, `${number} rejected in quality`);
      const b = postForgingBatch(db, {
        rawItemId: d.rawItemId, issueKg: usedKg(d), outputItemId: op.itemId!,
        outputs: [[d.gradeId, good - out] as [string, number], ...seconds].map(([gradeId, qty]) => ({ gradeId, qty, weightKg: r3(qty * d.pieceKg) })), reworkQty: rew,
        scrapItemId: d.scrapItemId, scrapKg: r3(scrapKg + rejKg), burningLossKg: Math.max(0, r3(usedKg(d) - scrapKg - d.forge!.good * d.pieceKg)),
        confirmVariance: true, machine: d.forge!.machine, operator: d.forge!.operator,
        heatNumber: d.mat!.heat, dieId: d.forge!.die || undefined, jobCard: number, createdBy: by,
      });
      if ("error" in b) return b.error;
    }
  }
  if (k === "pack") {
    const boxes = Math.ceil(good / num("per"));
    if (text("boxItemId")) {
      const r = applyPacking(db, op.itemId!, good, number, todayISO(), { packingItemId: text("boxItemId"), piecesPerPack: num("per") });
      if ("error" in r) return r.error;
    }
    entry = { per: num("per"), boxes, boxItemId: text("boxItemId"), tare: r3(num("tare")) };
  }
  if (k === "disp") {
    const order = orderOfJob(db, d)!, line = lineOfJob(db, op)!, qty = num("qty");
    const gradeId = d.gradeId, rate = line.rate, gstRate = line.gstRate;
    const problem = applyDispatchToOrder(order, [{ itemId: op.itemId!, gradeId, qty }]);
    if (problem) return problem;
    const r = recordGradeSale(db, {
      customerId: order.customerId, itemId: op.itemId!, gradeId, qty, rate, gstRate,
      orderNumber: order.customerOrderNumber || order.number, vehicle: text("vehicle").toUpperCase(), transporter: text("transporter"),
      salesOrderId: order.id, packed: { boxes: Math.ceil(qty / d.pack!.per), packingItemId: d.pack!.boxItemId || undefined },
      heatNumber: d.mat!.heat, weightKg: r3(qty * d.pieceKg), firmId: order.firmId, ewayDistanceKm: num("km") || undefined, createdBy: by,
    });
    if ("error" in r) return r.error;
    const want = r3(qty * d.pieceKg + Math.ceil(qty / d.pack!.per) * d.pack!.tare);
    const w = recordWeighbridge(db, { vehicle: text("vehicle"), grossKg: num("kata"), tareKg: 0, invoiceWeightKg: want, docNumber: r.dispatch.number, tolerancePct: LIMITS.weighPct, createdBy: by });
    if ("error" in w) return w.error;
    entry = { qty, vehicle: text("vehicle").toUpperCase(), kata: num("kata"), km: num("km"), transporter: text("transporter"), ...why, dsp: r.dispatch.number, inv: r.dispatch.invoiceNumber ?? "" };
    head = `Sent on ${text("vehicle").toUpperCase()}, invoice ${r.dispatch.invoiceNumber}`;
  }
  commit(op, reduce(d, k, entry), head + (c.needWhy ? `. Reason: ${text("why")}` : ""), c.auto, by);
}

/** "28 to 31 HRC, no crack" */
export const failText = (q: NonNullable<JobData["qc"]>, unit: string) =>
  `${N(q.read)}${q.high && q.high > q.read ? ` to ${N(q.high)}` : ""} ${unit}, ${q.crack.toLowerCase()}${q.size === "Not OK" ? ", size not OK" : ""}`;

/** Fail hua lot dobara heat treatment ko. Purana chakkar history mein rehta hai. */
export function heatTreatAgain(db: DB, number: string, by = ""): string | void {
  const op = jobByNumber(db, number);
  if (!op) return "Job card not found.";
  const { ht, qc, ...d } = dataOf(op);
  if (!ht || !qc || qc.pass || d.closed) return "Only a failed lot can go for heat treatment again.";
  commit(op, { ...d, htOld: [...(d.htOld ?? []), ht] }, "Heat treatment again", [`Test ${qc.test} failed: ${failText(qc, d.unit)}`], by);
}

/** Kab job band ho sakta hai: khaali = ho sakta hai. */
export function closeProblem(d: JobData, how: NonNullable<JobData["closed"]>): string {
  if (d.closed || d.disp) return "This job is already finished.";
  if (how === "Cancelled") return d.cut ? "Cutting is done, so this job cannot be cancelled." : "";
  if (how === "Rejected") return isStopped(d) ? "" : "Only a failed lot can be scrapped.";
  return d.qc?.pass ? "" : "Pieces go to stock only after quality passes.";
}
export function closeJob(db: DB, number: string, how: NonNullable<JobData["closed"]>, reason: string, by = ""): string | void {
  const op = jobByNumber(db, number);
  if (!op) return "Job card not found.";
  const d = dataOf(op), problem = closeProblem(d, how);
  if (problem) return problem;
  if (!reason.trim()) return "Write the reason.";
  const good = goodOf(d, op.qty), auto: string[] = [];
  if (how === "Cancelled" && d.mat) {
    push(db, number, d.rawItemId, d.mat.kg, 0, `${number} cancelled, steel returned, heat ${d.mat.heat}`);
    auto.push(`Stock: ${N(d.mat.kg)} kg steel is back in the store`, "Accounts: its value leaves work in progress");
  }
  if (how === "Rejected") {
    const kg = r3(good * d.pieceKg);
    push(db, number, d.scrapItemId, kg, 0, `${number} failed lot scrapped`);
    auto.push(`Stock: ${N(kg)} kg goes to scrap`, "Accounts: a draft entry for the loss is made");
  }
  if (how === "Stock") auto.push(`${P(good)} stay in finished stock and can be sold from Dispatch`);
  const head = { Cancelled: "Job cancelled", Rejected: "Failed lot scrapped", Stock: "Pieces kept in stock" }[how];
  commit(op, { ...d, closed: how, closeWhy: reason.trim() }, `${head}. Reason: ${reason.trim()}`, auto, by);
}

/* ---------------- Aaj kya atka hai ---------------- */

export function needsNow(db: DB, today = todayISO()) {
  const rows: { key: string; text: string; action: string; href: string; bad: boolean }[] = [];
  const days = (from: string) => Math.round((Date.parse(today) - Date.parse(from)) / 86400000);
  const running = jobCards(db).filter(isRunning);
  const numbers = new Set(jobCards(db).map((j) => j.number));
  for (const j of running) {
    const d = dataOf(j), href = `/job-cards/${j.number}`, good = P(goodOf(d, j.qty));
    if (isStopped(d)) rows.push({ key: j.number + "q", text: `${j.number} failed quality. ${good} are stopped.`, action: "Open", href, bad: true });
    if (stageOf(d) === "ht" && d.ht && d.ht.due < today)
      rows.push({ key: j.number + "h", text: `${j.number} is ${days(d.ht.due)} days late from heat treatment. ${good} are outside.`, action: "Receive", href, bad: true });
    if (d.due && d.due < today) rows.push({ key: j.number + "d", text: `${j.number} is ${days(d.due)} days late. It is at ${stageLabel(stageOf(d)).toLowerCase()}.`, action: "Open", href, bad: false });
  }
  for (const j of jobCards(db)) {
    const open = reworkOpen(dataOf(j));
    if (open) rows.push({ key: j.number + "r", text: `${j.number}: ${P(open)} ${open === 1 ? "is" : "are"} in rework.`, action: "Receive", href: `/job-cards/${j.number}`, bad: false });
  }
  for (const t of openFails(db)) if (!t.batchNumber || !numbers.has(t.batchNumber)) rows.push({
    key: t.id, text: t.batchNumber ? `Lot ${t.batchNumber} failed test ${t.number}. Its pieces cannot be sold.`
      : `Heat ${t.heatNumber} failed test ${t.number}. Nothing from it can be sold.`, action: "Test again", href: `/quality?${t.batchNumber ? `lot=${t.batchNumber}` : `heat=${encodeURIComponent(t.heatNumber ?? "")}`}`, bad: true });
  for (const m of opsOf(db, "Breakdown").filter((o) => o.status === "Stopped")) rows.push({
    key: m.id, text: `${m.machine} is stopped for ${N(stopHours(m))} hours: ${String(m.data.reason)}.`, action: "See machine", href: `/machines?machine=${encodeURIComponent(m.machine!)}`, bad: true });
  for (const m of servicesOf(db)) if (String(m.data.dueDate) <= today) rows.push({
    key: m.id, text: `${m.machine} service is due: ${String(m.data.task)}.`, action: "See machine", href: `/machines?machine=${encodeURIComponent(m.machine!)}`, bad: false });
  for (const s of dieSummary(db)) {
    const code = s.die.dieId!, state = dieState(db, code), out = repairsOf(db, code).find((o) => o.status === "Out"), href = `/machines?die=${encodeURIComponent(code)}`;
    if (state === "Plan repair" || state === "Life finished") rows.push({
      key: "die" + code, text: state === "Life finished" ? `Die ${code} has finished its life.` : `Die ${code} has ${N(s.remainingShots)} hits left.`, action: "See die", href, bad: state === "Life finished" });
    if (out && String(out.data.due) < today) rows.push({
      key: "die" + code, text: `Die ${code} is ${days(String(out.data.due))} days late from repair at ${String(out.data.party)}.`, action: "See die", href, bad: true });
  }
  return rows.sort((a, b) => Number(b.bad) - Number(a.bad));
}

/** Steel kahan gaya: achha maal, scrap, saw loss, burning, kam aaya. */
export function steelSplit(op: ForgingOp) {
  const d = dataOf(op);
  if (!d.trim) return null;
  const kg = usedKg(d), good = firstsOf(d, op.qty) * d.pieceKg, whole = d.forge!.good * d.pieceKg;
  const billets = d.cut!.pcs * d.cutKg, rejected = ((d.qc?.pass ? d.qc.rej ?? 0 : 0) + (d.rw?.rej ?? 0)) * d.pieceKg;
  const seconds = (d.qc?.pass ? piecesIn(secondsOf(d.qc)) + piecesIn(secondsOf(d.rw)) : 0) * d.pieceKg, rework = reworkOpen(d) * d.pieceKg;
  const parts: [string, number][] = [["Good pieces", good], ["Scrap", d.cut!.scrap + d.trim.scrap],
    ["Saw loss", kg - billets - d.cut!.scrap], ["Burning loss", billets - whole - d.trim.scrap]];
  if (seconds) parts.push(["Second quality", seconds]);
  if (rework) parts.push(["In rework", rework]);
  if (rejected) parts.push(["Rejected in quality", rejected]);
  const short = whole - good - rejected - seconds - rework;
  if (short > 0.001) parts.push(["Short from heat treatment", short]);
  return { kg, parts: parts.map(([name, v]) => ({ name, kg: r3(Math.max(0, v)), pct: r2(Math.max(0, v) / kg * 100) })) };
}

/* ---------------- Server ki jaanch ---------------- */

const stable = (v: unknown): string => Array.isArray(v) ? `[${v.map(stable).join()}]`
  : v && typeof v === "object" ? `{${Object.entries(v).filter(([, x]) => x !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => JSON.stringify(k) + ":" + stable(x)).join()}}`
  : JSON.stringify(v) ?? "null";
const bare = ({ log: _log, ...d }: JobData) => stable(d);

/** Card ke hisaab se stock mein kya hona chahiye tha. */
function movesOf(d: JobData, planned: number, itemId: string) {
  const m = new Map<string, number>();
  const add = (id: string | undefined, q: number) => { if (id && q) m.set(id, r3((m.get(id) ?? 0) + q)); };
  if (d.mat && d.closed !== "Cancelled") add(d.rawItemId, -d.mat.kg);
  add(d.rawItemId, d.cut?.back ?? 0);
  add(d.scrapItemId, (d.cut?.scrap ?? 0) + (d.trim?.scrap ?? 0));
  if (d.qc?.pass) add(d.scrapItemId, r3((d.qc.rej ?? 0) * d.pieceKg));
  if (d.rw) { add(itemId, d.rw.good + piecesIn(secondsOf(d.rw))); add(d.scrapItemId, r3(d.rw.rej * d.pieceKg)); }
  if (d.closed === "Rejected") add(d.scrapItemId, goodOf(d, planned) * d.pieceKg);
  if (d.pack?.boxItemId) add(d.pack.boxItemId, -d.pack.boxes);
  return m;
}

const gradeKey = (list: [string, number][]) => list.filter(([, q]) => q).map(([g, q]) => `${g}:${q}`).sort().join();
/** Badle hue har card par wahi niyam dobara, purane (server wale) data par. */
export function jobCardProblem(prev: DB, next: DB, role: string): string | null {
  const old = new Map(jobCards(prev).map((j) => [j.id, j]));
  for (const op of jobCards(next)) {
    const before = old.get(op.id), d = dataOf(op), no = op.number;
    if (before && stable({ ...before, createdBy: 0 }) === stable({ ...op, createdBy: 0 })) continue;
    if (role === "purchase") return "Purchase role cannot change job cards. Store Keeper or Manager login is needed.";
    if (!before) {
      if (role !== "manager") return "Only the Manager can make a job card.";
      const order = orderOfJob(prev, d);
      if (!order || !isOpenOrder(order) || !lineOfJob(prev, op)) return `${no}: the order is not open.`;
      const err = headProblem(next, op.itemId, op.qty, d);
      if (err) return `${no}: ${err}`;
      if (STAGES.some(([k]) => d[k]) || d.closed || d.htOld) return `${no}: a new job card must start from Material.`;
      if (next.ledger.some((e) => e.docNumber === no)) return `${no}: this number is already used in stock.`;
      continue;
    }
    const a = dataOf(before);
    if (op.itemId !== before.itemId || op.qty !== before.qty || no !== before.number) return `${no}: the item and pieces cannot be changed.`;
    if ((d.log?.length ?? 0) < (a.log?.length ?? 0)) return `${no}: history cannot be removed.`;
    if (bare(a) === bare(d)) { if (op.status !== before.status) return `${no}: the status is set by its stages.`; continue; }
    // Delivery ki tareekh badli: sirf due date, baaki card waisa hi.
    if (d.due !== a.due && bare({ ...a, due: d.due }) === bare(d)) {
      if (role !== "manager" || !/^\d{4}-\d\d-\d\d$/.test(d.due) || op.status !== before.status) return `${no}: only the Manager can change the due date.`;
      continue;
    }
    if (d.rw && !a.rw) {
      const c = reworkCalc(prev, before, d.rw as unknown as Input);
      if (c.err) return `${no}: ${c.err}`;
      if (!!d.rw.joined !== joins(a) || bare({ ...a, rw: d.rw }) !== bare(d)) return `${no}: finished stages cannot be changed.`;
    } else if (d.closed && !a.closed) {
      if (role !== "manager") return `${no}: only the Manager can close a job.`;
      const err = closeProblem(a, d.closed) || (d.closeWhy?.trim() ? "" : "Write the reason.");
      if (err) return `${no}: ${err}`;
      if (bare({ ...a, closed: d.closed, closeWhy: d.closeWhy }) !== bare(d)) return `${no}: finished stages cannot be changed.`;
    } else if (isStopped(a) && !d.qc && !d.ht && a.ht) {
      const { ht, qc: _qc, ...rest } = a;
      if (bare({ ...rest, htOld: [...(a.htOld ?? []), ht] }) !== bare(d)) return `${no}: finished stages cannot be changed.`;
    } else {
      const k = stageOf(a);
      if (k === "done") return `${no}: a finished job cannot be changed.`;
      const entry = d[k] as Input | undefined;
      if (!entry || bare(reduce(a, k, entry)) !== bare(d)) return `${no}: save one stage at a time. Finished stages cannot be changed.`;
      if (k === "disp" && role !== "manager") return `${no}: only the Manager can dispatch.`;
      const c = stageCalc(prev, before, entry);
      if (c.err) return `${no}: ${c.err}`;
      if (whyMissing(c, entry)) return `${no}: write the reason for the loss.`;
      const err = linkProblem(prev, next, op, a, k);
      if (err) return `${no}: ${err}`;
    }
    const want = movesOf(d, op.qty, op.itemId!), got = new Map<string, number>();
    for (const e of next.ledger) if (e.docNumber === no) got.set(e.itemId, r3((got.get(e.itemId) ?? 0) + e.qtyIn - e.qtyOut));
    for (const id of new Set([...want.keys(), ...got.keys()]))
      if (Math.abs((want.get(id) ?? 0) - (got.get(id) ?? 0)) > 0.002) return `${no}: stock of ${itemName(next, id)} does not match the job card.`;
    const made = (next.forgingBatches ?? []).filter((b) => b.jobCard === no);
    if (made.length !== (d.qc?.pass ? 1 : 0)) return `${no}: finished pieces do not match the quality result.`;
    const inGrades = (doc: string) => gradeKey((next.gradeStock ?? []).filter((e) => e.docNumber === doc && e.itemId === op.itemId).map((e) => [e.gradeId, e.qtyIn - e.qtyOut]));
    if (made[0]) {
      const start = inHand(d, op.qty) - sortedOut(d), card = gradeKey([[d.gradeId, start], ...secondsOf(d.qc)]);
      if (gradeKey(made[0].outputs.map((o) => [o.gradeId, o.qty])) !== card || inGrades(made[0].number) !== card) return `${no}: the grades in stock do not match the quality result.`;
    }
    if (inGrades(no) !== gradeKey(d.rw ? [[d.gradeId, d.rw.good], ...secondsOf(d.rw)] : [])) return `${no}: the grades in stock do not match the rework result.`;
    if (op.status !== jobStatus(d)) return `${no}: the status does not match its stages.`;
  }
  // Job card ka test sirf uske Quality stage se: alag se banaya "pass" nahi chalega.
  const known = new Set((prev.forgingOps ?? []).map((o) => o.id));
  for (const t of opsOf(next, "HardnessTest")) if (!known.has(t.id) && t.batchNumber) {
    const j = jobByNumber(next, t.batchNumber);
    if (j && dataOf(j).qc?.test !== t.number) return `${t.batchNumber}: test this lot from its job card.`;
  }
  for (const b of next.forgingBatches ?? []) if (b.jobCard && !jobByNumber(next, b.jobCard)) return `${b.number}: job card ${b.jobCard} not found.`;
  return null;
}
/** Stage ke saath bani doosri entry sach mein bani hai aur wahi maal dikhati hai. */
function linkProblem(prev: DB, next: DB, op: ForgingOp, a: JobData, k: StageKey): string {
  const d = dataOf(op), good = goodOf(a, op.qty);
  const fresh = (kind: ForgingOp["kind"], number?: string) =>
    !(prev.forgingOps ?? []).some((o) => o.number === number) ? opsOf(next, kind).find((o) => o.number === number) : undefined;
  if (k === "forge" && d.forge!.die) {
    const old = new Set((prev.forgingOps ?? []).map((o) => o.id));
    const hits = opsOf(next, "DieUsage").filter((o) => !old.has(o.id) && o.batchNumber === op.number);
    if (hits.length !== 1 || hits[0].dieId !== dieByCode(prev, d.forge!.die)?.dieId || hits[0].qty !== d.forge!.good + d.forge!.rej) return "the die hits do not match.";
  }
  if (k === "ht" && !a.ht) {
    const o = fresh("HeatTreatment", d.ht!.op);
    if (!o || o.qty !== good || d.ht!.qty !== good || o.batchNumber !== op.number) return "the heat treatment entry does not match.";
  }
  if (k === "qc") {
    const t = fresh("HardnessTest", d.qc!.test);
    if (!t || t.batchNumber !== op.number || t.qty !== d.qc!.read || t.status !== (d.qc!.pass ? "Pass" : "Fail") ||
        t.data.minLimit !== a.lo || t.data.maxLimit !== a.hi || t.data.high !== d.qc!.high || t.data.size !== d.qc!.size || d.qc!.pass !== qcPass(a, d.qc as unknown as Input) ||
        (t.data.mpiResult === "Pass") !== (d.qc!.crack === "No crack"))
      return "the quality test does not match.";
    if (d.qc!.pass) {
      const b = (next.forgingBatches ?? []).find((x) => x.jobCard === op.number);
      if (!b || b.outputItemId !== op.itemId || b.rawItemId !== a.rawItemId || b.heatNumber !== a.mat!.heat ||
          b.outputs.reduce((s, o) => s + o.qty, 0) !== good - (d.qc!.rej ?? 0) - (d.qc!.rew ?? 0) || Math.abs(b.issueKg - usedKg(a)) > 0.002)
        return "the finished pieces do not match the job card.";
    }
  }
  if (k === "pack" && d.pack!.boxes !== Math.ceil(good / d.pack!.per)) return "the box count is not correct.";
  if (k === "disp") {
    const s: Dispatch | undefined = prev.dispatches.some((x) => x.number === d.disp!.dsp) ? undefined : next.dispatches.find((x) => x.number === d.disp!.dsp);
    const l = s?.lines[0];
    if (!s || s.lines.length !== 1 || s.salesOrderId !== a.orderId || l?.itemId !== op.itemId || l?.qty !== d.disp!.qty || l?.heatNumber !== a.mat!.heat)
      return "the dispatch does not match the job card.";
  }
  return "";
}

/** Job card par dabbe mein band ho chuka maal jo abhi stock mein hai: bikri par dabba dobara nahi kat-ta. */
export function packedLeft(db: DB, itemId: string, gradeId?: string): number {
  const own = new Set<string>();
  let left = 0;
  for (const j of jobCards(db)) {
    const d = dataOf(j);
    if (d.disp) own.add(d.disp.dsp);
    if (d.pack && j.itemId === itemId && d.gradeId === gradeId && (d.disp || d.closed)) left += goodOf(d, j.qty) - (d.disp?.qty ?? 0);
  }
  for (const x of db.dispatches ?? []) if (!own.has(x.number))
    for (const l of x.lines) if (l.itemId === itemId && l.gradeId === gradeId && !l.packingQty) left -= l.qty;
  return Math.max(0, Math.min(left, gradeId ? gradeStockOf(db, itemId, gradeId).qty : itemStockOf(db, itemId)));
}
