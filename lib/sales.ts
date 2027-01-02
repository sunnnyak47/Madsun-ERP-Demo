import type { DB, Dispatch, SalesOrder, SalesOrderLine, Voucher } from "./types.ts";
import { todayISO } from "./types.ts";
import {
  accByCode, daysBetween, DISPATCH_SALE_SOURCES, ensureChart, pushDispatchVouchers,
  r2, saleVoucherFor,
} from "./accounting.ts";
import {
  billBlockers, dispatchBill, invoiceNumberProblem, nextInvoiceNumber, orderLineFor, orderOf,
} from "./billing.ts";
import { gstSplit, STATE_NAMES } from "./gst.ts";

/**
 * Sales Order + tax invoice + E-way bill export (29 Dec 2026).
 * E-way bill yahan GENERATE nahi hota — tax invoice se NIC portal bulk-upload
 * JSON/CSV taiyaar milta hai, bill portal (ewaybillgst.gov.in) par banta
 * hai. Full-auto (GSP API) custom hai. UI mein ye saaf likha hai.
 */

export const EWAY_THRESHOLD = 50000;

/* ---------------- Sales Order hisaab ---------------- */

export const orderTaxable = (o: SalesOrder) =>
  r2(o.lines.reduce((s, l) => s + l.qty * l.rate, 0));
export const orderDispatchedTaxable = (o: SalesOrder) =>
  r2(o.lines.reduce((s, l) => s + Math.min(l.dispatchedQty, l.qty) * l.rate, 0));
export const orderPendingTaxable = (o: SalesOrder) =>
  r2(o.lines.reduce((s, l) => s + Math.max(0, l.qty - l.dispatchedQty) * l.rate, 0));
export const orderPendingQty = (o: SalesOrder) =>
  o.lines.reduce((s, l) => s + Math.max(0, l.qty - l.dispatchedQty), 0);
export const advanceBalance = (o: SalesOrder) =>
  r2(Math.max(0, (o.advanceReceived || 0) - (o.advanceAdjusted || 0)));

export function deriveOrderStatus(o: SalesOrder): SalesOrder["status"] {
  if (o.status === "Cancelled" || o.status === "Rejected") return o.status;
  const total = o.lines.reduce((s, l) => s + l.qty, 0);
  const sent = o.lines.reduce((s, l) => s + Math.min(l.dispatchedQty, l.qty), 0);
  if (total > 0 && sent >= total) return "Completed";
  if (sent > 0) return "Partially Dispatched";
  return "Pending";
}
export const isOpenOrder = (o: SalesOrder) =>
  o.status === "Pending" || o.status === "Partially Dispatched";
/** Ek delivery: kab, kitna. */
export interface Part { date: string; qty: number }
export const lineKey = (l: { itemId: string; gradeId?: string }) => `${l.itemId}|${l.gradeId ?? ""}`;
/** Is line ki deliveries, tareekh se. Alag tareekhein nahi di to poora order ek din. Jo maal ja chuka wo pehli delivery se katta hai. */
export function deliveriesOf(db: DB, o: SalesOrder, l: SalesOrderLine): (Part & { left: number })[] {
  const saved = (db.forgingOps ?? []).find((x) => x.kind === "Delivery" && x.data.orderId === o.id && x.data.line === lineKey(l))?.data.parts as Part[] | undefined;
  let sent = l.dispatchedQty;
  return (saved?.length ? saved : [{ date: o.deliveryDate, qty: l.qty }]).map((p) => {
    const gone = Math.min(sent, p.qty); sent -= gone;
    return { ...p, left: Math.round((p.qty - gone) * 1000) / 1000 };
  });
}
/** Agla maal kis din jana hai (jo abhi baaki hai usme sabse pehla). */
export const nextDelivery = (db: DB, o: SalesOrder) =>
  o.lines.flatMap((l) => deliveriesOf(db, o, l)).filter((p) => p.left > 0).map((p) => p.date).sort()[0] ?? o.deliveryDate;
