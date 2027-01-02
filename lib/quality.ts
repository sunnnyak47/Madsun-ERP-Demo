import type { DB, ForgingOp } from "./types.ts";
import { opsOf, recordHardnessTest } from "./forging-modules.ts";
import { dataOf, firstsOf, goodOf, jobByNumber, jobCards, piecesIn, reworkOpen, secondsOf } from "./job-card.ts";
import { heatLots, heatOnlyFail, latestLotTest } from "./lot-hold.ts";

/** Reject ka hisaab aur customer ko jaane wala test certificate. */
const s = (v: unknown) => (typeof v === "string" ? v : "");
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/* ---------- Rejection ---------- */

export interface Reject { job: string; stage: string; date: string; item: string; reason: string; die: string; machine: string; operator: string; pieces: number; kg: number }
export function rejects(db: DB, since = ""): Reject[] {
  const rows: Reject[] = [];
  for (const j of jobCards(db)) {
    const d = dataOf(j), f = d.forge;
    if (!f || j.date < since) continue;
    const base = { job: j.number, date: j.date, item: db.items.find((i) => i.id === j.itemId)?.name ?? "-", die: f.die || "No die", machine: f.machine, operator: f.operator };
    const add = (stage: string, reason: string, pieces: number) => { if (pieces) rows.push({ ...base, stage, reason, pieces, kg: r3(pieces * d.pieceKg) }); };
    add("Forging", f.rejWhy ?? "Not recorded", f.rej);
    // Rework se theek ho gaya piece reject nahi hai; jo nahi hua wahi gina jata hai.
    if (d.qc?.pass) add("Quality", d.qc.rejWhy ?? "Not recorded", (d.qc.rej ?? 0) + piecesIn(secondsOf(d.qc)));
    if (d.rw) add("Rework", d.rw.rejWhy ?? "Not recorded", d.rw.rej + piecesIn(secondsOf(d.rw)));
    if (d.closed === "Rejected") add("Failed lot", d.qc?.crack === "Crack found" ? "Crack" : d.qc?.size === "Not OK" ? "Wrong size" : "Hardness", goodOf(d, j.qty));
  }
  return rows;
}
/** Quality mein chhaante piece ka kya hua, aur rework ne kitne bachaye. */
export function sortSummary(db: DB, since = "") {
  const t = { rework: 0, saved: 0, open: 0, scrap: 0, seconds: new Map<string, number>() };
  for (const j of jobCards(db)) {
    const d = dataOf(j);
    if (!d.qc?.pass || j.date < since) continue;
    t.rework += d.qc.rew ?? 0; t.saved += d.rw?.good ?? 0; t.open += reworkOpen(d); t.scrap += (d.qc.rej ?? 0) + (d.rw?.rej ?? 0);
    for (const [g, q] of [...secondsOf(d.qc), ...secondsOf(d.rw)]) t.seconds.set(g, (t.seconds.get(g) ?? 0) + q);
  }
  return t;
}
/** Kul kitne bane aur kitne reject: "by" ke hisaab se, sabse kharab upar. */
export function rejectSummary(db: DB, by: "reason" | "die" | "machine" | "operator", since = "") {
  const rows = rejects(db, since), made = new Map<string, number>(), all = { made: 0, pieces: 0 };
  for (const j of jobCards(db)) {
    const f = dataOf(j).forge;
    if (!f || j.date < since) continue;
    all.made += f.good + f.rej;
    const k = by === "die" ? f.die || "No die" : by === "machine" ? f.machine : f.operator;
    if (by !== "reason") made.set(k, (made.get(k) ?? 0) + f.good + f.rej);
  }
  const groups = new Map<string, { name: string; pieces: number; kg: number }>();
  for (const k of made.keys()) groups.set(k, { name: k, pieces: 0, kg: 0 });
  for (const r of rows) {
    all.pieces += r.pieces;
    const g = groups.get(r[by]) ?? { name: r[by], pieces: 0, kg: 0 };
    g.pieces += r.pieces; g.kg = r3(g.kg + r.kg); groups.set(r[by], g);
  }
  return { ...all, list: [...groups.values()].map((g) => {
    const of = by === "reason" ? all.made : made.get(g.name) ?? 0;
    return { ...g, made: of, pct: of ? g.pieces / of * 100 : 0 };
  }).sort((a, b) => b.pct - a.pct) };
}

/* ---------- Bina job card ke lot ya heat ka test ---------- */

/** Pichhla test: limit wahi se aati hai. */
export const lastTest = (db: DB, lot: string, heat: string) => lot ? latestLotTest(db, lot)
  : opsOf(db, "HardnessTest").find((t) => !t.batchNumber && t.heatNumber === heat);
