import type { DB, Dispatch, SalesOrder, Voucher } from "./types.ts";
import { todayISO } from "./types.ts";
import {
  accByCode, daysBetween, ensurePartyAccount, gstSplit, isInterState,
  nextVoucherNumber, r2, salesInvoiceLines, validateVoucher,
} from "./accounting.ts";

/**
 * Sales Order + E-way bill export (29 Dec 2026).
 * E-way bill yahan GENERATE nahi hota — dispatch se NIC portal bulk-upload
 * JSON/CSV taiyaar milta hai, bill portal (ewaybillgst.gov.in) par banta
 * hai. Full-auto (GSP API) custom hai. UI mein ye saaf likha hai.
 */

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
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
export const orderOverdueDays = (o: SalesOrder, today = todayISO()) =>
  isOpenOrder(o) && o.deliveryDate < today ? daysBetween(o.deliveryDate, today) : 0;

/** Dispatch ko sales order se jodo: pending se zyada gaya to error.
 *  Status khud derive hota hai (Pending → Partial → Completed). */
export function applyDispatchToOrder(
  order: SalesOrder, lines: { itemId: string; qty: number }[]
): string | null {
  if (!isOpenOrder(order))
    return `${order.number} is ${order.status} — dispatch is not allowed against it.`;
  for (const dl of lines) {
    const ol = order.lines.find((l) => l.itemId === dl.itemId);
    if (!ol) return `This item was not ordered in ${order.number} — the dispatch does not match the order.`;
    if (ol.dispatchedQty + dl.qty > ol.qty + 1e-9)
      return `${order.number}: dispatch cannot exceed the order qty ${ol.qty} (${ol.dispatchedQty} already dispatched, now ${dl.qty} more).`;
  }
  for (const dl of lines) {
    const ol = order.lines.find((l) => l.itemId === dl.itemId)!;
    ol.dispatchedQty = r2(ol.dispatchedQty + dl.qty);
  }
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
    if (orderOverdueDays(o, today) > 0) cur.overdueOrders++;
    cur.advanceBalance = r2(cur.advanceBalance + advanceBalance(o));
    byCustomer.set(o.customerId, cur);
  }
  return {
    openCount: open.length,
    pendingValue: r2(open.reduce((s, o) => s + orderPendingTaxable(o), 0)),
    overdue: open.filter((o) => orderOverdueDays(o, today) > 0)
      .sort((a, b) => orderOverdueDays(b, today) - orderOverdueDays(a, today)),
    byCustomer: [...byCustomer.values()].sort((a, b) => b.pendingValue - a.pendingValue),
  };
}

/**
 * Order se Sales Invoice draft (accounting link): jitna dispatch hua aur
 * invoice nahi bana, utni taxable value ka draft. Advance balance bill
 * total se adjust hota hai (Dr Customer Advance, party debit utna kam).
 * Manager approve kare tabhi post hoga.
 */
export function salesInvoiceDraftFromOrder(
  db: DB, orderId: string, today = todayISO()
): { voucher: Voucher; advanceAdjusted: number } | { error: string } {
  const order = (db.salesOrders ?? []).find((o) => o.id === orderId);
  if (!order) return { error: "Sales order not found." };
  if (order.status === "Cancelled" || order.status === "Rejected")
    return { error: `${order.number} is ${order.status} — an invoice cannot be raised.` };
  const dispatched = orderDispatchedTaxable(order);
  const taxable = r2(dispatched - (order.invoicedTaxable || 0));
  if (taxable <= 0)
    return { error: `${order.number}: an invoice has already been raised for the dispatched goods, or nothing has been dispatched yet.` };
  const customer = db.customers.find((c) => c.id === order.customerId);
  if (!customer) return { error: "Customer not found." };
  const party = ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst);
  const firmState = order.firmSnapshot?.stateCode
    || db.firms?.find((f) => f.isDefault)?.stateCode || "03";
  // GST rate: order lines ka weighted average (aam taur par ek hi rate hota hai)
  const gstRate = dispatched > 0
    ? r2(order.lines.reduce((s, l) =>
        s + Math.min(l.dispatchedQty, l.qty) * l.rate * l.gstRate, 0) / dispatched)
    : 18;
  const lines = salesInvoiceLines(db, party, taxable, gstRate,
    isInterState(customer.gst, firmState));
  const billTotal = r2(lines.reduce((s, l) => s + l.debit, 0));
  const adv = Math.min(advanceBalance(order), billTotal);
  if (adv > 0) {
    const advAcc = accByCode(db, "2501");
    if (advAcc) {
      const partyLine = lines.find((l) => l.accountId === party.id && l.debit > 0)!;
      partyLine.debit = r2(partyLine.debit - adv);
      lines.push({ accountId: advAcc.id, debit: adv, credit: 0, note: `Advance adjust ${order.number}` });
      if (partyLine.debit === 0) lines.splice(lines.indexOf(partyLine), 1);
    }
  }
  const voucher: Voucher = {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Sales Invoice"),
    type: "Sales Invoice", date: today, partyAccountId: party.id,
    narration: `${order.number} (${order.customerOrderNumber}) — ${customer.name}` +
      (adv > 0 ? `, advance ${adv} adjust` : ""),
    lines, status: "Draft", source: "SalesOrder", sourceId: order.id,
    dueDate: undefined,
  };
  const err = validateVoucher(db, voucher);
  if (err) return { error: err };
  order.invoicedTaxable = r2((order.invoicedTaxable || 0) + taxable);
  order.advanceAdjusted = r2((order.advanceAdjusted || 0) + adv);
  db.vouchers = db.vouchers ?? [];
  db.vouchers.unshift(voucher);
  return { voucher, advanceAdjusted: adv };
}