export function orderOverdueDays(db: DB, o: SalesOrder, today = todayISO()) {
  const due = isOpenOrder(o) ? nextDelivery(db, o) : today;
  return due < today ? daysBetween(due, today) : 0;
}

/** Dispatch ko sales order se jodo: pending se zyada gaya to error.
 *  Status khud derive hota hai (Pending → Partial → Completed). */
export function applyDispatchToOrder(
  order: SalesOrder, lines: { itemId: string; gradeId?: string; qty: number }[]
): string | null {
  if (!isOpenOrder(order))
    return `${order.number} is ${order.status} — dispatch is not allowed against it.`;
  const sent = new Map<SalesOrder["lines"][0], number>();
  for (const dl of lines) {
    const ol = orderLineFor(order, dl);
    if (!ol) return `This item and grade were not ordered in ${order.number} — the dispatch does not match the order.`;
    const now = r2((sent.get(ol) ?? 0) + dl.qty);
    if (ol.dispatchedQty + now > ol.qty + 1e-9)
      return `${order.number}: dispatch cannot exceed the order qty ${ol.qty} (${ol.dispatchedQty} already dispatched, now ${now} more).`;
    sent.set(ol, now);
  }
  for (const [ol, qty] of sent) ol.dispatchedQty = r2(ol.dispatchedQty + qty);
  order.status = deriveOrderStatus(order);
  return null;
}

/** Customer-wise pending order report + order book summary. */
export function orderBook(db: DB, today = todayISO()) {
  const open = (db.salesOrders ?? []).filter(isOpenOrder);
  const byCustomer = new Map<string, {
    customerId: string; customerName: string; orders: number;
    pendingValue: number; overdueOrders: number; advanceBalance: number;
  }>();
  for (const o of open) {
    const cur = byCustomer.get(o.customerId) ?? {
      customerId: o.customerId,
      customerName: db.customers.find((c) => c.id === o.customerId)?.name ?? o.customerId,
      orders: 0, pendingValue: 0, overdueOrders: 0, advanceBalance: 0,
    };
    cur.orders++;
    cur.pendingValue = r2(cur.pendingValue + orderPendingTaxable(o));
    if (orderOverdueDays(db, o, today) > 0) cur.overdueOrders++;
    cur.advanceBalance = r2(cur.advanceBalance + advanceBalance(o));
    byCustomer.set(o.customerId, cur);
  }
  return {
    openCount: open.length,
    pendingValue: r2(open.reduce((s, o) => s + orderPendingTaxable(o), 0)),
    overdue: open.filter((o) => orderOverdueDays(db, o, today) > 0)
      .sort((a, b) => orderOverdueDays(db, b, today) - orderOverdueDays(db, a, today)),
    byCustomer: [...byCustomer.values()].sort((a, b) => b.pendingValue - a.pendingValue),
  };
}

/* ---------------- Tax invoice (ek dispatch = ek invoice) ---------------- */

/** Purane version ne poore order ka ek saath draft banaya tha — uski taxable value. */
const orderLevelVouchers = (db: DB, orderId: string) => (db.vouchers ?? []).filter((v) =>
  v.source === "SalesOrder" && v.sourceId === orderId && v.status !== "Reversed");
const salesValue = (db: DB, v: Voucher) => {
  const sales = accByCode(db, "4001")?.id;
  return r2(v.lines.filter((l) => l.accountId === sales).reduce((s, l) => s + l.credit, 0));
};

/**
 * Tax invoice banao: number, date, jami hui bill copy, advance adjust aur
 * voucher draft — sab ek saath. Ek dispatch ka doosra invoice nahi ban sakta.
 */
