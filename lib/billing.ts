import type {
  DB, Dispatch, Firm, FirmSnapshot, SalesOrder, SalesOrderLine, TaxInvoice, TaxInvoiceLine,
} from "./types.ts";
import { defaultFirmOf, firmForDoc, snapshotOf } from "./firms.ts";
import { gstSplit, looksLikeGstin, r2, roundOffTo, stateCodeOf } from "./gst.ts";

/**
 * Bill ka EK hi hisaab. Accounts voucher, invoice print aur e-way JSON teeno
 * isi se chalte hain, taaki rate/GST kahin alag na nikle.
 * Rate ka andaaza (item rate + 40%) kahin nahi lagta: rate dispatch line ya
 * order se aata hai, warna Manager invoice banate waqt khud bharta hai.
 * Invoice ban gaya to poora bill dispatch.invoice mein jam jaata hai — baad
 * mein master badalne se purana bill nahi badalta.
 */

/** Order ki sahi line: pehle item + grade, phir bina-grade wali line. */
export function orderLineFor(
  order: SalesOrder | undefined, l: { itemId: string; gradeId?: string }
): SalesOrderLine | undefined {
  const same = (order?.lines ?? []).filter((x) => x.itemId === l.itemId);
  const exact = same.find((x) => (x.gradeId ?? "") === (l.gradeId ?? ""));
  if (exact) return exact;
  if (l.gradeId) return same.find((x) => !x.gradeId);
  return same.length === 1 ? same[0] : undefined;
}
export const orderOf = (db: DB, dsp: Dispatch) => dsp.salesOrderId
  ? (db.salesOrders ?? []).find((o) => o.id === dsp.salesOrderId) : undefined;

/** Is item ke is grade ka aam rate (kisi khaas customer ka nahi). 0 = Manager ne set nahi kiya.
 *  Har item ka apna: 2 kg aur aadha kilo ke piece ka B rate ek nahi ho sakta. */
export const itemGradeRate = (db: DB, itemId: string, gradeId: string): number =>
  (db.forgingOps ?? []).find((o) => o.kind === "CustomerGradeRate" && !o.customerId && o.itemId === itemId && o.gradeId === gradeId)?.rate ?? 0;

/** Tay kiya hua rate: customer ka grade rate, phir item ka grade rate. 0 = pata nahi. */
export function agreedRate(db: DB, customerId: string, itemId: string, gradeId?: string): number {
  if (!gradeId) return 0;
  const op = (db.forgingOps ?? []).find((o) => o.kind === "CustomerGradeRate" &&
    o.customerId === customerId && o.itemId === itemId && o.gradeId === gradeId);
  if (op && (op.rate ?? 0) > 0) return op.rate!;
  return itemGradeRate(db, itemId, gradeId);
}

export interface DispatchBill { invoice: TaxInvoice; missingRates: number[]; }

/** `rates` = line number → Manager ka bhara rate (sirf jahan rate tay nahi hai). */
export function dispatchBill(
  db: DB, dsp: Dispatch, rates: Record<number, number> = {}
): DispatchBill {
  if (dsp.invoice) return { invoice: dsp.invoice, missingRates: [] };
  const order = orderOf(db, dsp);
  const live: Firm | undefined = dsp.firmId ? db.firms.find((f) => f.id === dsp.firmId) : undefined;
  const firm: FirmSnapshot = dsp.invoiced ? firmForDoc(db, dsp)
    : live ? snapshotOf(live) : dsp.firmSnapshot ?? snapshotOf(defaultFirmOf(db));
  const firmState = stateCodeOf(firm.gstin, firm.stateCode) || "03";
  const customer = db.customers.find((c) => c.id === dsp.customerId);
  const customerState = stateCodeOf(customer?.gst, customer?.stateCode) || firmState;
  const interState = customerState !== firmState;
  const missingRates: number[] = [];
  const lines: TaxInvoiceLine[] = dsp.lines.map((l, i) => {
    const item = db.items.find((x) => x.id === l.itemId);
    const ordered = orderLineFor(order, l);
    const grade = l.gradeId ? (db.grades ?? []).find((g) => g.id === l.gradeId) : undefined;
    const rate = l.rate ?? ordered?.rate ?? rates[i] ?? 0;
    if (!(rate > 0)) missingRates.push(i);
    const gstRate = l.gstRate ?? ordered?.gstRate ?? item?.gstRate ?? 18;
    const g = gstSplit(l.qty * rate, gstRate, interState);
    return {
      itemId: l.itemId, code: item?.code ?? "", name: item?.name ?? l.itemId,
      hsn: (item?.hsn ?? "").trim(), qty: l.qty, unit: item?.unit ?? "Nos", rate, gstRate,
      gradeId: l.gradeId || undefined, gradeName: grade?.name,
      taxable: g.taxable, cgst: g.cgst, sgst: g.sgst, igst: g.igst,
    };
  });
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst") => r2(lines.reduce((s, l) => s + l[k], 0));
  const taxable = sum("taxable"), cgst = sum("cgst"), sgst = sum("sgst"), igst = sum("igst");
  const { rounded, roundOff } = roundOffTo(r2(taxable + cgst + sgst + igst));
  return {
    missingRates,
    invoice: {
      firm,
      customer: {
        name: customer?.name ?? "", address: customer?.address ?? "", gst: customer?.gst ?? "",
        phone: customer?.phone ?? "", pincode: customer?.pincode, stateCode: customerState,
      },
      interState, lines, taxable, cgst, sgst, igst, roundOff, total: rounded, advance: 0,
    },
  };
}

