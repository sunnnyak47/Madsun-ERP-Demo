import type { DB, SalesReturn, Voucher, VoucherLine } from "./types.ts";
import { fmtDate, todayISO } from "./types.ts";
import { accByCode, autoPostSweep, ensureChart, ensurePartyAccount, gstSplit, nextVoucherNumber, r2, unitCost, validateVoucher } from "./accounting.ts";
import { dispatchBill } from "./billing.ts";
import { ensureGrades, gradeById, nextNum, pushGradeEntry, pushJournalDraft, pushLedger, r3, secondValue } from "./forging.ts";

/**
 * Customer se wapas aaya maal. Hamesha kisi bhej chuke bill se judta hai: jitna
 * gaya usse zyada wapas nahi, aur credit note usi bill ke rate par. Maal pehle
 * inspection mein rehta hai; stock mein tabhi aata hai jab koi dekh kar tay kare.
 */
const same = (r: SalesReturn, dispatchId: string, l: { itemId: string; gradeId?: string }) =>
  r.dispatchId === dispatchId && r.itemId === l.itemId && (r.gradeId ?? "") === (l.gradeId ?? "");

export function returnableLines(db: DB, customerId = "") {
  return (db.dispatches ?? []).filter((d) => d.invoiced && (!customerId || d.customerId === customerId)).flatMap((d) =>
    d.lines.map((line, i) => ({
      key: `${d.id}|${i}`, dispatch: d, line,
      left: r3(d.lines.filter((l) => l.itemId === line.itemId && (l.gradeId ?? "") === (line.gradeId ?? "")).reduce((s, l) => s + l.qty, 0) -
        (db.salesReturns ?? []).filter((r) => same(r, d.id, line)).reduce((s, r) => s + r.qty, 0)),
    })).filter((x, i, all) => x.left > 0 && all.findIndex((y) => y.line.itemId === x.line.itemId && y.line.gradeId === x.line.gradeId) === i));
}

export function recordReturn(db: DB, x: { key: string; qty: number; serial?: string; reason: string; by?: string; date?: string }):
  { salesReturn: SalesReturn; creditNote: Voucher } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const row = returnableLines(db).find((r) => r.key === x.key), date = x.date ?? todayISO();
  if (!row) return { error: "Choose the invoice and the item that came back." };
  const { dispatch: dsp, line } = row, item = db.items.find((i) => i.id === line.itemId), customer = db.customers.find((c) => c.id === dsp.customerId);
  if (!item || !customer) return { error: "Customer or item not found." };
  const serial = (x.serial ?? "").trim().toUpperCase(), qty = line.serials.length ? 1 : x.qty;
  if (!(qty > 0)) return { error: "Enter how many came back." };
  if (qty > row.left) return { error: `Invoice ${dsp.invoiceNumber} has only ${row.left} ${item.unit} left to return.` };
  const unit = db.finishedUnits.find((u) => u.serial.toUpperCase() === serial);
  if (line.serials.length && (!line.serials.some((v) => v.toUpperCase() === serial) || unit?.status !== "Dispatched"))
    return { error: "Choose the serial number that came back." };
  if (!x.reason.trim()) return { error: "Write why it came back." };

  const bill = dispatchBill(db, dsp).invoice;
  const billed = bill.lines.find((l) => l.itemId === line.itemId && (l.gradeId ?? "") === (line.gradeId ?? "")) ?? bill.lines.find((l) => l.itemId === line.itemId);
  const rate = line.rate ?? billed?.rate ?? 0, number = nextNum(db, "SRET");
  if (!(rate > 0)) return { error: `Invoice ${dsp.invoiceNumber} has no rate for this item.` };
  const salesReturn: SalesReturn = {
    id: "sret-" + Math.random().toString(36).slice(2, 10), number, date, customerId: customer.id, itemId: item.id, dispatchId: dsp.id,
    qty, serial: serial || undefined, reason: x.reason.trim(), status: "Inspection", gradeId: line.gradeId, rate: r2(rate),
    weightKg: item.weightPerPieceKg ? r3(qty * item.weightPerPieceKg) : undefined, createdBy: x.by, firmId: dsp.firmId, firmSnapshot: dsp.firmSnapshot,
  };
  const acc = (code: string) => accByCode(db, code)!.id, party = ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst);
  const g = gstSplit(qty * rate, line.gstRate ?? billed?.gstRate ?? item.gstRate ?? 18, bill.interState), total = Math.round(g.total), round = r2(total - g.total);
  const dr = (code: string, debit: number, note?: string): VoucherLine[] => (debit ? [{ accountId: acc(code), debit: r2(Math.max(0, debit)), credit: r2(Math.max(0, -debit)), note }] : []);
  const creditNote: Voucher = {
    id: "vch-" + Math.random().toString(36).slice(2, 10) + number, number: nextVoucherNumber(db, "Credit Note"), type: "Credit Note", date, partyAccountId: party.id,
    narration: `${number} against invoice ${dsp.invoiceNumber}${dsp.invoicedDate ? ` dated ${fmtDate(dsp.invoicedDate)}` : ""}: ${item.name}, ${qty} ${item.unit} came back. ${x.reason.trim()}`,
    lines: [...dr(item.forgingKind ? "4003" : gradeById(db, line.gradeId)?.isRejection ? "4005" : "4001", g.taxable, "Goods returned"),
      ...dr("2101", g.cgst), ...dr("2102", g.sgst), ...dr("2103", g.igst), ...dr("6008", round, "Round off"),
      { accountId: party.id, debit: 0, credit: total, note: "Credit to customer" }],
    status: "Draft", source: "GradeReturn", sourceId: salesReturn.id,
  };
  const wrong = validateVoucher(db, creditNote);
  if (wrong) return { error: wrong };
  db.salesReturns.unshift(salesReturn); db.vouchers.unshift(creditNote);
  if (unit) unit.status = "Returned - Inspection";
  return { salesReturn, creditNote };
}