export function createDispatchInvoice(
  db: DB, dispatchId: string,
  opts: { number?: string; date?: string; rates?: Record<number, number> } = {}
): { dispatch: Dispatch; voucher?: Voucher; advanceAdjusted: number } | { error: string } {
  ensureChart(db); db.vouchers = db.vouchers ?? [];
  const dsp = db.dispatches.find((d) => d.id === dispatchId);
  if (!dsp) return { error: "Dispatch not found." };
  if (dsp.invoiced)
    return { error: `${dsp.number} is already billed on invoice ${dsp.invoiceNumber ?? "-"} — it cannot be billed twice.` };
  const date = opts.date ?? todayISO();
  if (date < dsp.date) return { error: "Invoice date cannot be before the dispatch date." };
  const bill = dispatchBill(db, dsp, opts.rates);
  const blockers = billBlockers(bill);
  if (blockers.length) return { error: blockers.join(" ") };
  const number = opts.number?.trim().toUpperCase() || nextInvoiceNumber(db, dsp, date);
  const problem = invoiceNumberProblem(db, dsp, number, date);
  if (problem) return { error: problem };

  const order = orderOf(db, dsp);
  const inv = bill.invoice;
  if (order) {
    const old = orderLevelVouchers(db, order.id);
    if (old.length) {
      const all = db.dispatches.filter((d) => d.salesOrderId === order.id);
      const total = r2(all.reduce((s, d) => s + dispatchBill(db, d).invoice.taxable, 0));
      const billed = r2(old.reduce((s, v) => s + salesValue(db, v), 0) +
        all.filter((d) => d.invoiced).reduce((s, d) => s + dispatchBill(db, d).invoice.taxable, 0));
      if (inv.taxable > r2(total - billed) + 0.01)
        return { error: `${dsp.number}: these goods are already billed in ${old.map((v) => v.number).join(", ")} for ${order.number}. Delete that draft in Accounts first, then create the invoice.` };
    }
  }
  const existing = saleVoucherFor(db, dsp.id); // purani forging sale ka draft
  const advance = order && !existing ? Math.min(advanceBalance(order), inv.total) : 0;
  dsp.invoice = { ...inv, advance };
  dsp.invoiced = true; dsp.invoiceNumber = number; dsp.invoicedDate = date;
  if (order) {
    order.invoicedTaxable = r2((order.invoicedTaxable || 0) + inv.taxable);
    order.advanceAdjusted = r2((order.advanceAdjusted || 0) + advance);
  }
  pushDispatchVouchers(db, dsp);
  return { dispatch: dsp, voucher: saleVoucherFor(db, dsp.id), advanceAdjusted: advance };
}

export const uninvoicedDispatches = (db: DB, orderId: string) =>
  db.dispatches.filter((d) => d.salesOrderId === orderId && !d.invoiced)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));

/** Order ke jitne dispatch bina bill ke hain, har ek ka apna tax invoice. */
export function invoiceOrderDispatches(
  db: DB, orderId: string, date = todayISO()
): { dispatches: Dispatch[]; advanceAdjusted: number } | { error: string } {
  const order = (db.salesOrders ?? []).find((o) => o.id === orderId);
  if (!order) return { error: "Sales order not found." };
  const pending = uninvoicedDispatches(db, orderId);
  if (!pending.length)
    return { error: `${order.number}: every dispatch is already billed, or nothing has been dispatched yet.` };
  let advanceAdjusted = 0;
  for (const d of pending) {
    const r = createDispatchInvoice(db, d.id, { date });
    if ("error" in r) return r;
    advanceAdjusted = r2(advanceAdjusted + r.advanceAdjusted);
  }
  return { dispatches: pending, advanceAdjusted };
}

/** Draft hatao. Purana order-level draft hate to order ka hisaab bhi wapas. */
export function deleteDraftVoucher(db: DB, voucherId: string): string | null {
  const v = (db.vouchers ?? []).find((x) => x.id === voucherId);
  if (!v) return "Voucher not found.";
  if (v.status !== "Draft") return `${v.number} is ${v.status} — only a draft can be deleted.`;
  const order = v.source === "SalesOrder"
    ? (db.salesOrders ?? []).find((o) => o.id === v.sourceId) : undefined;
  if (order) {
    const advAcc = accByCode(db, "2501")?.id;
    const adv = v.lines.filter((l) => l.accountId === advAcc).reduce((s, l) => s + l.debit, 0);
    order.invoicedTaxable = r2(Math.max(0, (order.invoicedTaxable || 0) - salesValue(db, v)));
    order.advanceAdjusted = r2(Math.max(0, (order.advanceAdjusted || 0) - adv));
  }
  db.vouchers = db.vouchers.filter((x) => x.id !== voucherId);
  return null;
}

