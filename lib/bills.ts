import type { Account, DB, ForgingOp, ForgingOpKind, Voucher } from "./types.ts";
import { todayISO } from "./types.ts";
import {
  accByCode, ensureChart, ensurePartyAccount, nextVoucherNumber, purchaseInvoiceLines, r2, validateVoucher,
} from "./accounting.ts";
import { defaultFirmOf } from "./firms.ts";
import { OWN } from "./shop-floor.ts";
import { isInterState, looksLikeGstin, stateCodeOf } from "./gst.ts";

/**
 * Bahar ke bill: job work, bijli, fuel. Kharcha ek hi baar chadhta hai, jab
 * bill aata hai, party ke apne khaate mein, GST ke saath. Roz ki meter/fuel
 * entry aur heat treatment ka challan sirf lagat aur milaan ke liye hain.
 */
export type BillType = "Job work" | "Repairs" | "Electricity" | "Fuel";
export const BILL_TYPES: BillType[] = ["Job work", "Repairs", "Electricity", "Fuel"];
/** Jin bill mein "kis kaam ka hai" tick karna hota hai. */
export const byWork = (type: BillType) => type === "Job work" || type === "Repairs";
/** GST jo aam taur par lagta hai; bill dekh kar badla ja sakta hai. */
export const FUELS: [string, number][] = [["Piped gas (PNG)", 0], ["Diesel", 0], ["Furnace oil", 18], ["LPG", 18], ["Coal", 18], ["Other fuel", 18]];

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const s = (v: unknown) => (typeof v === "string" ? v : "");
const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const ops = (db: DB, kind: ForgingOpKind) => (db.forgingOps ?? []).filter((o) => o.kind === kind);

export const billVoucher = (db: DB, bill: ForgingOp) =>
  (db.vouchers ?? []).find((v) => v.source === "ServiceBill" && v.sourceId === bill.id);
/** Voucher ulta kar diya to bill khula maana jaata hai aur dobara chadh sakta hai. */
export const liveBills = (db: DB) => ops(db, "ServiceBill").filter((b) => {
  const v = billVoucher(db, b);
  return !!v && v.status !== "Reversed";
});
const covers = (b: ForgingOp) => (Array.isArray(b.data.covers) ? b.data.covers as string[] : []);
export const billFor = (db: DB, number: string) => liveBills(db).find((b) => covers(b).includes(number));

const accrual = (db: DB, source: string, id: string) =>
  (db.vouchers ?? []).find((v) => v.source === source && v.sourceId === id && v.status !== "Reversed");

