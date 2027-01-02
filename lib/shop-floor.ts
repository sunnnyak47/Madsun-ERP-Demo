import type { DB, ForgingOp } from "./types.ts";
import { fmtDate, demoDayNow, todayISO } from "./types.ts";
import { addOp, dieByCode, dieStatus, opsOf } from "./forging-modules.ts";

/**
 * Die aur machine: kaun chal sakti hai, kaun ruki hai, kitni der ruki rahi.
 *
 * Marammat ka kharcha yahan nahi chadhta. Bahar ki party ka bill aane par
 * Accounts ke Bills mein ek baar chadhta hai (lib/bills.ts).
 */
export const OWN = "Own tool room";
const s = (v: unknown) => (typeof v === "string" ? v : "");
const N = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const key = (v?: string) => (v ?? "").trim().toLowerCase();
const isDay = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v);
const isTime = (v: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) && Number.isFinite(Date.parse(v));
/** Factory ki ghadi (India), "2026-12-30T14:05". */
export const nowLocal = () => demoDayNow() ? `${demoDayNow()}T20:00` :
  new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16);
export const showTime = (t: string) => `${fmtDate(t.slice(0, 10))}, ${t.slice(11, 16)}`;

/* ---------------- Die ---------------- */

export type DieState = "Ready" | "Plan repair" | "Life finished" | "Out for repair" | "Retired";
export const repairsOf = (db: DB, code: string) => opsOf(db, "DieResinking").filter((o) => o.dieId === code);
export const openRepair = (db: DB, code: string) => repairsOf(db, code).find((o) => o.status === "Out");
export function dieState(db: DB, code: string): DieState {
  const d = dieStatus(db, code)!;
  return d.die.status === "Retired" ? "Retired" : openRepair(db, d.die.dieId!) ? "Out for repair"
    : d.remainingShots <= 0 ? "Life finished" : d.usedPct >= 80 ? "Plan repair" : "Ready";
}
/** Ye die abhi hathode par ja sakti hai? Khaali = haan. */
export function dieProblem(db: DB, code: string, itemId?: string): string {
  const die = dieByCode(db, code);
  if (!die) return "This die is not in the die list.";
  if (die.itemId && itemId && die.itemId !== itemId) return `Die ${die.dieId} is for another item.`;
  if (die.status === "Retired") return `Die ${die.dieId} is retired.`;
  const out = openRepair(db, die.dieId!);
  return out ? `Die ${die.dieId} is out for repair with ${s(out.data.party)}.` : "";
}
const isTrimDie = (die: ForgingOp) => /trim/i.test(s(die.data.name));
/** Forging ke liye: trimming die yahan nahi aati. */
export const diesFor = (db: DB, itemId?: string) => opsOf(db, "Die").filter((d) =>
  !isTrimDie(d) && (!d.itemId || d.itemId === itemId) && !dieProblem(db, d.dieId!, itemId))
  .sort((a, b) => Number(!a.itemId) - Number(!b.itemId));
/** Is item ki apni forging die taiyar hai to use chunna zaroori hai. */
export const needsDie = (db: DB, itemId?: string) => diesFor(db, itemId).some((d) => d.itemId === itemId);