/** Server ki jaanch: browser se aaya naya invoice khud dobara ginta hai. */
export function newInvoiceProblem(prev: DB, next: DB): string | null {
  const before = new Map(prev.dispatches.map((d) => [d.id, d]));
  const advanceByOrder = new Map<string, number>();
  for (const d of next.dispatches) {
    if (!d.invoiced || before.get(d.id)?.invoiced) continue;
    const inv = d.invoice, number = d.invoiceNumber ?? "", date = d.invoicedDate ?? "";
    if (!inv?.lines || !inv.customer || !inv.firm)
      return `${d.number}: create the tax invoice from the Dispatch page — reload the page and try again.`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < d.date) return `${d.number}: invoice date is invalid.`;
    const badNumber = invoiceNumberProblem(next, d, number, date);
    if (badNumber) return badNumber;
    const fresh = dispatchBill(next, { ...d, invoice: undefined, invoiced: false },
      Object.fromEntries(inv.lines.map((l, i) => [i, l.rate])));
    const blockers = billBlockers(fresh);
    if (blockers.length) return `${d.number}: ${blockers.join(" ")}`;
    const f = fresh.invoice;
    const figures = (x: typeof f) => JSON.stringify([x.interState, x.taxable, x.cgst, x.sgst, x.igst, x.roundOff, x.total,
      x.lines.map((l) => [l.itemId, l.gradeId ?? "", l.qty, l.rate, l.gstRate, l.taxable])]);
    if (figures(inv) !== figures(f))
      return `${d.number}: invoice figures do not match the dispatch (expected ₹${f.total}) — reload the page and try again.`;
    if (!(inv.advance >= 0) || inv.advance > inv.total || (inv.advance > 0 && !d.salesOrderId))
      return `${d.number}: advance adjusted on the invoice is invalid.`;
    if (d.salesOrderId)
      advanceByOrder.set(d.salesOrderId, r2((advanceByOrder.get(d.salesOrderId) ?? 0) + inv.advance));
  }
  for (const [orderId, adv] of advanceByOrder) {
    const was = (prev.salesOrders ?? []).find((o) => o.id === orderId)?.advanceAdjusted || 0;
    const now = (next.salesOrders ?? []).find((o) => o.id === orderId)?.advanceAdjusted || 0;
    if (Math.abs(r2(now - was) - adv) > 0.01)
      return "Advance adjusted on the order does not match the invoice — reload the page and try again.";
  }
  // Ek dispatch = ek Sales Invoice voucher.
  const known = new Set((prev.vouchers ?? []).map((v) => v.id));
  for (const v of next.vouchers ?? []) {
    if (known.has(v.id)) continue;
    if (v.source === "SalesOrder")
      return "Invoices are now created per dispatch — reload the page and try again.";
    if (!DISPATCH_SALE_SOURCES.includes(v.source ?? "")) continue;
    const dsp = next.dispatches.find((d) => d.id === v.sourceId);
    if (!dsp?.invoiced) return `${v.number}: create the tax invoice first.`;
    if ((next.vouchers ?? []).filter((x) => x.sourceId === v.sourceId && DISPATCH_SALE_SOURCES.includes(x.source ?? "")).length > 1)
      return `${dsp.number} is already billed on invoice ${dsp.invoiceNumber ?? "-"} — it cannot be billed twice.`;
  }
  return null;
}

/* ---------------- E-way bill export ---------------- */

