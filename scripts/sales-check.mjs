// Sales Order + E-way bill export test case (29 Dec 2026).
// Chalao: npm run test:sales
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-sales-"));
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/sales.ts", "lib/owner-control.ts",
  "--outDir", out, "--module", "commonjs", "--target", "es2022",
  "--esModuleInterop", "--skipLibCheck", "--strict", "false",
  "--moduleResolution", "node10",
], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) {
  const p = join(out, f);
  writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"'));
}
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const require = createRequire(import.meta.url);
const S = require(join(out, "sales.js"));
const A = require(join(out, "accounting.js"));
const OC = require(join(out, "owner-control.js"));
const { validateTransition, maskForRole } = require(join(out, "server-state.js"));
const { seedDB } = require(join(out, "seed.js"));
const { normalizeDB } = require(join(out, "phase2.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const base = (niche = "auto-parts") => normalizeDB(seedDB(niche));
const clone = (db) => JSON.parse(JSON.stringify(db));

console.log("1. Seed sales orders — teeno niche");
for (const niche of ["auto-parts", "cycle-parts", "fasteners"]) {
  const db = base(niche);
  check(`${niche}: 4 sales order (pending/partial/overdue/rejected)`,
    db.salesOrders.length === 4 &&
    db.salesOrders.some((o) => o.status === "Pending") &&
    db.salesOrders.some((o) => o.status === "Partially Dispatched") &&
    db.salesOrders.some((o) => o.status === "Rejected"));
  check(`${niche}: validateTransition seed pass`,
    validateTransition(db, clone(db), "manager") === null,
    validateTransition(db, clone(db), "manager") ?? "");
  const book = S.orderBook(db);
  check(`${niche}: order book pending value > 0, overdue hai`,
    book.pendingValue > 0 && book.overdue.length >= 1,
    JSON.stringify({ pv: book.pendingValue, od: book.overdue.length }));
}

console.log("2. Partial dispatch hisaab");
{
  const db = base();
  const so1 = db.salesOrders.find((o) => o.number === "SO-001");
  check("SO-001 partial: 6/10 gaya, pending value sahi",
    so1.lines[0].dispatchedQty === 6 &&
    S.orderPendingTaxable(so1) === Math.round(4 * so1.lines[0].rate * 100) / 100);
  const before = clone(db);
  const err = S.applyDispatchToOrder(so1, [{ itemId: so1.lines[0].itemId, qty: 4 }]);
  check("Baaki 4 dispatch — order Completed", err === null && so1.status === "Completed", err ?? so1.status);
  const so3 = db.salesOrders.find((o) => o.number === "SO-003");
  const over = S.applyDispatchToOrder(so3, [{ itemId: so3.lines[0].itemId, qty: 99 }]);
  check("Order qty se zyada dispatch block", !!over && /cannot exceed/.test(over), over ?? "null");
  const so4 = db.salesOrders.find((o) => o.number === "SO-004");
  const rej = S.applyDispatchToOrder(so4, [{ itemId: so4.lines[0].itemId, qty: 1 }]);
  check("Rejected order par dispatch block", !!rej && /Rejected/.test(rej), rej ?? "null");
  check("Completed order validate pass",
    validateTransition(before, db, "manager") === null,
    validateTransition(before, db, "manager") ?? "");
}

console.log("3. Reject/cancel reason compulsory (server)");
{
  const db = base();
  const bad = clone(db);
  const o = bad.salesOrders.find((x) => x.number === "SO-003");
  o.status = "Cancelled"; delete o.closeReason;
  check("Bina reason cancel block",
    /reason is compulsory/.test(validateTransition(db, bad, "manager") ?? ""),
    validateTransition(db, bad, "manager") ?? "null");
  const bad2 = clone(db);
  bad2.salesOrders[0].lines[0].dispatchedQty = 999;
  check("Dispatched > order qty server block",
    /cannot exceed/.test(validateTransition(db, bad2, "manager") ?? ""),
    validateTransition(db, bad2, "manager") ?? "null");
}

console.log("4. Order se tax invoice + advance adjustment");
{
  const db = base();
  const prev = clone(db);
  const so1 = db.salesOrders.find((o) => o.number === "SO-001");
  const dispatched = S.orderDispatchedTaxable(so1);
  const r = S.invoiceOrderDispatches(db, so1.id);
  check("Order se invoice bana", !("error" in r), JSON.stringify(r).slice(0, 200));
  const dsp = db.dispatches.find((d) => d.number === "DSP-001");
  const v = A.saleVoucherFor(db, dsp.id);
  check("Draft debit=credit", A.validateVoucher(db, v) === null && v.status === "Draft");
  check("Advance adjust hua (balance ghata)",
    r.advanceAdjusted > 0 && S.advanceBalance(so1) === 50000 - r.advanceAdjusted &&
    dsp.invoice.advance === r.advanceAdjusted);
  check("Invoiced taxable track hua", so1.invoicedTaxable === dispatched);
  check("Server naya invoice maanta hai", validateTransition(prev, db, "manager") === null,
    validateTransition(prev, db, "manager") ?? "");
  check("Order se dobara invoice nahi", "error" in S.invoiceOrderDispatches(db, so1.id));
  check("Dispatch se bhi dobara nahi",
    /cannot be billed twice/.test(S.createDispatchInvoice(db, dsp.id).error ?? ""));
  const count = db.vouchers.length;
  A.runAccountingAuto(db); A.runAccountingAuto(db);
  check("Auto accounting doosra bill nahi banata", db.vouchers.length === count &&
    db.vouchers.filter((x) => x.sourceId === dsp.id && x.type === "Sales Invoice").length === 1);
}

console.log("5. Bill ka rate, GST aur double-bill rok");
const line = (db, dspId, code) => A.saleVoucherFor(db, dspId).lines
  .filter((l) => A.accById(db, l.accountId)?.code === code).reduce((s, l) => r2(s + l.debit + l.credit), 0);
const r2 = (n) => Math.round(n * 100) / 100;
/** Naya order + dispatch, bina seed ke ankon par tike. */
const sell = (db, lines, { customer = 0, orderLines = lines, sent = lines, advance = 0 } = {}) => {
  const c = db.customers[customer];
  const order = { id: "so-t", number: "SO-T", date: "2026-12-01", customerId: c.id, customerOrderNumber: "T-1",
    deliveryDate: "2026-12-31", lines: orderLines.map((l) => ({ ...l, dispatchedQty: 0 })),
    status: "Pending", advanceReceived: advance, advanceAdjusted: 0, invoicedTaxable: 0 };
  db.salesOrders.unshift(order);
  const add = (n, ls) => {
    const err = S.applyDispatchToOrder(order, ls);
    if (err) throw new Error(err);
    const d = { id: "dsp-t" + n, number: "DSP-T" + n, date: "2026-12-02", customerId: c.id, orderNumber: "T-1",
      lines: ls.map((l) => ({ ...l, serials: [] })), transporter: "-", lrNumber: "-", vehicle: "PB10AB1234",
      invoiced: false, salesOrderId: order.id };
    db.dispatches.unshift(d); return d;
  };
  return { order, add, dsp: add(1, sent) };
};
{
  const db = base();
  const [p1, p2] = db.items.filter((i) => i.hsn);
  const { dsp } = sell(db, [{ itemId: p1.id, qty: 20, rate: 500, gstRate: 12 }]);
  S.createDispatchInvoice(db, dsp.id);
  A.runAccountingAuto(db);
  check("20 × ₹500 + 12% = ₹11,200 (item rate / 18% ka andaaza nahi)",
    dsp.invoice.total === 11200 && line(db, dsp.id, "4001") === 10000 &&
    line(db, dsp.id, "2101") === 600 && line(db, dsp.id, "2102") === 600,
    JSON.stringify(dsp.invoice));

  const mix = base();
  const m = sell(mix, [{ itemId: p1.id, qty: 3, rate: 33.33, gstRate: 5 }, { itemId: p2.id, qty: 10, rate: 100, gstRate: 18 }]);
  S.createDispatchInvoice(mix, m.dsp.id);
  const mv = A.saleVoucherFor(mix, m.dsp.id), mi = m.dsp.invoice;
  check("Do GST rate: alag-alag line, average nahi", mi.taxable === 1099.99 && r2(mi.cgst + mi.sgst) === 185 &&
    mv.lines.filter((l) => l.gstRate === 5).length === 3 && mv.lines.filter((l) => l.gstRate === 18).length === 3,
    JSON.stringify(mi));
  check("Round-off ke saath voucher barabar, total poora rupaya", mi.total === 1285 && mi.roundOff === 0.01 &&
    A.validateVoucher(mix, mv) === null);

  const out = base();
  out.customers[0].gst = "06ABCDE1234F1Z5";
  const o = sell(out, [{ itemId: p1.id, qty: 10, rate: 100, gstRate: 18 }]);
  S.createDispatchInvoice(out, o.dsp.id);
  check("Doosra state: sirf IGST", o.dsp.invoice.igst === 180 && o.dsp.invoice.cgst === 0 && line(out, o.dsp.id, "2103") === 180);

  const b2c = base();
  Object.assign(b2c.customers[0], { gst: "", stateCode: "07" });
  const u = sell(b2c, [{ itemId: p1.id, qty: 10, rate: 100, gstRate: 18 }]);
  S.createDispatchInvoice(b2c, u.dsp.id);
  check("Bina GSTIN, doosra state: IGST", u.dsp.invoice.igst === 180);

  const firm = base();
  firm.firms.push({ ...firm.firms[0], id: "firm-hr", name: "Haryana Unit", gstin: "06DEMOA0000A1Z5", state: "Haryana", stateCode: "06", isDefault: false });
  const h = sell(firm, [{ itemId: p1.id, qty: 10, rate: 100, gstRate: 18 }]);
  h.dsp.firmId = "firm-hr";
  S.createDispatchInvoice(firm, h.dsp.id);
  check("GST us company ke state se jisne maal bheja", h.dsp.invoice.igst === 180 && h.dsp.invoice.firm.name === "Haryana Unit");

  const part = base();
  const q = sell(part, null, { orderLines: [{ itemId: p1.id, qty: 10, rate: 100, gstRate: 18 }],
    sent: [{ itemId: p1.id, qty: 4, rate: 100, gstRate: 18 }], advance: 600 });
  S.createDispatchInvoice(part, q.dsp.id);
  const second = q.add(2, [{ itemId: p1.id, qty: 6, rate: 100, gstRate: 18 }]);
  S.createDispatchInvoice(part, second.id);
  check("Aadha-aadha dispatch: do bill, kul utna hi, advance ek baar",
    q.dsp.invoice.total === 472 && second.invoice.total === 708 && q.order.invoicedTaxable === 1000 &&
    q.dsp.invoice.advance === 472 && second.invoice.advance === 128 && q.order.advanceAdjusted === 600);
  check("Invoice number apne aap agla", q.dsp.invoiceNumber === "INV-2026-116" && second.invoiceNumber === "INV-2026-117", // 115 = seed ki scrap bikri
    `${q.dsp.invoiceNumber} ${second.invoiceNumber}`);

  const g = base();
  const [ga, gb] = g.grades;
  const gs = sell(g, null, { orderLines: [{ itemId: p1.id, qty: 5, rate: 900, gstRate: 18, gradeId: ga.id }, { itemId: p1.id, qty: 5, rate: 400, gstRate: 18, gradeId: gb.id }],
    sent: [{ itemId: p1.id, qty: 5, gradeId: gb.id }] });
  S.createDispatchInvoice(g, gs.dsp.id);
  check("B grade gaya to B ka rate aur B ki order line", gs.dsp.invoice.taxable === 2000 &&
    gs.order.lines[0].dispatchedQty === 0 && gs.order.lines[1].dispatchedQty === 5);

  const none = base();
  none.dispatches.unshift({ id: "nr", number: "DSP-NR", date: "2026-12-02", customerId: none.customers[0].id, orderNumber: "x",
    lines: [{ itemId: p1.id, qty: 2, serials: [] }], transporter: "-", lrNumber: "-", vehicle: "-", invoiced: false });
  check("Rate nahi to bill nahi", /enter the rate/.test(S.createDispatchInvoice(none, "nr").error ?? ""));
  const okRate = S.createDispatchInvoice(none, "nr", { rates: { 0: 250 } });
  check("Manager ka bhara rate lagta hai", okRate.dispatch?.invoice.taxable === 500, okRate.error);

  const nohsn = base();
  nohsn.items.find((i) => i.id === p1.id).hsn = "";
  const nh = sell(nohsn, [{ itemId: p1.id, qty: 1, rate: 100, gstRate: 18 }]);
  check("HSN ke bina bill nahi", /HSN/.test(S.createDispatchInvoice(nohsn, nh.dsp.id).error ?? ""));

  // Purana data: poore order ka draft pehle se bana hai
  const old = base();
  const od = sell(old, [{ itemId: p1.id, qty: 10, rate: 100, gstRate: 18 }]);
  const party = A.ensurePartyAccount(old, "Customer", old.customers[0].id, old.customers[0].name, old.customers[0].gst);
  old.vouchers.unshift({ id: "v-old", number: "SI-900", type: "Sales Invoice", date: "2026-12-02", partyAccountId: party.id, narration: "old",
    lines: A.salesInvoiceLines(old, party, 1000, 18, false), status: "Draft", source: "SalesOrder", sourceId: od.order.id });
  od.order.invoicedTaxable = 1000;
  check("Purana order-level bill ho to dobara nahi", /already billed in SI-900/.test(S.createDispatchInvoice(old, od.dsp.id).error ?? ""));
  check("Woh draft hatao to order ka hisaab wapas, phir bill banta hai",
    S.deleteDraftVoucher(old, "v-old") === null && od.order.invoicedTaxable === 0 && !("error" in S.createDispatchInvoice(old, od.dsp.id)));
}

console.log("5b. Server invoice ki jaanch khud karta hai");
{
  const prev = base();
  const good = clone(prev);
  const id = good.dispatches.find((d) => d.number === "DSP-001").id;
  S.createDispatchInvoice(good, id);
  const tryIt = (fn, from = prev, role = "manager") => {
    const x = clone(good); fn(x, x.dispatches.find((d) => d.id === id));
    return validateTransition(from, x, role) ?? "";
  };
  check("Sahi invoice pass", tryIt(() => {}) === "", tryIt(() => {}));
  check("Total badla to block", /do not match/.test(tryIt((x, d) => { d.invoice.total += 1000; })));
  check("Rate badla to block", tryIt((x, d) => { d.invoice.lines[0].rate = 1; }) !== "");
  check("Bina invoice copy ke 'invoiced' block", /create the tax invoice/.test(tryIt((x, d) => { delete d.invoice; })));
  check("Duplicate invoice number block", /already used/.test(tryIt((x, d) => { d.invoiceNumber = "INV-2026-114"; })));
  check("17 akshar ka number block", /16 characters/.test(tryIt((x, d) => { d.invoiceNumber = "A".repeat(17); })));
  check("Ek dispatch ke do voucher block", /billed twice/.test(tryIt((x) => {
    const v = A.saleVoucherFor(x, id);
    x.vouchers.unshift({ ...clone(v), id: "dup", number: "SI-999", source: "GradeSale" });
  })));
  check("Purane tab se order-level bill block", /per dispatch/.test(tryIt((x) => {
    x.vouchers.unshift({ ...clone(A.saleVoucherFor(x, id)), id: "dup", number: "SI-999", source: "SalesOrder" });
  })));
  check("Bana hua invoice badal nahi sakta", /already raised/.test(tryIt((x, d) => { d.invoice.customer.name = "X"; }, good)) &&
    /already raised/.test(tryIt((x, d) => { d.invoiced = false; }, good)));
  check("Manager ke alawa invoice block", validateTransition(prev, clone(good), "purchase") !== null);
  const masked = maskForRole(clone(good), "store_keeper");
  check("Store keeper ko invoice copy nahi jaati", masked.dispatches.every((d) => !d.invoice));
  check("Gaadi e-way number se pehle theek ho sakti hai, baad mein nahi",
    tryIt((x, d) => { d.vehicle = "PB11ZZ0001"; }, good) === "" &&
    (() => { const w = clone(good); w.dispatches.find((d) => d.id === id).ewayBillNumber = "123456789012";
      const y = clone(w); y.dispatches.find((d) => d.id === id).vehicle = "PB11ZZ0001";
      return validateTransition(w, y, "manager") !== null; })());
}

console.log("5c. E-way data invoice se + NIC portal JSON");
{
  const db = base();
  const dsp = db.dispatches.find((d) => d.number === "DSP-001");
  check("Invoice se pehle e-way file nahi", S.ewayPortalJson(db, dsp.id) === null &&
    /tax invoice first/.test(S.ewayDataForDispatch(db, dsp.id).errors.join()));
  S.createDispatchInvoice(db, dsp.id);
  const data = S.ewayDataForDispatch(db, dsp.id);
  check("E-way data: from/to GSTIN, pincode, shehar, vehicle",
    data.fromGstin.length >= 10 && data.toGstin.length >= 10 &&
    /^\d{6}$/.test(data.fromPincode) && /^\d{6}$/.test(data.toPincode) &&
    data.fromPlace === "Ludhiana" && data.toPlace === "Ludhiana" &&
    data.vehicleNo === "PB10GH3456", JSON.stringify(data).slice(0, 500));
  check("Total = taxable + GST + round-off, invoice ke barabar",
    Math.abs(data.totalValue - (data.taxableValue + data.cgstValue + data.sgstValue + data.igstValue + data.otherValue)) < 0.01 &&
    data.totalValue === dsp.invoice.total);
  const json = JSON.parse(S.ewayPortalJson(db, dsp.id));
  const bill = json.billLists[0];
  check("Portal JSON format: version + billLists + supply/doc fields",
    json.version && bill.supplyType === "O" && bill.docType === "INV" && bill.docNo === dsp.invoiceNumber &&
    /^\d{2}\/\d{2}\/\d{4}$/.test(bill.docDate) && bill.fromGstin === data.fromGstin && bill.toGstin === data.toGstin &&
    bill.vehicleNo === "PB10GH3456" && bill.transDistance === 320 && bill.transType === 1 && bill.actualFromStateCode === 3);
  check("Portal JSON itemList: HSN number, qtyUnit, rates",
    bill.itemList.length === data.lines.length &&
    bill.itemList[0].hsnCode > 0 && bill.itemList[0].qtyUnit &&
    bill.itemList[0].cgstRate === 9 && bill.itemList[0].sgstRate === 9 &&
    bill.totInvValue === data.totalValue, JSON.stringify(bill.itemList));
  const rows = S.ewayCsvRows(db, dsp.id);
  check("Excel/CSV rows bane, portal note saaf",
    rows.length > 8 && /to be generated on the portal/.test(String(rows[0][0])));
  check("Address se shehar", S.placeOf("Plot 4, Focal Point, Ludhiana, Punjab - 141010") === "Ludhiana" &&
    S.placeOf("GT Road, Mandi Gobindgarh 147301, India") === "Mandi Gobindgarh");
}

console.log("6. ₹50,000 warning + validity alert + Owner Control");
{
  const db = base();
  const dsp1 = db.dispatches.find((d) => d.number === "DSP-001");
  const dsp2 = db.dispatches.find((d) => d.number === "DSP-002");
  check("DSP-001 value > 50,000, bill number nahi — e-way zaroori",
    S.dispatchValue(db, dsp1) > 50000 && S.ewayNeeded(db, dsp1),
    String(S.dispatchValue(db, dsp1)));
  check("DSP-002 bill number hai — warning nahi", !S.ewayNeeded(db, dsp2));
  const alerts = S.ewayAlerts(db);
  check("Validity alert: DSP-002 kal khatam",
    alerts.expiring.some((d) => d.number === "DSP-002") &&
    alerts.missing.some((d) => d.number === "DSP-001"));
  const tower = OC.controlTower(db);
  check("Owner Control: e-way missing laal row",
    tower.some((t) => t.key === "eway-missing" && t.tone === "red"));
  check("Owner Control: e-way expiry row", tower.some((t) => t.key === "eway-expiry"));
  check("Owner Control: order overdue laal row",
    tower.some((t) => t.key === "order-overdue" && t.tone === "red"));
  // Chhota dispatch: warning nahi aani chahiye
  const small = clone(db);
  small.dispatches[0].lines = [{ itemId: small.dispatches[0].lines[0].itemId, qty: 1, serials: [], rate: 1000, gstRate: 18 }];
  check("₹50,000 se neeche warning nahi", !S.ewayNeeded(small, small.dispatches[0]),
    String(S.dispatchValue(small, small.dispatches[0])));
}

console.log("7. Role masking — sales order Manager-only");
{
  const db = base();
  for (const role of ["store_keeper", "purchase"]) {
    const masked = maskForRole(clone(db), role);
    check(`${role}: salesOrders khaali`, (masked.salesOrders ?? []).length === 0);
  }
  const mgr = maskForRole(clone(db), "manager");
  check("manager: salesOrders dikhte hain", mgr.salesOrders.length === 4);
}

console.log(`\nSales/E-way tests: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