/** Sirf Not-Billable galtiyan — inke saath tax invoice ban hi nahi sakta. */
export function billBlockers(bill: DispatchBill): string[] {
  const { invoice: inv, missingRates } = bill;
  const out: string[] = [];
  if (!inv.customer.name) out.push("Customer not found.");
  if (!inv.firm.gstin?.trim()) out.push(`${inv.firm.name}: GSTIN is missing — fill it in Company Settings.`);
  for (const i of missingRates) out.push(`${inv.lines[i].name}: enter the rate.`);
  for (const name of new Set(inv.lines.filter((l) => !/^(\d{4}|\d{6}|\d{8})$/.test(l.hsn)).map((l) => l.name)))
    out.push(`${name}: HSN code (4, 6 or 8 digits) is missing — fill it on the Items page.`);
  return out;
}
export function billWarnings(db: DB, dsp: Dispatch, inv: TaxInvoice): string[] {
  const out: string[] = [];
  const c = db.customers.find((x) => x.id === dsp.customerId);
  if (!inv.customer.gst) out.push(c?.stateCode
    ? "Customer has no GSTIN — this will be an unregistered (B2C) bill."
    : "Customer has no GSTIN or state — the bill assumes the same state (CGST + SGST). If the customer is in another state, set it in the customer master first.");
  else if (!looksLikeGstin(inv.customer.gst)) out.push(`Customer GSTIN ${inv.customer.gst} is not a valid 15-character GSTIN.`);
  if (!inv.customer.address.trim()) out.push("Customer address is blank.");
  return out;
}

/* ---------------- Invoice number ---------------- */

/** GST ka financial year: April se March, "26-27". */
export const financialYear = (iso: string) => {
  const y = +iso.slice(0, 4), start = +iso.slice(5, 7) >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
const firmKey = (db: DB, dsp: Dispatch) => dsp.firmId ?? defaultFirmOf(db).id;
const siblings = (db: DB, dsp: Dispatch, date: string) => db.dispatches.filter((d) =>
  d.id !== dsp.id && d.invoiced && d.invoiceNumber && d.invoicedDate &&
  firmKey(db, d) === firmKey(db, dsp) && financialYear(d.invoicedDate) === financialYear(date));

/** Isi company + isi saal ki pichli series aage badhti hai; naya saal INV/26-27/0001 se. */
export function nextInvoiceNumber(db: DB, dsp: Dispatch, date: string): string {
  const used = siblings(db, dsp, date);
  const taken = new Set(used.map((d) => d.invoiceNumber!.toUpperCase()));
  const parts = (n: string) => /^(.*?)(\d+)$/.exec(n);
  const latest = [...used].sort((a, b) => b.invoicedDate!.localeCompare(a.invoicedDate!))
    .find((d) => parts(d.invoiceNumber!));
  const last = latest ? parts(latest.invoiceNumber!)! : null;
  const prefix = last?.[1] ?? `INV/${financialYear(date)}/`;
  const width = last?.[2].length ?? 4;
  let n = used.reduce((m, d) => {
    const p = parts(d.invoiceNumber!);
    return p && p[1] === prefix ? Math.max(m, +p[2]) : m;
  }, 0);
  let number: string;
  do { n++; number = prefix + String(n).padStart(width, "0"); } while (taken.has(number.toUpperCase()));
  return number;
}
export function invoiceNumberProblem(db: DB, dsp: Dispatch, number: string, date: string): string | null {
  if (!/^[A-Za-z0-9/-]{1,16}$/.test(number))
    return "Invoice number can have at most 16 characters: letters, digits, / and - only (GST rule).";
  const clash = siblings(db, dsp, date).find((d) => d.invoiceNumber!.toUpperCase() === number.toUpperCase());
  return clash ? `Invoice number ${number} is already used on ${clash.number}.` : null;
}