export interface EwayLine {
  itemId: string; productName: string; hsn: string; qty: number; unit: string;
  taxable: number; gstRate: number; cgst: number; sgst: number; igst: number;
}
export interface EwayData {
  dispatchId: string; docNo: string; docDate: string;
  fromGstin: string; fromName: string; fromAddress: string; fromPlace: string; fromPincode: string; fromStateCode: string;
  toGstin: string; toName: string; toAddress: string; toPlace: string; toPincode: string; toStateCode: string;
  interState: boolean; lines: EwayLine[];
  taxableValue: number; cgstValue: number; sgstValue: number; igstValue: number;
  /** Round-off: invoice total aur (taxable + GST) ka farak. */
  otherValue: number;
  totalValue: number; transporterName: string; transporterId: string;
  vehicleNo: string; distanceKm: number; lrNumber: string;
  /** Inke bina portal file nahi banti. */
  errors: string[];
  warnings: string[];
}

const pincodeOf = (address: string, explicit?: string) => {
  if (explicit && /^\d{6}$/.test(explicit.trim())) return explicit.trim();
  const m = (address || "").match(/\b\d{6}\b/);
  return m ? m[0] : "";
};
/** Address ka shehar: aakhri hissa jo pincode / state / India na ho. */
export const placeOf = (address: string) => {
  const states = new Set([...Object.values(STATE_NAMES).map((x) => x.toLowerCase()), "india"]);
  const parts = (address || "").split(/[,\n]/)
    .map((x) => x.replace(/\b\d{3}\s?\d{3}\b/g, "").replace(/\(.*?\)/g, "").replace(/[\s.-]+$/, "").trim())
    .filter((x) => x && !states.has(x.toLowerCase()));
  return (parts[parts.length - 1] ?? "").slice(0, 50);
};
const unitCode = (unit: string) => {
  const u = unit.trim().toLowerCase();
  if (u === "mt" || u.startsWith("metric")) return "MTS";
  if (u.startsWith("ton")) return "TON";
  if (u.startsWith("kg")) return "KGS";
  if (u.startsWith("box")) return "BOX";
  if (u.startsWith("set")) return "SET";
  if (u.startsWith("pair")) return "PRS";
  if (u.startsWith("mtr") || u.startsWith("met")) return "MTR";
  if (u.startsWith("ltr") || u.startsWith("lit")) return "LTR";
  return "NOS";
};

/** GST samet value. Bill bana ho to wahi; warna rate na hone par item rate se andaaza
 *  (sirf e-way chetavni ke liye — bill mein andaaza kabhi nahi lagta). */
export function dispatchValue(db: DB, dsp: Dispatch): number {
  if (dsp.invoice) return dsp.invoice.total;
  const order = orderOf(db, dsp);
  return r2(dsp.lines.reduce((s, l) => {
    const item = db.items.find((i) => i.id === l.itemId), ordered = orderLineFor(order, l);
    return s + gstSplit(l.qty * (l.rate ?? ordered?.rate ?? item?.rate ?? 0),
      l.gstRate ?? ordered?.gstRate ?? item?.gstRate ?? 18, false).total;
  }, 0));
}
export const ewayNeeded = (db: DB, dsp: Dispatch) =>
  dispatchValue(db, dsp) > EWAY_THRESHOLD && !dsp.ewayBillNumber;