/* ---------------- E-way bill export ---------------- */

export interface EwayLine {
  itemId: string; productName: string; hsn: string; qty: number; unit: string;
  taxable: number; gstRate: number; cgst: number; sgst: number; igst: number;
}
export interface EwayData {
  dispatchId: string; docNo: string; docDate: string;
  fromGstin: string; fromName: string; fromAddress: string; fromPincode: string; fromStateCode: string;
  toGstin: string; toName: string; toAddress: string; toPincode: string; toStateCode: string;
  interState: boolean; lines: EwayLine[];
  taxableValue: number; cgstValue: number; sgstValue: number; igstValue: number;
  totalValue: number; transporterName: string; transporterId: string;
  vehicleNo: string; distanceKm: number; lrNumber: string;
  warnings: string[];
}

const pincodeOf = (address: string, explicit?: string) => {
  if (explicit && /^\d{6}$/.test(explicit.trim())) return explicit.trim();
  const m = (address || "").match(/\b\d{6}\b/);
  return m ? m[0] : "";
};
const unitCode = (unit: string) => {
  const u = unit.toLowerCase();
  if (u.startsWith("kg")) return "KGS";
  if (u.startsWith("box")) return "BOX";
  if (u.startsWith("set")) return "SET";
  if (u.startsWith("pair")) return "PRS";
  if (u.startsWith("mtr") || u.startsWith("met")) return "MTR";
  if (u.startsWith("ltr") || u.startsWith("lit")) return "LTR";
  return "NOS";
};

export function dispatchValue(db: DB, dsp: Dispatch): number {
  const order = dsp.salesOrderId
    ? (db.salesOrders ?? []).find((o) => o.id === dsp.salesOrderId) : undefined;
  return r2(dsp.lines.reduce((s, l) => {
    const rate = l.rate ?? order?.lines.find((x) => x.itemId === l.itemId)?.rate
      ?? db.items.find((i) => i.id === l.itemId)?.rate ?? 0;
    const gst = l.gstRate ?? order?.lines.find((x) => x.itemId === l.itemId)?.gstRate
      ?? db.items.find((i) => i.id === l.itemId)?.gstRate ?? 18;
    return s + gstSplit(l.qty * rate, gst, false).total;
  }, 0));
}
export const ewayNeeded = (db: DB, dsp: Dispatch) =>
  dispatchValue(db, dsp) > EWAY_THRESHOLD && !dsp.ewayBillNumber;

