// Forging Pack test case (29 Dec 2026) — client ke confirmed points.
// Chalao: npm run test:forging
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-forging-"));
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/forging.ts", "lib/forging-modules.ts", "lib/returns.ts",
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
const F = require(join(out, "forging.js"));
const M = require(join(out, "forging-modules.js"));
const R = require(join(out, "returns.js"));
/** B/C ka rate ab item ke saath hai, poori factory ka ek rate nahi. */
const rate = (db, itemId, code, value, customerId) => M.setCustomerGradeRate(db, { customerId, itemId, gradeId: grade(db, code).id, rate: value, createdBy: "test" });
const { validateTransition, maskForRole } = require(join(out, "server-state.js"));
const { seedDB } = require(join(out, "seed.js"));
const { normalizeDB } = require(join(out, "phase2.js"));
const A = require(join(out, "accounting.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const base = (niche = "auto-parts") => normalizeDB(seedDB(niche));
const clone = (db) => JSON.parse(JSON.stringify(db));
const grade = (db, code) => db.grades.find((g) => g.code === code);
const batchItem = (db) => db.items.find((i) => i.id === db.forgingBatches[0].outputItemId);
const scrapItem = (db) => db.items.find((i) => i.forgingKind === "Scrap");

console.log("1. Seed — teeno niche forging data");
for (const niche of ["auto-parts", "cycle-parts", "fasteners"]) {
  const db = base(niche);
  const b = db.forgingBatches[0];
  check(`${niche}: 700 kg batch, A/B/C grade output`,
    b && b.issueKg === 700 && b.outputs.length === 3 &&
    b.outputs.map((o) => o.qty).join(",") === "180,35,15");
  check(`${niche}: weight balance 700 = 644 + 32 scrap + 9 dust + 15 burning`,
    b.varianceKg === 0 && b.scrapKg === 32 && b.dustKg === 9 && b.burningLossKg === 15);
  check(`${niche}: grade stock A 180 / B 35 / C 15`,
    F.gradeStockOf(db, b.outputItemId, grade(db, "A").id).qty === 180 &&
    F.gradeStockOf(db, b.outputItemId, grade(db, "B").id).qty === 35 &&
    F.gradeStockOf(db, b.outputItemId, grade(db, "C").id).qty === 15);
  check(`${niche}: packing rule 100 piece = 1 bori, batch par bori nahi kat-ti`,
    db.packingRules.some((r) => r.active && r.piecesPerPack === 100) &&
    !b.packingQty);
  check(`${niche}: validateTransition seed pass`,
    validateTransition(db, clone(db), "manager") === null,
    validateTransition(db, clone(db), "manager") ?? "");
  const tb = A.trialBalance(db);
  check(`${niche}: trial balance tally`, Math.abs(tb.totalDebit - tb.totalCredit) < 0.01,
    `${tb.totalDebit} vs ${tb.totalCredit}`);
}

console.log("2. Production ek entry — weight balance + byproduct + journal");
{
  const db = base();
  const prev2 = clone(db);
  const b0 = db.forgingBatches[0];
  const rawBefore = F.itemStockOf(db, b0.rawItemId);
  const scrapBefore = F.itemStockOf(db, scrapItem(db).id);
  const dust = db.items.find((i) => i.forgingKind === "Iron Dust");
  const dustBefore = F.itemStockOf(db, dust.id);
  const r = F.postForgingBatch(db, {
    rawItemId: b0.rawItemId, issueKg: 700, outputItemId: b0.outputItemId,
    outputs: [
      { gradeId: grade(db, "A").id, qty: 200 },
      { gradeId: grade(db, "B").id, qty: 30 },
      { gradeId: grade(db, "C").id, qty: 10 },
    ],
    scrapItemId: scrapItem(db).id, scrapKg: 14,
    dustItemId: dust.id, dustKg: 4, burningLossKg: 10,
  });
  check("batch save (240 pc × 2.8 = 672 + 14 + 4 + 10 = 700)", !("error" in r),
    "error" in r ? r.error : "");
  check("raw stock 700 kg kam", F.itemStockOf(db, b0.rawItemId) === rawBefore - 700);
  check("scrap byproduct stock plus", F.itemStockOf(db, scrapItem(db).id) === scrapBefore + 14);
  check("iron dust stock plus", F.itemStockOf(db, dust.id) === dustBefore + 4);
  check("grade stock badha A 380 / B 65 / C 25",
    F.gradeStockOf(db, b0.outputItemId, grade(db, "A").id).qty === 380 &&
    F.gradeStockOf(db, b0.outputItemId, grade(db, "B").id).qty === 65 &&
    F.gradeStockOf(db, b0.outputItemId, grade(db, "C").id).qty === 25);
  const j = r.journal;
  const dr = j.lines.reduce((s, l) => s + l.debit, 0);
  const cr = j.lines.reduce((s, l) => s + l.credit, 0);
  check("journal draft balance, burning loss line, packing yahan nahi",
    j && j.status === "Draft" && Math.abs(dr - cr) < 0.01 &&
    j.lines.some((l) => A.accById(db, l.accountId)?.code === "5007" && l.debit > 0) &&
    j.lines.some((l) => A.accById(db, l.accountId)?.code === "5008" && l.debit > 0) === false);
  check("batch par bori nahi kat-ti", !r.batch.packingQty);
  const val = (code) => r.batch.outputs.find((o) => o.gradeId === grade(db, code).id);
  check("B/C ki keemat A se kam, aur kul lagat poori", val("B").value / 30 < val("A").value / 200 && val("C").value / 10 < val("A").value / 200, JSON.stringify(r.batch.outputs));

  db.ledger.push({ id: "led-test-open", date: "2026-12-29", itemId: b0.rawItemId,
    docNumber: "OPEN-TEST", type: "Opening Stock", qtyIn: 2000, qtyOut: 0, note: "test" });
  const bad = F.postForgingBatch(clone(db), {
    rawItemId: b0.rawItemId, issueKg: 700, outputItemId: b0.outputItemId,
    outputs: [{ gradeId: grade(db, "A").id, qty: 100 }],
    scrapItemId: scrapItem(db).id, scrapKg: 10, burningLossKg: 10,
  });
  check("weight farak zyada to WARNING block",
    "error" in bad && /WARNING/.test(bad.error), JSON.stringify(bad));
  const confirmed = F.postForgingBatch(db, {
    rawItemId: b0.rawItemId, issueKg: 700, outputItemId: b0.outputItemId,
    outputs: [{ gradeId: grade(db, "A").id, qty: 100 }],
    scrapItemId: scrapItem(db).id, scrapKg: 10, burningLossKg: 10,
    confirmVariance: true,
  });
  check("confirm karne par farak ke saath save", !("error" in confirmed));
  check("validateTransition batch ke baad pass",
    validateTransition(prev2, db, "manager") === null,
    validateTransition(prev2, db, "manager") ?? "");
}

console.log("3. Grade configurable D/E + BOM auto");
{
  const db = base();
  const r = F.addGrade(db, "D", "D — Fourth / Rejection", 100, 180, true);
  check("nayi grade D bani", !("error" in r) && grade(db, "D").isRejection);
  check("duplicate grade code block", "error" in F.addGrade(db, "D", "dup"));
  const out = batchItem(db);
  const calc = F.bomForgingCalc(db, out.id, 200);
  check("BOM auto: raw kam, scrap/dust plus, bori 2",
    calc.consumption.length > 0 &&
    calc.byproducts.some((x) => x.qty === 70) &&
    calc.packing.some((x) => x.qty === 2),
    JSON.stringify(calc));
}

console.log("4. Grade sale / rejection resale / return / scrap");
{
  const db = base();
  const prev4 = clone(db);
  const out = batchItem(db);
  const cust = db.customers[0];
  const bori = db.items.find((i) => i.id === db.packingRules[0].packingItemId);
  const boriBefore = F.itemStockOf(db, bori.id);
  check("B ka rate tay nahi to bikri ruke", "error" in F.recordGradeSale(clone(db), { customerId: cust.id, itemId: out.id, gradeId: grade(db, "B").id, qty: 20 }));
  rate(db, out.id, "B", 120);
  const sale = F.recordGradeSale(db, {
    customerId: cust.id, itemId: out.id, gradeId: grade(db, "B").id,
    qty: 20, vehicle: "PB10AB1234",
  });
  check("B grade resale dispatch + invoice draft",
    !("error" in sale) && sale.dispatch.lines[0].gradeId === grade(db, "B").id &&
    sale.invoice.type === "Sales Invoice" && sale.invoice.status === "Draft");
  check("grade sale ka ek hi bill, auto accounting ke baad bhi",
    sale.dispatch.invoiced && !!sale.dispatch.invoiceNumber && (A.runAccountingAuto(db), A.runAccountingAuto(db),
    db.vouchers.filter((v) => v.sourceId === sale.dispatch.id && v.type === "Sales Invoice").length === 1));
  check("B stock 35→15, A waisa hi 180",
    F.gradeStockOf(db, out.id, grade(db, "B").id).qty === 15 &&
    F.gradeStockOf(db, out.id, grade(db, "A").id).qty === 180);
  check("invoice rejection sales account 4005 mein",
    sale.invoice.lines.some((l) => A.accById(db, l.accountId)?.code === "4005"));
  check("bori counting dispatch par (20 pc = 1 bori), stock kam",
    sale.bags === 1 && sale.dispatch.lines[0].packingQty === 1 &&
    F.itemStockOf(db, bori.id) === boriBefore - 1);
  check("packing expense draft bana",
    db.vouchers.some((v) => v.source === "Packing" && v.status === "Draft"));
  check("grade stock se zyada sale block",
    "error" in F.recordGradeSale(db, {
      customerId: cust.id, itemId: out.id, gradeId: grade(db, "B").id, qty: 99,
    }));

  const key = R.returnableLines(db, cust.id).find((x) => x.dispatch.id === sale.dispatch.id).key;
  check("jitna gaya usse zyada wapas nahi", "error" in R.recordReturn(clone(db), { key, qty: 21, reason: "x" }));
  const ret = R.recordReturn(db, { key, qty: 5, reason: "Customer ne reject kiya" });
  check("return pehle inspection mein, stock abhi 15", !("error" in ret) && ret.salesReturn.status === "Inspection" &&
    F.gradeStockOf(db, out.id, grade(db, "B").id).qty === 15, JSON.stringify(ret));
  check("credit note bill ke rate par, bill number ke saath", ret.creditNote.type === "Credit Note" && ret.creditNote.narration.includes(sale.dispatch.invoiceNumber) &&
    Math.abs(ret.creditNote.lines.find((l) => A.accById(db, l.accountId)?.code === "4005").debit - 600) < 0.01, JSON.stringify(ret.creditNote.lines));
  const beforeCheck = clone(db);
  check("return ka save server se paas", validateTransition(prev4, clone(db), "manager") === null, validateTransition(prev4, clone(db), "manager") ?? "");
  const wrong = R.decideReturn(db, ret.salesReturn.id, { to: "stock" });
  check("dekhne ke baad B stock 20", !wrong && F.gradeStockOf(db, out.id, grade(db, "B").id).qty === 20, wrong);
  check("Store Keeper ka faisla server se paas", validateTransition(beforeCheck, clone(db), "store_keeper") === null, validateTransition(beforeCheck, clone(db), "store_keeper") ?? "");
  const fake = clone(beforeCheck); fake.salesReturns[0].status = "To Stock";
  check("server: bina stock entry ke To Stock nahi", /stock does not match/.test(validateTransition(beforeCheck, fake, "manager") ?? ""));
  const made = R.runReturnAccounts(db);
  check("lagat bikri se wapas, ek hi baar", made.length === 1 && R.runReturnAccounts(db).length === 0 && db.vouchers.filter((v) => v.source === "GradeReturnCOGS").length === 1);
  check("dobara faisla nahi", /already decided/.test(R.decideReturn(db, ret.salesReturn.id, { to: "scrap" }) ?? ""));
  const scr = clone(beforeCheck), scrapAt = F.itemStockOf(scr, scrapItem(scr).id);
  check("return scrap: 5 piece = 14 kg, grade stock wahi", !R.decideReturn(scr, ret.salesReturn.id, { to: "scrap" }) && Math.abs(F.itemStockOf(scr, scrapItem(scr).id) - scrapAt - 14) < 0.01 &&
    F.gradeStockOf(scr, out.id, grade(scr, "B").id).qty === 15 && validateTransition(beforeCheck, clone(scr), "manager") === null, validateTransition(beforeCheck, clone(scr), "manager") ?? "");

  const q = F.transferGradeQuality(db, {
    itemId: out.id, fromGradeId: grade(db, "A").id, toGradeId: grade(db, "C").id,
    qty: 10, reason: "QC mein crack mila",
  });
  check("quality transfer A 180→170, C 15→25, loss draft",
    !("error" in q) && F.gradeStockOf(db, out.id, grade(db, "A").id).qty === 170 &&
    F.gradeStockOf(db, out.id, grade(db, "C").id).qty === 25 && q.loss > 0, JSON.stringify(q.loss));
  check("server: grade badalna sirf Manager", /Only the Manager/.test(validateTransition(prev4, clone(db), "store_keeper") ?? ""), validateTransition(prev4, clone(db), "store_keeper") ?? "");

  const scrapBefore = F.itemStockOf(db, scrapItem(db).id);
  const sc = F.transferGradeToScrap(db, {
    itemId: out.id, gradeId: grade(db, "C").id, qty: 25,
    scrapItemId: scrapItem(db).id, scrapRatePerKg: 32,
    reason: "C grade bik nahi raha",
  });
  check("scrap transfer: C 25→0, scrap 70 kg plus alag rate par",
    !("error" in sc) && sc.scrapKg === 70 && sc.scrapValue === 2240 &&
    F.gradeStockOf(db, out.id, grade(db, "C").id).qty === 0 &&
    F.itemStockOf(db, scrapItem(db).id) === scrapBefore + 70);
  check("validateTransition sale/return/scrap ke baad pass",
    validateTransition(beforeCheck, db, "manager") === null,
    validateTransition(beforeCheck, db, "manager") ?? "");
}

console.log("5. Bill correction A ki jagah B");
{
  const db = base();
  const out = batchItem(db);
  const cust = db.customers[0];
  // Galti: asli A gaya, bill B ka kata.
  rate(db, out.id, "B", 120); rate(db, out.id, "A", 250);
  const sale = F.recordGradeSale(db, {
    customerId: cust.id, itemId: out.id, gradeId: grade(db, "B").id, qty: 10,
  });
  const note = (d, r) => d.vouchers.find((v) => v.id === r.correction?.journalVoucherId);
  const prev = clone(db);
  check("reason bina correction block",
    "error" in F.correctBillGrade(clone(db), {
      dispatchId: sale.dispatch.id, itemId: out.id,
      fromGradeId: grade(db, "B").id, toGradeId: grade(db, "A").id,
      qty: 10, reason: "", correctedBy: "Manager",
    }));
  const corr = F.correctBillGrade(db, {
    dispatchId: sale.dispatch.id, itemId: out.id,
    fromGradeId: grade(db, "B").id, toGradeId: grade(db, "A").id,
    qty: 10, reason: "Bill galti se B ka kat gaya, maal A ka gaya tha",
    correctedBy: "Sunny (Manager)",
  });
  check("correction record purana B naya A, kisne + reason",
    !("error" in corr) && corr.correction.fromGradeId === grade(db, "B").id &&
    corr.correction.toGradeId === grade(db, "A").id &&
    corr.correction.correctedBy === "Sunny (Manager)");
  check("dispatch line ab A grade",
    db.dispatches.find((d) => d.id === sale.dispatch.id).lines[0].gradeId ===
      grade(db, "A").id);
  check("grade stock theek: B wapas 35, A 180→170",
    F.gradeStockOf(db, out.id, grade(db, "B").id).qty === 35 &&
    F.gradeStockOf(db, out.id, grade(db, "A").id).qty === 170);
  check("accounting adjustment draft (rate farak)",
    corr.correction.valueDifference > 0 &&
    db.vouchers.some((v) => v.source === "BillCorrection" && v.status === "Draft"));
  check("zyada lena hai to debit note, party aur bill number ke saath", corr.correction.valueDifference > 0 && note(db, corr).type === "Debit Note" && !!note(db, corr).partyAccountId && note(db, corr).narration.includes(sale.dispatch.invoiceNumber));
  const back = clone(db), down = F.correctBillGrade(back, { dispatchId: sale.dispatch.id, itemId: out.id, fromGradeId: grade(db, "A").id, toGradeId: grade(db, "B").id, qty: 10, reason: "x", correctedBy: "M" });
  check("kam lena hai to credit note", note(back, down)?.type === "Credit Note" && down.correction.valueDifference < 0, JSON.stringify(down.error ?? down.correction));
  check("purchase ko customer ka debit note nahi dikhta", !maskForRole(clone(db), "purchase").vouchers.some((v) => v.source === "BillCorrection"));
  check("server: Manager correction allow",
    validateTransition(prev, db, "manager") === null,
    validateTransition(prev, db, "manager") ?? "");
  check("server: non-manager correction block",
    validateTransition(prev, clone(db), "purchase") !== null);
  const masked = maskForRole(clone(db), "store_keeper");
  check("store keeper ko correction/2B/grade rate nahi dikhta",
    masked.billCorrections.length === 0 && masked.gstr2bLines.length === 0 &&
    masked.grades.every((g) => g.valueRate === 0 && g.saleRate === 0));
}

console.log("6. Cheque + voucher print data");
{
  const db = base();
  const v = db.vouchers.find((x) => x.type === "Payment") ?? db.vouchers[0];
  v.chequeNumber = "000123"; v.chequeDate = v.date;
  v.bankName = "HDFC Bank"; v.payeeName = "Test Payee";
  const data = F.voucherPrintData(db, v.id);
  check("voucher print: account code har line par, total balance",
    data.lines.every((l) => l.accountCode && l.accountCode !== "-") &&
    Math.abs(data.totalDebit - data.totalCredit) < 0.01);
  check("cheque print data: number/bank/payee/amount",
    data.cheque.number === "000123" && data.cheque.bankName === "HDFC Bank" &&
    data.cheque.payeeName === "Test Payee" && data.cheque.amount > 0);
  for (const type of ["Payment", "Receipt", "Journal", "Contra", "Debit Note", "Credit Note"]) {
    const any = db.vouchers.find((x) => x.type === type);
    if (any) check(`${type} print data banta hai`, !!F.voucherPrintData(db, any.id));
  }
}

console.log("7. GSTR-2B import + match/mismatch");
{
  const db = base();
  // Book mein ek posted purchase bill banao (supplier GSTIN + bill number).
  const sup = db.suppliers[0];
  const party = A.ensurePartyAccount(db, "Supplier", sup.id, sup.name, sup.gst);
  const lines = A.purchaseInvoiceLines(db, party, 50000, 18, false);
  db.vouchers.unshift({
    id: "vch-2b-test", number: "PINV-2B1", type: "Purchase Invoice",
    date: "2026-12-10", partyAccountId: party.id,
    narration: "Purchase bill DEMO/118", lines, status: "Posted", source: "Manual",
  });
  const csv = [
    "GSTIN of supplier,Trade Name,Invoice Number,Invoice Date,Taxable Value,Central Tax,State Tax,Integrated Tax,Invoice Value",
    `${sup.gst},${sup.name},DEMO/118,10/12/2026,50000,4500,4500,0,59000`,
    `${sup.gst},${sup.name},DEMO/200,11/12/2026,10000,900,900,0,11800`,
  ].join("\n");
  const parsed = F.parseGstr2bCsv(csv, "Dec-2026");
  check("CSV parse 2 line", parsed.length === 2 && parsed[0].totalValue === 59000);
  const imp = F.importGstr2b(db, parsed);
  check("import duplicate nahi (seed 2 + naye 1)",
    imp.added === 1 && imp.duplicate === 1, JSON.stringify(imp));
  const m = F.gstr2bMatch(db);
  check("match: DEMO/118 matched",
    m.rows.some((r) => r.invoiceNumber === "DEMO/118" && r.status === "Matched"),
    JSON.stringify(m.rows));
  check("mismatch: DEMO/999 sirf 2B mein",
    m.rows.some((r) => r.invoiceNumber === "DEMO/999" &&
      r.status === "In 2B, not in books"));
  check("input credit 2B > 0", m.inputCredit2b > 0);
  // Amount farak wala case
  const db2 = base();
  const party2 = A.ensurePartyAccount(db2, "Supplier", sup.id, sup.name, sup.gst);
  db2.vouchers.unshift({
    id: "vch-2b-test2", number: "PINV-2B2", type: "Purchase Invoice",
    date: "2026-12-10", partyAccountId: party2.id,
    narration: "Purchase bill DEMO/118",
    lines: A.purchaseInvoiceLines(db2, party2, 48000, 18, false),
    status: "Posted", source: "Manual",
  });
  const m2 = F.gstr2bMatch(db2);
  check("amount farak mismatch pakda",
    m2.rows.some((r) => r.invoiceNumber === "DEMO/118" &&
      r.status === "Amount Mismatch"), JSON.stringify(m2.rows));
  const json = JSON.stringify({ data: { docdata: { b2b: [{
    ctin: sup.gst, trdnm: sup.name,
    inv: [{ inum: "JSON/1", idt: "12-12-2026", txval: 1000, camt: 90, samt: 90, val: 1180 }],
  }] } } });
  const pj = F.parseGstr2bJson(json);
  check("portal JSON parse", pj.length === 1 && pj[0].invoiceNumber === "JSON/1" &&
    pj[0].totalValue === 1180);
  const rows = F.parseGstr2bRows([
    ["GSTIN of supplier", "Invoice Number", "Taxable Value", "Invoice Value"],
    [sup.gst, "XL/9", 2000, 2360],
  ]);
  check("Excel rows parse", rows.length === 1 && rows[0].invoiceNumber === "XL/9");
}

console.log(`\nForging test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