export function ewayDataForDispatch(db: DB, dispatchId: string): EwayData | null {
  const dsp = db.dispatches.find((d) => d.id === dispatchId);
  if (!dsp) return null;
  const { invoice: inv, missingRates } = dispatchBill(db, dsp);
  const { firm, customer } = inv;
  const master = db.customers.find((c) => c.id === dsp.customerId);
  const liveFirm = db.firms.find((f) => f.id === firm.id);
  const errors: string[] = [], warnings: string[] = [];
  const fromAddress = firm.deliveryAddress || firm.address || "";
  const fromPincode = pincodeOf(fromAddress, firm.pincode || liveFirm?.pincode);
  const toPincode = pincodeOf(customer.address, customer.pincode || master?.pincode);
  const fromPlace = placeOf(fromAddress), toPlace = placeOf(customer.address || master?.address || "");
  if (!dsp.invoiced) errors.push("Create the tax invoice first — the e-way bill needs the invoice number.");
  if (missingRates.length) errors.push("Rate is missing on this dispatch.");
  for (const name of new Set(inv.lines.filter((l) => !l.hsn).map((l) => l.name)))
    errors.push(`${name}: HSN code is missing on the Items page.`);
  if (!firm.gstin) errors.push("Your company GSTIN is missing — fill it in Company Settings.");
  if (!fromPincode) errors.push("Your company pincode is missing — fill it in Company Settings.");
  if (!toPincode) errors.push("Customer pincode is missing — fill it in the customer master.");
  if (!fromPlace) errors.push("Your company address is missing — fill it in Company Settings.");
  if (!toPlace) errors.push("Customer address is missing — fill it in the customer master.");
  if (!customer.gst) warnings.push("Customer GSTIN is missing — this will go as B2C / unregistered.");
  if ((!dsp.vehicle || dsp.vehicle === "-") && !dsp.transporterId)
    warnings.push("Vehicle number is missing — it is required for Part-B.");
  if (!dsp.ewayDistanceKm) warnings.push("Distance (km) is not filled in — check it on the portal, validity is based on distance.");
  return {
    dispatchId: dsp.id,
    docNo: dsp.invoiceNumber || dsp.number,
    docDate: dsp.invoicedDate || dsp.date,
    fromGstin: firm.gstin ?? "", fromName: firm.name ?? "", fromAddress, fromPlace,
    fromPincode, fromStateCode: firm.stateCode || (firm.gstin || "").slice(0, 2) || "03",
    toGstin: customer.gst || "URP", toName: customer.name,
    toAddress: customer.address, toPlace, toPincode, toStateCode: customer.stateCode,
    interState: inv.interState,
    lines: inv.lines.map((l) => ({
      itemId: l.itemId, productName: l.gradeName ? `${l.name} (${l.gradeName})` : l.name,
      hsn: l.hsn, qty: l.qty, unit: unitCode(l.unit), taxable: l.taxable, gstRate: l.gstRate,
      cgst: l.cgst, sgst: l.sgst, igst: l.igst,
    })),
    taxableValue: inv.taxable, cgstValue: inv.cgst, sgstValue: inv.sgst, igstValue: inv.igst,
    otherValue: inv.roundOff, totalValue: inv.total,
    transporterName: dsp.transporter === "-" ? "" : dsp.transporter,
    transporterId: dsp.transporterId ?? "",
    vehicleNo: (dsp.vehicle === "-" ? "" : dsp.vehicle).replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
    distanceKm: Math.round(dsp.ewayDistanceKm ?? 0),
    lrNumber: dsp.lrNumber === "-" ? "" : dsp.lrNumber,
    errors, warnings,
  };
}

const ddmmyyyy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

/** NIC e-way bill portal bulk-upload JSON (billLists format).
 *  Field ke naam portal ke bulk tool wale hain, API wale nahi (transType,
 *  actualFromStateCode, OthValue…). Asli portal par upload karke jaanchna baaki hai. */