export function sendDie(db: DB, x: { code: string; party: string; due: string; cost?: number; by?: string }): string | void {
  const die = dieByCode(db, x.code);
  if (!die) return "Die not found.";
  const bad = dieProblem(db, x.code);
  if (bad) return bad;
  if (!x.party.trim()) return "Enter who repairs the die.";
  if (!isDay(x.due)) return "Enter the date it is due back.";
  if (x.cost !== undefined && !(x.cost >= 0)) return "The agreed cost is not correct.";
  const st = dieStatus(db, x.code)!;
  addOp(db, {
    prefix: "DRES", kind: "DieResinking", date: todayISO(), status: "Out", dieId: die.dieId, qty: st.usedShots, qty2: 0,
    weightKg: 0, amount: x.cost ?? 0, rate: 0, data: { party: x.party.trim(), due: x.due },
    note: `Die ${die.dieId} sent for repair to ${x.party.trim()} after ${N(st.usedShots)} hits`, createdBy: x.by,
  });
}
/** Die wapas: ab tak ke hits purane chakkar mein, life naye sire se. */
export function receiveDie(db: DB, x: { code: string; life?: number; work: string; by?: string }): string | void {
  const die = dieByCode(db, x.code), op = die && openRepair(db, die.dieId!);
  if (!die || !op) return "This die is not out for repair.";
  if (!x.work.trim()) return "Write what was done on the die.";
  const life = x.life ?? die.qty;
  if (!Number.isInteger(life) || life < 1) return "Enter how many hits the die will give now.";
  die.data = { ...die.data, oldShots: Number(die.data.oldShots ?? 0) + die.qty2 };
  die.qty2 = 0; die.qty = life;
  for (const u of opsOf(db, "DieUsage")) if (u.dieId === die.dieId) u.data = { ...u.data, beforeResinking: true };
  op.status = "Done"; op.qty2 = life;
  op.data = { ...op.data, back: todayISO(), work: x.work.trim() };
}
export function retireDie(db: DB, code: string, why: string): string | void {
  const die = dieByCode(db, code);
  if (!die) return "Die not found.";
  const bad = dieProblem(db, code);
  if (bad) return bad;
  if (!why.trim()) return "Write the reason.";
  die.status = "Retired"; die.data = { ...die.data, retiredOn: todayISO(), retireWhy: why.trim() };
}

/* ---------------- Machine ---------------- */

export const openStop = (db: DB, machine?: string) =>
  opsOf(db, "Breakdown").find((o) => o.status === "Stopped" && key(o.machine) === key(machine));
export const machineProblem = (db: DB, machine?: string) => {
  const o = openStop(db, machine);
  return o ? `${o.machine} is stopped: ${s(o.data.reason)}. Use another machine, or mark it running in Dies & Machines.` : "";
};
export const servicesOf = (db: DB, machine?: string) => opsOf(db, "Maintenance").filter((o) =>
  o.status !== "Done" && (machine === undefined || key(o.machine) === key(machine)))
  .sort((a, b) => s(a.data.dueDate).localeCompare(s(b.data.dueDate)));
