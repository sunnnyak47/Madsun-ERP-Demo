import type { DB, ForgingOp } from "./types.ts";

/**
 * Heat ka hisaab aur fail lot ki rok — ek hi jagah, taaki screen, forging
 * entry aur server teeno wahi niyam chalayen.
 *
 * Test do tarah ka: lot ka (batchNumber ke saath) sirf us lot par lagta
 * hai; sirf heat ka (batchNumber khaali) us heat ke poore maal par.
 * Hamesha aakhri test maana jata hai — dobara pass hua to rok hat jati hai.
 */
const r3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;
const up = (s?: string) => (s ?? "").trim().toUpperCase();
const seq = (o: ForgingOp) => Number(/(\d+)$/.exec(o.number)?.[1] ?? 0);
const ops = (db: DB, kind: ForgingOp["kind"]) => (db.forgingOps ?? []).filter((o) => o.kind === kind);

/** Job card par loss ki limit (%). Is se zyada ho to wajah likhni padegi. Factory se pakka karke badlein. */
export const LIMITS = { sawPct: 1.5, burnPct: 3, weighPct: 0.5 };

/* ---------- Heat ---------- */

export const heatLots = (db: DB, heat: string, itemId?: string) =>
  ops(db, "HeatLot").filter((o) => up(o.heatNumber) === up(heat) && (!itemId || o.itemId === itemId));

/** Heat ka bacha loha: aaya − batch − cutting − job card. */
export function heatBalance(db: DB, heat: string, itemId: string): number {
  const h = up(heat);
  if (!h) return 0;
  let kg = heatLots(db, h, itemId).reduce((s, o) => s + o.weightKg, 0);
  for (const b of db.forgingBatches ?? [])
    if (!b.jobCard && b.rawItemId === itemId && up(b.heatNumber) === h) kg -= b.issueKg;
  for (const c of ops(db, "BilletCutting"))
    if (up(c.heatNumber) === h && c.data.barItemId === itemId)
      kg -= c.weightKg + Number(c.data.remnantKg ?? 0) + Number(c.data.cuttingLossKg ?? 0);
  for (const j of ops(db, "JobCard")) {
    const mat = j.data.mat as { heat: string; kg: number } | undefined;
    const back = (j.data.cut as { back?: number } | undefined)?.back ?? 0;
    if (mat && j.data.rawItemId === itemId && up(mat.heat) === h && j.data.closed !== "Cancelled") kg -= mat.kg - back;
  }
  return r3(kg);
}
export function heatProblem(db: DB, heat: string | undefined, itemId: string, kg: number): string {
  const h = up(heat);
  if (!h) return "";
  if (!heatLots(db, h, itemId).length)
    return `Heat ${h} is not registered for this steel. Add the heat first, then use it.`;
  const left = heatBalance(db, h, itemId);
  return kg > left + 0.01 ? `Heat ${h} has only ${Math.max(0, left)} kg left, ${kg} kg is needed.` : "";
}
export const heatsFor = (db: DB, itemId: string) =>
  [...new Set(heatLots0(db, itemId).map((o) => up(o.heatNumber)))].map((heat) => ({
    heat, balance: heatBalance(db, heat, itemId),
    certificate: String(heatLots(db, heat, itemId).find((o) => o.data.millCertificate)?.data.millCertificate ?? ""),
    fail: heatOnlyFail(db, heat),
  }));
const heatLots0 = (db: DB, itemId: string) => ops(db, "HeatLot").filter((o) => o.itemId === itemId);

/* ---------- Fail lot ---------- */

const latest = (list: ForgingOp[]) =>
  list.reduce<ForgingOp | undefined>((a, b) => (!a || seq(b) > seq(a) ? b : a), undefined);
const tests = (db: DB) => ops(db, "HardnessTest");
export const testPasses = (t: ForgingOp) =>
  t.qty >= Number(t.data.minLimit) && Number(t.data.high ?? t.qty) <= Number(t.data.maxLimit) &&
  t.qty <= Number(t.data.high ?? t.qty) && t.data.mpiResult !== "Fail" && t.data.size !== "Not OK";

export const latestLotTest = (db: DB, lot: string) => latest(tests(db).filter((t) => t.batchNumber === lot));
/** Lot ka aakhri test fail hai to wo test, warna undefined. */
export const lotFail = (db: DB, lot?: string) => {
  const t = lot ? latestLotTest(db, lot) : undefined;
  return t?.status === "Fail" ? t : undefined;
};
export const heatOnlyFail = (db: DB, heat?: string) => {
  const t = heat ? latest(tests(db).filter((x) => !x.batchNumber && up(x.heatNumber) === up(heat))) : undefined;
  return t?.status === "Fail" ? t : undefined;
};
const rejectedCards = (db: DB) => new Set(ops(db, "JobCard").filter((j) => j.data.closed === "Rejected").map((j) => j.number));
/** Abhi kaun se test fail pade hain (dobara pass ya reject ho chuke lot nahi). */
export function openFails(db: DB): ForgingOp[] {
  const done = rejectedCards(db);
  const lots = new Set(tests(db).map((t) => t.batchNumber).filter(Boolean) as string[]);
  const heats = new Set(tests(db).filter((t) => !t.batchNumber && t.heatNumber).map((t) => up(t.heatNumber)));
  return [
    ...[...lots].filter((l) => !done.has(l)).map((l) => lotFail(db, l)),
    ...[...heats].map((h) => heatOnlyFail(db, h)),
  ].filter((t): t is ForgingOp => !!t);
}

/** Fail lot ke kitne piece stock mein roke hue hain. Neeche grade ya scrap
 *  mein bheja maal ghata diya jata hai. */
export function heldQty(db: DB, itemId: string, gradeId?: string): number {
  const reject = new Set((db.grades ?? []).filter((g) => g.isRejection).map((g) => g.id));
  let held = 0, since = "";
  for (const b of db.forgingBatches ?? []) {
    if (b.outputItemId !== itemId) continue;
    const fail = lotFail(db, b.number) ?? heatOnlyFail(db, b.heatNumber);
    if (!fail) continue;
    held += b.outputs.filter((o) => !reject.has(o.gradeId) && (!gradeId || o.gradeId === gradeId))
      .reduce((s, o) => s + o.qty, 0);
    if (!since || fail.date < since) since = fail.date;
  }
  if (!held) return 0;
  const moved = (db.gradeStock ?? []).filter((e) => e.itemId === itemId && !reject.has(e.gradeId) &&
    (!gradeId || e.gradeId === gradeId) && e.date >= since &&
    (e.type === "Grade Transfer" || e.type === "Scrap Transfer")).reduce((s, e) => s + e.qtyOut - e.qtyIn, 0);
  return Math.max(0, r3(held - moved));
}
/** `after` = bikri ke baad kitna stock bachega. Roka hua maal bachna chahiye. */
export function holdProblem(db: DB, itemId: string, gradeId: string | undefined, after: number): string {
  const held = heldQty(db, itemId, gradeId);
  if (!held || after >= held - 1e-9) return "";
  const name = db.items.find((i) => i.id === itemId)?.name ?? "This item";
  return `${name}: ${held} pieces are stopped because the quality test failed. Only ${Math.max(0, r3(after))} would be left after this sale. Pass a new test, or move the failed pieces to a lower grade or scrap first.`;
}