export function ewayPortalJson(db: DB, dispatchId: string): string | null {
  const e = ewayDataForDispatch(db, dispatchId);
  if (!e || e.errors.length) return null;
  const bill = {
    userGstin: e.fromGstin,
    supplyType: "O", subSupplyType: 1, subSupplyDesc: "",
    docType: "INV", docNo: e.docNo, docDate: ddmmyyyy(e.docDate),
    fromGstin: e.fromGstin, fromTrdName: e.fromName,
    fromAddr1: e.fromAddress.slice(0, 120), fromAddr2: "",
    fromPlace: e.fromPlace, fromPincode: e.fromPincode ? Number(e.fromPincode) : 0,
    actualFromStateCode: Number(e.fromStateCode) || 0,
    fromStateCode: Number(e.fromStateCode) || 0,
    toGstin: e.toGstin, toTrdName: e.toName,
    toAddr1: e.toAddress.slice(0, 120), toAddr2: "",
    toPlace: e.toPlace, toPincode: e.toPincode ? Number(e.toPincode) : 0,
    actualToStateCode: Number(e.toStateCode) || 0,
    toStateCode: Number(e.toStateCode) || 0,
    transType: 1, OthValue: e.otherValue,
    totalValue: e.taxableValue,
    cgstValue: e.cgstValue, sgstValue: e.sgstValue, igstValue: e.igstValue,
    cessValue: 0, TotNonAdvolVal: 0,
    totInvValue: e.totalValue,
    transMode: 1, transDistance: e.distanceKm,
    transporterName: e.transporterName, transporterId: e.transporterId,
    transDocNo: e.lrNumber, transDocDate: e.lrNumber ? ddmmyyyy(e.docDate) : "",
    vehicleNo: e.vehicleNo, vehicleType: "R",
    // Sabse badi value wale item ka HSN
    mainHsnCode: Number([...e.lines].sort((a, b) => b.taxable - a.taxable)[0].hsn),
    itemList: e.lines.map((l, i) => ({
      itemNo: i + 1,
      productName: l.productName, productDesc: l.productName,
      hsnCode: Number(l.hsn),
      quantity: l.qty, qtyUnit: l.unit,
      taxableAmount: l.taxable,
      sgstRate: e.interState ? 0 : r2(l.gstRate / 2),
      cgstRate: e.interState ? 0 : r2(l.gstRate / 2),
      igstRate: e.interState ? l.gstRate : 0,
      cessRate: 0, cessNonAdvol: 0,
    })),
  };
  return JSON.stringify({ version: "1.0.0621", billLists: [bill] }, null, 2);
}

/** Excel/CSV rows — portal JSON ke saath hisaab check karne ke liye. */
export function ewayCsvRows(db: DB, dispatchId: string): (string | number)[][] | null {
  const e = ewayDataForDispatch(db, dispatchId);
  if (!e) return null;
  const rows: (string | number)[][] = [
    ["E-way Bill Data (to be generated on the portal — this is only the prepared data)"],
    ["Doc No", e.docNo, "Doc Date", e.docDate],
    ["From GSTIN", e.fromGstin, "From", e.fromName, "Pincode", e.fromPincode],
    ["To GSTIN", e.toGstin, "To", e.toName, "Pincode", e.toPincode],
    ["Transporter", e.transporterName, "Transporter ID", e.transporterId,
     "Vehicle", e.vehicleNo, "LR", e.lrNumber, "Distance km", e.distanceKm],
    [],
    ["Item", "HSN", "Qty", "Unit", "Taxable Value", "GST %", "CGST", "SGST", "IGST"],
    ...e.lines.map((l) => [l.productName, l.hsn, l.qty, l.unit, l.taxable, l.gstRate, l.cgst, l.sgst, l.igst]),
    ["TOTAL", "", "", "", e.taxableValue, "", e.cgstValue, e.sgstValue, e.igstValue],
    ["Round off", e.otherValue],
    ["Invoice Value (incl. GST)", e.totalValue],
  ];
  const notes = [...e.errors, ...e.warnings];
  if (notes.length) rows.push([], ["Warnings"], ...notes.map((w) => [w]));
  return rows;
}

/** Bina e-way bill wale dispatch, aur jinki validity aaj-kal khatam hai. Purane
 *  pahunch chuke maal ka bill hamesha ke liye yahan nahi rehta. */
export function ewayAlerts(db: DB, today = todayISO()) {
  const missing = db.dispatches.filter((d) => ewayNeeded(db, d));
  const expiring = db.dispatches.filter((d) =>
    d.ewayBillNumber && d.ewayValidTill &&
    daysBetween(today, d.ewayValidTill) <= 1 && daysBetween(d.ewayValidTill, today) <= 1);
  return { missing, expiring };
}