export function machineNames(db: DB): string[] {
  const seen = new Map<string, string>();
  for (const m of [...(db.machines ?? []), ...[...opsOf(db, "Breakdown"), ...opsOf(db, "Maintenance")].map((o) => o.machine ?? "")])
    if (m.trim() && !seen.has(key(m))) seen.set(key(m), m.trim());
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
export const stopHours = (o: ForgingOp, now = nowLocal()) =>
  Math.max(0, Math.round((Date.parse(s(o.data.to) || now) - Date.parse(s(o.data.from))) / 360000) / 10);
export function machineRow(db: DB, machine: string, now = nowLocal()) {
  const month = now.slice(0, 7), start = `${month}-01T00:00`;
  const stops = opsOf(db, "Breakdown").filter((o) => key(o.machine) === key(machine));
  // Mahine ke pehle se ruki machine ka sirf is mahine wala hissa.
  const hours = stops.reduce((t, o) => {
    const from = s(o.data.from) > start ? s(o.data.from) : start, to = s(o.data.to) || now;
    return t + Math.max(0, Date.parse(to) - Date.parse(from)) / 3600000;
  }, 0);
  return {
    machine, stop: openStop(db, machine), stops, next: servicesOf(db, machine)[0], hours: Math.round(hours * 10) / 10,
    count: stops.filter((o) => (s(o.data.to) || now) >= start).length,
    done: opsOf(db, "Maintenance").filter((o) => o.status === "Done" && key(o.machine) === key(machine)),
  };
}
export function stopMachine(db: DB, x: { machine: string; reason: string; from: string; by?: string }): string | void {
  const machine = machineNames(db).find((m) => key(m) === key(x.machine));
  if (!machine) return "Choose the machine.";
  if (openStop(db, machine)) return `${machine} is already marked as stopped.`;
  if (!x.reason.trim()) return "Write what is wrong.";
  if (!isTime(x.from) || x.from > nowLocal()) return "Enter when it stopped. It cannot be in the future.";
  addOp(db, {
    prefix: "STOP", kind: "Breakdown", date: x.from.slice(0, 10), status: "Stopped", machine, qty: 0, qty2: 0, weightKg: 0,
    amount: 0, rate: 0, data: { reason: x.reason.trim(), from: x.from }, note: `${machine} stopped: ${x.reason.trim()}`, createdBy: x.by,
  });
}
export function startMachine(db: DB, x: { machine: string; to: string; work: string; party: string; cost?: number }): string | void {
  const o = openStop(db, x.machine);
  if (!o) return "This machine is not stopped.";
  if (!isTime(x.to) || x.to > nowLocal() || x.to < s(o.data.from)) return "Enter when it started again. It must be after it stopped, and not in the future.";
  if (!x.work.trim()) return "Write what was repaired.";
  if (x.cost !== undefined && !(x.cost >= 0)) return "The agreed cost is not correct.";
  o.status = "Done"; o.amount = x.cost ?? 0;
  o.data = { ...o.data, to: x.to, work: x.work.trim(), party: x.party.trim() || OWN };
}
export function planService(db: DB, x: { machine: string; task: string; due: string; days?: number; by?: string }): string | void {
  const machine = machineNames(db).find((m) => key(m) === key(x.machine));
  if (!machine) return "Choose the machine.";
  if (!x.task.trim()) return "Write the work to be done.";
  if (!isDay(x.due)) return "Enter the due date.";
  if (x.days !== undefined && (!Number.isInteger(x.days) || x.days < 1)) return "Repeat must be in whole days.";
  if (servicesOf(db, machine).some((o) => key(s(o.data.task)) === key(x.task))) return "This service is already planned for this machine.";
  addOp(db, {
    prefix: "MAINT", kind: "Maintenance", date: todayISO(), status: "Due", machine, qty: 0, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: { task: x.task.trim(), dueDate: x.due, ...(x.days ? { days: x.days } : {}) },
    note: `${machine}: ${x.task.trim()}, due ${x.due}`, createdBy: x.by,
  });
}
/** Service ho gayi: agli apne aap lag jaati hai, aaj se gin kar. */
export function doService(db: DB, x: { id: string; party: string; cost?: number; by?: string }): string | void {
  const o = opsOf(db, "Maintenance").find((m) => m.id === x.id);
  if (!o || o.status === "Done") return "This service is already done.";
  if (x.cost !== undefined && !(x.cost >= 0)) return "The agreed cost is not correct.";
  o.status = "Done"; o.amount = x.cost ?? 0;
  o.data = { ...o.data, completedAt: todayISO(), party: x.party.trim() || OWN };
  const days = Number(o.data.days ?? 0);
  if (days > 0) return planService(db, { machine: o.machine!, task: s(o.data.task), days, by: x.by,
    due: new Date(Date.parse(todayISO()) + days * 86400000).toISOString().slice(0, 10) });
}
export function addMachine(db: DB, name: string): string | void {
  const m = name.trim();
  if (!m || m.length > 60) return "Enter the machine name, up to 60 characters.";
  if (machineNames(db).some((x) => key(x) === key(m))) return `${m} is already in the list.`;
  db.machines = [...(db.machines ?? []), m].sort((a, b) => a.localeCompare(b));
}

/* ---------------- Server ki jaanch ---------------- */

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x);