export function ewayDataForDispatch(db: DB, dispatchId: string): EwayData | null {
  const dsp = db.dispatches.find((d) => d.id === dispatchId);
  if (!dsp) return null;
  const customer = db.customers.find((c) => c.id === dsp.customerId);
  const firm = dsp.firmSnapshot
    ?? db.firms.find((f) => f.id === dsp.firmId)
    ?? db.firms.find((f) => f.isDefault) ?? db.firms[0];
  const order = dsp.salesOrderId
    ? (db.salesOrders ?? []).find((o) => o.id === dsp.salesOrderId) : undefined;
  const fromStateCode = firm?.stateCode || (firm?.gstin || "").slice(0, 2) || "03";
  const interState = isInterState(customer?.gst, fromStateCode);
  const warnings: string[] = [];
  const lines: EwayLine[] = dsp.lines.map((l) => {
    const item = db.items.find((i) => i.id === l.itemId);
    const rate = l.rate ?? order?.lines.find((x) => x.itemId === l.itemId)?.rate
      ?? item?.rate ?? 0;
    const gstRate = l.gstRate ?? order?.lines.find((x) => x.itemId === l.itemId)?.gstRate
      ?? item?.gstRate ?? 18;
    const g = gstSplit(l.qty * rate, gstRate, interState);
    if (!item?.hsn) warnings.push(`${item?.name ?? l.itemId}: HSN code is missing in the item master — HSN is compulsory on the portal.`);
    return {
      itemId: l.itemId, productName: item?.name ?? l.itemId,
      hsn: item?.hsn ?? "", qty: l.qty, unit: unitCode(item?.unit ?? "Nos"),
      taxable: g.taxable, gstRate, cgst: g.cgst, sgst: g.sgst, igst: g.igst,
    };
  });
  const fromPincode = pincodeOf(firm?.deliveryAddress || firm?.address || "", firm?.pincode);
  const toPincode = pincodeOf(customer?.address ?? "", customer?.pincode);
  if (!fromPincode) warnings.push("Your firm pincode was not found — check the address/pincode in Company Settings.");
  if (!toPincode) warnings.push("Customer pincode was not found — fill in the address/pincode in the customer master.");
  if (!customer?.gst) warnings.push("Customer GSTIN is missing — this will go as B2C / unregistered.");
  if (!dsp.vehicle || dsp.vehicle === "-") warnings.push("Vehicle number is missing — it is required for Part-B.");
  if (!dsp.ewayDistanceKm) warnings.push("Distance (km) is not filled in — validity is based on distance, it will have to be entered on the portal.");
  const taxableValue = r2(lines.reduce((s, l) => s + l.taxable, 0));
  const cgstValue = r2(lines.reduce((s, l) => s + l.cgst, 0));
  const sgstValue = r2(lines.reduce((s, l) => s + l.sgst, 0));
  const igstValue = r2(lines.reduce((s, l) => s + l.igst, 0));
  return {
    dispatchId: dsp.id,
    docNo: dsp.invoiceNumber || dsp.number,
    docDate: dsp.invoicedDate || dsp.date,
    fromGstin: firm?.gstin ?? "", fromName: firm?.name ?? "",
    fromAddress: firm?.deliveryAddress || firm?.address || "",
    fromPincode, fromStateCode,
    toGstin: customer?.gst || "URP", toName: customer?.name ?? "",
    toAddress: customer?.address ?? "", toPincode,
    toStateCode: (customer?.gst || "").slice(0, 2) || fromStateCode,
    interState, lines, taxableValue, cgstValue, sgstValue, igstValue,
    totalValue: r2(taxableValue + cgstValue + sgstValue + igstValue),
    transporterName: dsp.transporter === "-" ? "" : dsp.transporter,
    transporterId: dsp.transporterId ?? "",
    vehicleNo: (dsp.vehicle === "-" ? "" : dsp.vehicle).replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
    distanceKm: dsp.ewayDistanceKm ?? 0,
    lrNumber: dsp.lrNumber === "-" ? "" : dsp.lrNumber,
    warnings,
  };
}

const ddmmyyyy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

/** NIC e-way bill portal bulk-upload JSON (billLists format). */
export function ewayPortalJson(db: DB, dispatchId: string): string | null {
  const e = ewayDataForDispatch(db, dispatchId);
  if (!e) return null;
  const bill = {
    supplyType: "O", subSupplyType: 1, subSupplyDesc: "",
    docType: "INV", docNo: e.docNo, docDate: ddmmyyyy(e.docDate),
    fromGstin: e.fromGstin, fromTrdName: e.fromName,
    fromAddr1: e.fromAddress.slice(0, 120), fromAddr2: "",
    fromPlace: "", fromPincode: e.fromPincode ? Number(e.fromPincode) : 0,
    actFromStateCode: Number(e.fromStateCode) || 0,
    fromStateCode: Number(e.fromStateCode) || 0,
    toGstin: e.toGstin, toTrdName: e.toName,
    toAddr1: e.toAddress.slice(0, 120), toAddr2: "",
    toPlace: "", toPincode: e.toPincode ? Number(e.toPincode) : 0,
    actToStateCode: Number(e.toStateCode) || 0,
    toStateCode: Number(e.toStateCode) || 0,
    transactionType: 1, otherValue: 0,
    totalValue: e.taxableValue,
    cgstValue: e.cgstValue, sgstValue: e.sgstValue, igstValue: e.igstValue,
    cessValue: 0, cessNonAdvolValue: 0,
    totInvValue: e.totalValue,
    transMode: 1, transDistance: e.distanceKm,
    transporterName: e.transporterName, transporterId: e.transporterId,
    transDocNo: e.lrNumber, transDocDate: ddmmyyyy(e.docDate),
    vehicleNo: e.vehicleNo, vehicleType: "R",
    itemList: e.lines.map((l) => ({
      productName: l.productName, productDesc: l.productName,
      hsnCode: l.hsn ? Number(l.hsn) : 0,
      quantity: l.qty, qtyUnit: l.unit,
      taxableAmount: l.taxable,
      sgstRate: e.interState ? 0 : r2(l.gstRate / 2),
      cgstRate: e.interState ? 0 : r2(l.gstRate / 2),
      igstRate: e.interState ? l.gstRate : 0,
      cessRate: 0, cessAdvol: 0,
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
    ["Invoice Value (GST samet)", e.totalValue],
  ];
  if (e.warnings.length) rows.push([], ["Warnings"], ...e.warnings.map((w) => [w]));
  return rows;
}

/** Validity khatam hone wale / bina e-way bill wale dispatch. */
export function ewayAlerts(db: DB, today = todayISO()) {
  const missing = db.dispatches.filter((d) => ewayNeeded(db, d));
  const expiring = db.dispatches.filter((d) =>
    d.ewayBillNumber && d.ewayValidTill &&
    daysBetween(today, d.ewayValidTill) <= 1);
  return { missing, expiring };
}