/** Dekhne ke baad: gradeId = is grade ke stock mein ("" = bina grade ka maal), rework, ya scrap. */
export type Decision = { to: "stock"; gradeId?: string } | { to: "rework" } | { to: "scrap" };
export const scrapItemOf = (db: DB) => db.items.find((i) => !i.deleted && i.forgingKind === "Scrap" && /kg/i.test(i.unit));

export function decideReturn(db: DB, id: string, d: Decision, by = ""): string | void {
  const r = db.salesReturns.find((v) => v.id === id), item = db.items.find((i) => i.id === r?.itemId);
  if (!r || !item) return "Return not found.";
  if (r.status !== "Inspection" && r.status !== "To Rework") return "This return is already decided.";
  if (d.to === "rework" && r.status === "To Rework") return "These goods are already in rework.";
  const unit = r.serial ? db.finishedUnits.find((u) => u.serial === r.serial) : undefined, today = todayISO();
  if (d.to === "stock") {
    const gradeId = r.gradeId ? d.gradeId || r.gradeId : undefined, grade = gradeById(db, gradeId);
    if (r.gradeId && !grade) return "Choose the grade.";
    pushLedger(db, today, item.id, r.number, "Sales Return", r.qty, 0, `Checked after return${grade ? `, ${grade.name}` : ""}`, gradeId);
    if (gradeId) pushGradeEntry(db, { date: today, itemId: item.id, gradeId, docNumber: r.number, type: "Sales Return", qtyIn: r.qty, qtyOut: 0,
      weightInKg: r.weightKg ?? 0, weightOutKg: 0, valueRate: 0, note: `${r.number} back in stock: ${r.reason}`, createdBy: by });
    if (unit) { unit.status = "In Stock"; unit.customerId = undefined; unit.dispatchId = undefined; unit.dispatchDate = undefined; }
  }
  if (d.to === "scrap") {
    const scrap = scrapItemOf(db);
    if (r.weightKg && scrap) pushLedger(db, today, scrap.id, r.number, "Sales Return", r.weightKg, 0, `${item.name}, ${r.qty} pieces scrapped after return`);
  }
  if (d.to === "rework" && unit) unit.status = "Rework";
  r.status = d.to === "stock" ? "To Stock" : d.to === "scrap" ? "Scrapped" : "To Rework";
}