/** Browser se aaye badlav ko purane data par usi function se dobara karke dekho. */
export function floorProblem(prev: DB, next: DB, role: string): string | null {
  const old = new Map((prev.forgingOps ?? []).map((o) => [o.id, o])), list = next.forgingOps ?? [];
  if (role === "purchase") {
    const mine = (l?: ForgingOp[]) => stable((l ?? []).filter((o) => ["Die", "DieUsage", "DieResinking", "Breakdown", "Maintenance"].includes(o.kind)).sort((a, b) => (a.id < b.id ? -1 : 1)));
    if (mine(prev.forgingOps) !== mine(list)) return "The Store Keeper or Manager makes die and machine entries.";
  }
  const back = new Set<string>(); // is save mein wapas aayi die
  for (const o of list) {
    const b = old.get(o.id);
    if (o.kind === "DieResinking") {
      if (b && b.status !== "Out" && stable({ ...b, createdBy: 0 }) !== stable({ ...o, createdBy: 0 })) return `${o.number}: a finished repair cannot be changed.`;
      if (b && b.status === "Out" && o.status === "Done") {
        if (b.dieId !== o.dieId || b.qty !== o.qty || b.data.party !== o.data.party || !s(o.data.work).trim() || !(o.qty2 > 0)) return `${o.number}: the repair entry is not complete.`;
        back.add(o.dieId!);
      } else if (b ? stable({ ...b, createdBy: 0 }) !== stable({ ...o, createdBy: 0 }) : o.status !== "Out" || !s(o.data.party).trim() || dieProblem(prev, o.dieId ?? "")) return `${o.number}: this die cannot be sent for repair now.`;
    }
    if (o.kind === "Breakdown") {
      const done = o.status === "Done";
      if (b?.status === "Done" ? stable({ ...b, createdBy: 0 }) !== stable({ ...o, createdBy: 0 })
        : b && (b.machine !== o.machine || b.data.from !== o.data.from || b.data.reason !== o.data.reason)) return `${o.number}: a saved breakdown cannot be changed.`;
      if (!b && done || !["Done", "Stopped"].includes(o.status ?? "") || !s(o.data.reason).trim() || !isTime(s(o.data.from))) return `${o.number}: the breakdown entry is not complete.`;
      if (done && b?.status !== "Done" && (!isTime(s(o.data.to)) || s(o.data.to) < s(o.data.from) || !s(o.data.work).trim())) return `${o.number}: write when the machine started and what was repaired.`;
    }
    if (o.kind === "Maintenance" && b?.status === "Done" && stable({ ...b, createdBy: 0 }) !== stable({ ...o, createdBy: 0 })) return `${o.number}: a finished service cannot be changed.`;
  }
  const stopped = list.filter((o) => o.kind === "Breakdown" && o.status === "Stopped").map((o) => key(o.machine));
  if (new Set(stopped).size !== stopped.length) return "This machine is already marked as stopped.";
  const out = list.filter((o) => o.kind === "DieResinking" && o.status === "Out").map((o) => o.dieId);
  if (new Set(out).size !== out.length) return "This die is already out for repair.";
  for (const o of list) {
    const b = old.get(o.id);
    if (o.kind === "Die") {
      if (!b) { if (role !== "manager") return "Only the Manager can add a die."; continue; }
      if (b.dieId !== o.dieId) return `${b.dieId}: the die number cannot be changed.`;
      if (b.status !== o.status && role !== "manager") return "Only the Manager can retire a die.";
      const life = back.has(o.dieId!) && list.find((r) => r.kind === "DieResinking" && r.dieId === o.dieId && old.get(r.id)?.status === "Out")!.qty2;
      if (life ? o.qty !== life || o.qty2 !== 0 || Number(o.data.oldShots ?? 0) !== Number(b.data.oldShots ?? 0) + b.qty2
        : o.qty !== b.qty || o.qty2 !== b.qty2 || Number(o.data.oldShots ?? 0) !== Number(b.data.oldShots ?? 0)) return `${o.dieId}: hits change only when work is done or the die comes back from repair.`;
      if (life && role !== "manager" && life !== b.qty) return "Only the Manager can change the life of a die.";
    }
    if (o.kind === "DieUsage") {
      if (!b) { if (!(o.qty > 0)) return `${o.number}: enter the hits.`; continue; }
      if (b.qty !== o.qty || b.dieId !== o.dieId || b.batchNumber !== o.batchNumber) return `${o.number}: saved die hits cannot be changed.`;
      if (back.has(o.dieId!) ? !o.data.beforeResinking : !!b.data.beforeResinking !== !!o.data.beforeResinking) return `${o.number}: saved die hits cannot be changed.`;
    }
  }
  const known = new Set((prev.forgingBatches ?? []).map((x) => x.id));
  for (const x of next.forgingBatches ?? []) if (!known.has(x.id) && !x.jobCard) {
    const bad = (x.dieId && dieProblem(prev, x.dieId, x.outputItemId)) || machineProblem(prev, x.machine);
    if (bad) return `${x.number}: ${bad}`;
  }
  return null;
}
