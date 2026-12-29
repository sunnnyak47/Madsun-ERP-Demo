// Sales Order + E-way bill export test case (29 Dec 2026).
// Chalao: npm run test:sales
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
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

console.log("4. Order se invoice draft + advance adjustment");
{
  const db = base();
  const so1 = db.salesOrders.find((o) => o.number === "SO-001");
  const dispatched = S.orderDispatchedTaxable(so1);
  const r = S.salesInvoiceDraftFromOrder(db, so1.id);
  check("Invoice draft bana", !("error" in r), JSON.stringify(r).slice(0, 200));
  if (!("error" in r)) {
    const dr = r.voucher.lines.reduce((s, l) => s + l.debit, 0);
    const cr = r.voucher.lines.reduce((s, l) => s + l.credit, 0);
    check("Draft debit=credit", Math.abs(dr - cr) < 0.01, `${dr} vs ${cr}`);
    check("Advance adjust hua (balance ghata)",
      r.advanceAdjusted > 0 && S.advanceBalance(so1) === 50000 - r.advanceAdjusted,
      `adj ${r.advanceAdjusted} bal ${S.advanceBalance(so1)}`);
    check("Invoiced taxable track hua", so1.invoicedTaxable === dispatched);
    const again = S.salesInvoiceDraftFromOrder(db, so1.id);
    check("Dobara draft nahi (duplicate block)", "error" in again, JSON.stringify(again).slice(0, 120));
  }
}

console.log("5. E-way bill data + NIC portal JSON");
{
  const db = base();
  const dsp = db.dispatches.find((d) => d.number === "DSP-001");
  const data = S.ewayDataForDispatch(db, dsp.id);
  check("E-way data: from/to GSTIN, pincode, vehicle",
    data.fromGstin.length >= 10 && data.toGstin.length >= 10 &&
    /^\d{6}$/.test(data.fromPincode) && /^\d{6}$/.test(data.toPincode) &&
    data.vehicleNo === "PB10GH3456", JSON.stringify(data).slice(0, 300));
  check("HSN item master se aaya", data.lines.every((l) => l.hsn), JSON.stringify(data.lines));
  check("Total = taxable + GST",
    Math.abs(data.totalValue - (data.taxableValue + data.cgstValue + data.sgstValue + data.igstValue)) < 0.01);
  const json = JSON.parse(S.ewayPortalJson(db, dsp.id));
  const bill = json.billLists[0];
  check("Portal JSON format: version + billLists + supply/doc fields",
    json.version && Array.isArray(json.billLists) &&
    bill.supplyType === "O" && bill.docType === "INV" &&
    /^\d{2}\/\d{2}\/\d{4}$/.test(bill.docDate) &&
    bill.fromGstin === data.fromGstin && bill.toGstin === data.toGstin &&
    bill.vehicleNo === "PB10GH3456" && bill.transDistance === 320);
  check("Portal JSON itemList: HSN number, qtyUnit, rates",
    bill.itemList.length === data.lines.length &&
    bill.itemList[0].hsnCode > 0 && bill.itemList[0].qtyUnit &&
    bill.itemList[0].cgstRate === 9 && bill.itemList[0].sgstRate === 9 &&
    bill.totInvValue === data.totalValue, JSON.stringify(bill.itemList));
  const rows = S.ewayCsvRows(db, dsp.id);
  check("Excel/CSV rows bane, portal note saaf",
    rows.length > 8 && /to be generated on the portal/.test(String(rows[0][0])));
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