/** Maal stock mein aaya to uski lagat bikri ki lagat se wapas nikalti hai. Server par,
 *  har save ke baad: Store Keeper ko rate nahi dikhte, par faisla wahi karta hai. */
export function runReturnAccounts(db: DB, date = todayISO()): string[] {
  const made: string[] = [];
  for (const r of db.salesReturns ?? []) {
    const has = (source: string) => (db.vouchers ?? []).some((v) => v.source === source && v.sourceId === r.id);
    if (!["To Stock", "Scrapped"].includes(r.status) || !has("GradeReturn") || has("GradeReturnCOGS")) continue;
    const line = db.dispatches.find((d) => d.id === r.dispatchId)?.lines.find((l) => l.itemId === r.itemId && l.gradeId === r.gradeId);
    if (!line) continue;
    const cost = unitCost(db, line), entry = (db.gradeStock ?? []).find((e) => e.docNumber === r.number && e.qtyIn > 0);
    const each = entry && gradeById(db, entry.gradeId)?.isRejection && entry.gradeId !== r.gradeId ? secondValue(db, r.itemId, entry.gradeId, cost) : cost;
    if (entry && !entry.valueRate) entry.valueRate = r2(each);
    const back = r.status === "To Stock" ? r2(each * r.qty) : r2((r.weightKg ?? 0) * (scrapItemOf(db)?.rate ?? 0));
    if (!(back > 0)) continue;
    const scrapGoods = !!db.items.find((i) => i.id === r.itemId)?.forgingKind;
    const v = pushJournalDraft(db, date, `${r.number} ${r.status === "To Stock" ? "back in stock" : "scrapped after return"}`, [
      { accountId: accByCode(db, r.status === "To Stock" && !scrapGoods ? "1203" : "1204")!.id, debit: back, credit: 0 },
      { accountId: accByCode(db, "5002")!.id, debit: 0, credit: back }], "GradeReturnCOGS", r.id);
    if (v) made.push(v.number);
  }
  if (made.length) autoPostSweep(db);
  return made;
}

/** Server ki jaanch: wahi niyam dobara, browser par bharosa nahi. */
export function returnProblem(prev: DB, next: DB, role: string): string | null {
  const old = new Map((prev.salesReturns ?? []).map((r) => [r.id, r])), seen = new Set(prev.ledger.map((e) => e.id));
  const known = new Set((prev.gradeStock ?? []).map((e) => e.id));
  if (role !== "manager" && (next.gradeStock ?? []).some((e) => !known.has(e.id) && ["Grade Transfer", "Scrap Transfer"].includes(e.type)))
    return "Only the Manager can move finished stock to a lower grade or scrap.";
  for (const r of next.salesReturns ?? []) {
    const before = old.get(r.id);
    if (before && before.status === r.status) continue;
    if (!before) {
      if (r.status !== "Inspection") return `${r.number}: returned goods must be checked first.`;
      if (!r.dispatchId || r.serial) continue;
      const d = next.dispatches.find((x) => x.id === r.dispatchId), sent = (d?.lines ?? []).filter((l) => same(r, r.dispatchId!, l)).reduce((s, l) => s + l.qty, 0);
      if (!d || d.customerId !== r.customerId) return `${r.number}: this invoice belongs to another customer.`;
      if (next.salesReturns.filter((x) => same(x, d.id, r)).reduce((s, x) => s + x.qty, 0) > sent + 1e-9) return `${r.number}: only ${sent} went on ${d.number}, so more cannot come back.`;
      continue;
    }
    if (role === "purchase") return "The Store Keeper or Manager checks returned goods.";
    if (before.status !== "Inspection" && before.status !== "To Rework") return `${r.number}: this return is already decided.`;
    const want = r.status === "To Stock" ? r.qty : 0;
    const got = next.ledger.filter((e) => !seen.has(e.id) && e.docNumber === r.number && e.itemId === r.itemId).reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
    const graded = (next.gradeStock ?? []).filter((e) => e.docNumber === r.number).reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
    if (Math.abs(got - want) > 1e-6 || (r.gradeId && Math.abs(graded - want) > 1e-6)) return `${r.number}: stock does not match the decision.`;
  }
  return null;
}