export interface OpenWork {
  number: string; date: string; party: string; what: string; pieces: number; expected: number; type: BillType; account: string;
}
const REPAIRS: ForgingOpKind[] = ["DieResinking", "Breakdown", "Maintenance"];
/** Marammat ka asli kharcha: bill aa gaya to bill, warna tay hui rakam. */
export function workCost(db: DB, op: ForgingOp): number {
  const bill = billFor(db, op.number);
  if (!bill) return op.amount;
  const all = covers(bill).map((c) => (db.forgingOps ?? []).find((o) => o.number === c)?.amount ?? 0), sum = all.reduce((t, v) => t + v, 0);
  return r2(all.length === 1 ? bill.amount : sum > 0 ? bill.amount * op.amount / sum : bill.amount / all.length);
}
/** Wapas aaya hua bahar ka kaam jiska bill abhi nahi chadha. */
export function unbilledWork(db: DB): OpenWork[] {
  const item = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "";
  const rows: OpenWork[] = [];
  for (const o of ops(db, "HeatTreatment")) if (n(o.data.returnedQty) > 0 && !billFor(db, o.number)) rows.push({
    number: o.number, date: o.date, party: s(o.data.partyName), what: `${s(o.data.process) || "Heat treatment"}, ${item(o.itemId)}`,
    pieces: n(o.data.returnedQty), expected: r2(o.amount), type: "Job work", account: "5003",
  });
  for (const o of REPAIRS.flatMap((k) => ops(db, k))) {
    const party = s(o.data.party);
    if (o.status !== "Done" || !party || party === OWN || billFor(db, o.number)) continue;
    rows.push({ number: o.number, date: s(o.data.back) || s(o.data.completedAt) || s(o.data.to).slice(0, 10) || o.date, party, pieces: 0,
      what: o.kind === "DieResinking" ? `Die ${o.dieId}: ${s(o.data.work)}` : `${o.machine}: ${s(o.data.work) || s(o.data.task)}`,
      expected: r2(o.amount), type: "Repairs", account: o.kind === "DieResinking" ? "5010" : "6006" });
  }
  for (const c of db.challans) {
    if (c.purpose !== "Job Work" || c.machiningBillReceived || billFor(db, c.number)) continue;
    const back = db.challanReturns.filter((x) => x.challanId === c.id);
    // Purane tareeke mein wapsi par hi khaate mein chadh gaya tha.
    if (!back.length || back.some((x) => accrual(db, "ChallanReturn", x.id)?.status === "Posted")) continue;
    rows.push({ number: c.number, date: c.date, party: c.partyName, what: c.lines.map((l) => item(l.itemId)).join(", "),
      pieces: back.reduce((t, x) => t + x.lines.reduce((u, l) => u + l.acceptedQty, 0), 0), expected: 0, type: "Job work", account: "5003" });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}
export const samePartyWork = (db: DB, party: string, type: BillType = "Job work") =>
  unbilledWork(db).filter((w) => w.type === type && key(w.party) === key(party));
/** Job work challan jinka bill baaki hai (maal aaya ho ya nahi). */
export const challanBill = (db: DB, c: DB["challans"][0]) => {
  const b = billFor(db, c.number);
  return b ? { number: s(b.data.billNumber), amount: b.amount }
    : c.machiningBillReceived ? { number: c.machiningBillNumber ?? "-", amount: c.machiningBillAmount ?? 0 } : null;
};

/** Us mahine ki meter ya fuel entry ka jod, bill se milane ke liye. */
export function readings(db: DB, type: BillType, month: string) {
  const list = ops(db, type === "Fuel" ? "FuelEntry" : "PowerEntry").filter((o) => o.date.startsWith(month));
  return { count: list.length, units: r2(list.reduce((t, o) => t + o.qty, 0)), amount: r2(list.reduce((t, o) => t + o.amount, 0)), list };
}

function partyAccount(db: DB, type: BillType, name: string, gstin: string): Account {
  const kind = type === "Job work" ? "Job Worker" : "Supplier";
  const found = (db.accounts ?? []).find((a) => a.partyType === kind && !a.deleted && key(a.name) === key(name));
  const master = kind === "Supplier" ? db.suppliers.find((x) => key(x.name) === key(name)) : undefined;
  const acc = found ?? ensurePartyAccount(db, kind, master?.id ?? (kind === "Job Worker" ? "jw-" : "svc-") + key(name), master?.name ?? name.trim(), master?.gst ?? "");
  if (gstin) acc.gstin = gstin;
  return acc;
}
export const knownGstin = (db: DB, type: BillType, name: string) => (name.trim() && (
  (db.accounts ?? []).find((a) => a.partyType === (type === "Job work" ? "Job Worker" : "Supplier") && !a.deleted && key(a.name) === key(name))?.gstin
  ?? db.suppliers.find((x) => key(x.name) === key(name))?.gst)) || "";

export interface BillInput {
  type: BillType; party: string; gstin?: string; billNumber: string; date: string; payBy?: string;
  taxable: number; gstRate: number; tdsRate?: number; covers?: string[]; month?: string; units?: number; fuel?: string;
  /** Jo rate tay tha usse alag bill ho to wajah. */
  why?: string; by?: string;
}
export function saveBill(db: DB, x: BillInput): { bill: ForgingOp; voucher: Voucher } | { error: string } {
  ensureChart(db);
  const job = byWork(x.type), number = x.billNumber.trim().toUpperCase(), gstin = (x.gstin ?? "").trim().toUpperCase();
  const fail = (error: string) => ({ error });
  if (!x.party.trim()) return fail("Enter the party's name.");
  if (!number) return fail("Enter the bill number.");
  if (!/^\d{4}-\d\d-\d\d$/.test(x.date) || x.date > todayISO()) return fail("Enter the bill date. It cannot be in the future.");
  if (!(x.taxable > 0)) return fail("Enter the bill amount before GST.");
  if (!(x.gstRate >= 0 && x.gstRate <= 40)) return fail("The GST rate is not correct.");
  if (gstin && !looksLikeGstin(gstin)) return fail("The GSTIN must have 15 characters.");
  if (x.gstRate > 0 && !gstin && !knownGstin(db, x.type, x.party)) return fail("Enter the party's GSTIN. Without it the GST on this bill cannot be claimed.");
  const clash = liveBills(db).find((b) => key(s(b.data.party)) === key(x.party) && s(b.data.billNumber) === number);
  if (clash) return fail(`Bill ${number} from ${s(clash.data.party)} is already entered (${clash.number}).`);

  const picked = [...new Set(x.covers ?? [])], work = samePartyWork(db, x.party, x.type);
  if (job) {
    if (!picked.length) return fail("Tick the work this bill is for.");
    if (picked.some((c) => !work.some((w) => w.number === c))) return fail("One of these challans is already billed or belongs to another party.");
    if (new Set(work.filter((w) => picked.includes(w.number)).map((w) => w.account)).size > 1)
      return fail("Die work and machine work go to different accounts. Enter them as two bills.");
  } else if (!/^\d{4}-\d\d$/.test(x.month ?? "")) return fail("Choose the month of the bill.");
  const expected = r2(work.filter((w) => picked.includes(w.number)).reduce((t, w) => t + w.expected, 0));
  if (job && overAgreed(expected, x.taxable) && !x.why?.trim()) return fail("The bill is more than the agreed rate. Write the reason to save.");

  // Purane tareeke ki entries: draft hat jaati hain, post ho chuki ko dobara nahi ginte.
  const old = job
    ? picked.flatMap((c) => [accrual(db, "HeatTreatment", c), ...db.challanReturns
      .filter((r) => r.challanId === db.challans.find((d) => d.number === c)?.id).map((r) => accrual(db, "ChallanReturn", r.id))])
    : readings(db, x.type, x.month!).list.map((o) => accrual(db, o.kind, o.number));
  const olds = old.filter((v): v is Voucher => !!v), posted = olds.filter((v) => v.status === "Posted");
  if (!job && posted.length)
    return fail(`${posted.map((v) => v.number).join(", ")} already booked this cost from the daily entries. Reverse them in Vouchers first, then enter the bill.`);
  const drop = new Set(olds.filter((v) => v.status === "Draft").map((v) => v.id));
  db.vouchers = db.vouchers.filter((v) => !drop.has(v.id));

  const party = partyAccount(db, x.type, x.party, gstin), firm = defaultFirmOf(db);
  const lines = purchaseInvoiceLines(db, party, x.taxable, x.gstRate,
    isInterState(party.gstin, stateCodeOf(firm.gstin, firm.stateCode) || "03"),
    { account: job ? work.find((w) => picked.includes(w.number))!.account : "5005", tdsRate: job ? x.tdsRate : 0 });
  const payable = accByCode(db, "2401")!.id;
  const booked = r2(posted.flatMap((v) => v.lines).filter((l) => l.accountId === payable).reduce((t, l) => t + l.credit - l.debit, 0));
  if (booked > 0) { // bhejte waqt chadhi rakam pehle 2401 se saaf, bacha hua kharcha
    const rest = r2(lines[0].debit - booked), first = lines.shift()!;
    if (rest) lines.unshift({ ...first, debit: Math.max(0, rest), credit: Math.max(0, -rest) });
    lines.unshift({ accountId: payable, debit: booked, credit: 0, note: "Booked earlier" });
  }
  db.counters.BILL = (db.counters.BILL || 0) + 1;
  const id = "fop-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const what = job ? `${x.type === "Repairs" ? "repair" : "job work"} ${picked.join(", ")}` : `${x.type === "Fuel" ? x.fuel || "fuel" : "electricity"} ${x.month}`;
  const bill: ForgingOp = {
    id, kind: "ServiceBill", number: `BILL-${String(db.counters.BILL).padStart(3, "0")}`, date: x.date,
    qty: x.units && x.units > 0 ? x.units : 0, qty2: 0, weightKg: 0, amount: r2(x.taxable), rate: 0,
    data: {
      type: x.type, party: party.name, billNumber: number, gstRate: x.gstRate, covers: picked,
      ...(job ? { expected } : { month: x.month, fuel: x.type === "Fuel" ? x.fuel ?? "" : "" }), ...(x.why?.trim() ? { why: x.why.trim() } : {}),
    },
    note: `${party.name} bill ${number}: ${what}`, createdBy: x.by,
  };
  const voucher: Voucher = {
    id: "vch-" + id.slice(4), number: nextVoucherNumber(db, "Purchase Invoice"), type: "Purchase Invoice", date: x.date,
    partyAccountId: party.id, narration: bill.note, lines, status: "Posted", source: "ServiceBill", sourceId: id,
    dueDate: x.payBy || new Date(Date.parse(x.date) + (party.creditDays ?? 30) * 86400000).toISOString().slice(0, 10),
    tdsRate: (job && x.tdsRate) || undefined, tdsAmount: job && x.tdsRate ? r2(x.taxable * x.tdsRate / 100) : undefined,
    createdBy: x.by, postedBy: x.by,
  };
  const problem = validateVoucher(db, voucher);
  if (problem) return fail(problem);
  db.forgingOps.unshift(bill); db.vouchers.unshift(voucher);
  return { bill, voucher };
}
/** Tay rate se 1 rupaye se zyada upar. */
export const overAgreed = (expected: number, taxable: number) => expected > 0 && taxable > expected + 1;

/** Server: bill sirf Manager ka, ek baar, aur voucher ke saath. */
export function billProblem(prev: DB, next: DB, role: string): string | null {
  const old = new Map(ops(prev, "ServiceBill").map((b) => [b.id, b]));
  const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
  for (const b of ops(next, "ServiceBill")) {
    const before = old.get(b.id);
    if (before) {
      if (stable(before) !== stable(b)) return `${b.number}: a saved bill cannot be changed. Reverse its voucher and enter it again.`;
      continue;
    }
    if (role !== "manager") return "Only the Manager can enter bills.";
    const v = billVoucher(next, b);
    if (!v || v.partyAccountId === undefined) return `${b.number}: the bill has no accounts entry.`;
    const cost = new Set(["5003", "5005", "5010", "6006", "2401"].map((c) => accByCode(next, c)?.id));
    if (Math.abs(v.lines.filter((l) => cost.has(l.accountId)).reduce((t, l) => t + l.debit - l.credit, 0) - b.amount) > 0.01)
      return `${b.number}: the bill amount does not match its accounts entry.`;
  }
  const seen = new Set<string>(), numbers = new Set<string>();
  for (const b of liveBills(next)) {
    const no = `${key(s(b.data.party))}|${s(b.data.billNumber)}`;
    if (numbers.has(no)) return `Bill ${s(b.data.billNumber)} from ${s(b.data.party)} is entered twice.`;
    numbers.add(no);
    for (const c of covers(b)) {
      if (seen.has(c)) return `${c} is billed twice.`;
      seen.add(c);
    }
  }
  return null;
}