export function saveTest(db: DB, x: {
  lot: string; heat: string; itemId: string; tested: number; low: number; high: number; unit: "HRC" | "BHN"; lo: number; hi: number;
  crack: string; method: string; size: string; tester: string; by?: string;
}): { op: ForgingOp; pass: boolean } | { error: string } {
  const batch = db.forgingBatches?.find((b) => b.number === x.lot);
  if (x.lot && !batch) return { error: "This lot was not found." };
  if (batch?.jobCard) return { error: `Test this lot from job card ${batch.jobCard}.` };
  if (!x.lot && !heatLots(db, x.heat).length) return { error: "Choose the lot or the heat." };
  if (!Number.isInteger(x.tested) || x.tested < 1) return { error: "Enter how many pieces were tested." };
  if (!(x.low > 0) || !(x.high > 0)) return { error: "Enter the lowest and the highest reading." };
  if (!(x.lo > 0) || !(x.hi > x.lo)) return { error: "Enter the hardness limits, lowest and highest." };
  if (!x.crack) return { error: "Choose the result of the crack check." };
  if (!x.size) return { error: "Choose the result of the size check." };
  if (!x.tester.trim()) return { error: "Enter who did the test." };
  return recordHardnessTest(db, {
    itemId: batch?.outputItemId ?? x.itemId, batchNumber: x.lot || undefined, heatNumber: batch?.heatNumber ?? (x.lot ? undefined : x.heat),
    reading: x.low, high: x.high, tested: x.tested, unit: x.unit, minLimit: x.lo, maxLimit: x.hi,
    mpiResult: x.crack === "No crack" ? "Pass" : x.crack === "Crack found" ? "Fail" : "Not Done",
    method: x.crack === "Not checked" ? undefined : x.method, size: x.size, testedBy: x.tester.trim(), createdBy: x.by,
  });
}

/* ---------- Test certificate ---------- */

export const ELEMENTS = ["C", "Mn", "Si", "S", "P", "Cr", "Ni", "Mo"] as const;
export type Chemistry = Partial<Record<(typeof ELEMENTS)[number], number>>;
export function saveChemistry(db: DB, heat: string, itemId: string, x: Record<string, string>): string | void {
  const lots = heatLots(db, heat, itemId), chem: Chemistry = {};
  if (!lots.length) return `Heat ${heat} is not registered for this steel.`;
  for (const e of ELEMENTS) {
    if (!String(x[e] ?? "").trim()) continue;
    const v = Number(x[e]);
    if (!(v >= 0 && v <= 30)) return `${e}: enter the percent from the mill certificate.`;
    chem[e] = v;
  }
  if (chem.C === undefined) return "Enter at least carbon (C) from the mill certificate.";
  for (const l of lots) l.data = { ...l.data, chemistry: chem };
}
export interface Certificate {
  number: string; date: string; customerId?: string; order: string; invoice: string; invoiceDate: string; itemId: string; pieces: number; pieceKg: number;
  heat: string; steelId: string; mill: string; chemistry?: Chemistry; heatTreated: "Yes" | "No" | "";
  unit: string; lo: number; hi: number; low: number; high?: number; tested?: number; crack: string; method: string; size: string; tester: string; test: string;
}
/** `key` = job card, ya bina job card ke batch ka number. Fail ya bina test ke maal ka certificate nahi banta. */
export function certificate(db: DB, key: string): Certificate | { error: string } {
  const job = jobByNumber(db, key), d = job && dataOf(job);
  const batch = (db.forgingBatches ?? []).find((b) => (job ? b.jobCard === key : b.number === key && !b.jobCard));
  if (!job && !batch) return { error: "This lot was not found." };
  if (d && !d.qc) return { error: `${key} is not tested yet.` };
  const t = d ? opsOf(db, "HardnessTest").find((o) => o.number === d.qc!.test) : latestLotTest(db, key);
  if (!t) return { error: `${key} is not tested yet.` };
  if (t.status !== "Pass" || !batch) return { error: `${key} failed test ${t.number}, so it has no certificate.` };
  const heatFail = heatOnlyFail(db, batch.heatNumber);
  if (heatFail) return { error: `Heat ${batch.heatNumber} failed test ${heatFail.number}, so it has no certificate.` };
  const good = new Set((db.grades ?? []).filter((g) => !g.isRejection).map((g) => g.id));
  const dsp = d?.disp && db.dispatches.find((x) => x.number === d.disp!.dsp), order = d && (db.salesOrders ?? []).find((o) => o.id === d.orderId);
  const heat = batch.heatNumber ?? "", lots = heatLots(db, heat, batch.rawItemId), has = (f: string) => lots.find((l) => l.data[f])?.data[f];
  const crack = s(t.data.mpiResult);
  return {
    number: `TC/${key}`, date: dsp ? dsp.date : t.date, customerId: order?.customerId, order: order ? order.customerOrderNumber || order.number : "",
    invoice: dsp?.invoiceNumber ?? "", invoiceDate: dsp?.invoicedDate ?? "", itemId: batch.outputItemId,
    pieces: d?.disp?.qty ?? batch.outputs.filter((o) => good.has(o.gradeId)).reduce((n, o) => n + o.qty, 0),
    pieceKg: d?.pieceKg ?? db.items.find((i) => i.id === batch.outputItemId)?.weightPerPieceKg ?? 0,
    heat, steelId: batch.rawItemId, mill: s(has("millCertificate")), chemistry: has("chemistry") as Chemistry | undefined,
    heatTreated: d ? (d.ht ? "Yes" : "No") : "", unit: s(t.data.unit), lo: Number(t.data.minLimit), hi: Number(t.data.maxLimit), low: t.qty,
    high: t.data.high as number | undefined, tested: t.data.tested as number | undefined,
    crack: crack === "Pass" ? "No crack" : crack === "Fail" ? "Crack found" : "", method: s(t.data.method), size: s(t.data.size) === "Not checked" ? "" : s(t.data.size),
    tester: s(t.data.testedBy), test: t.number,
  };
}
