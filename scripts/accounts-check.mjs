// Full accounting module ke test case (29 Dec 2026).
// Chalao: npm run test:accounts
// lib/*.ts compile karke asli engine + validateTransition + masking par
// case chalata hai — koi DB nahi chhoota.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-accounts-"));
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/accounting.ts",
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
const A = require(join(out, "accounting.js"));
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

console.log("1. GST split paise-exact");
{
  const intra = A.gstSplit(100001, 18, false);
  check("Intra CGST+SGST = kul tax", A.r2(intra.cgst + intra.sgst) === A.r2(100001 * 0.18),
    JSON.stringify(intra));
  check("Intra total exact", intra.total === A.r2(100001 + intra.cgst + intra.sgst));
  const inter = A.gstSplit(100001, 18, true);
  check("Inter IGST pura, CGST/SGST 0", inter.igst === A.r2(100001 * 0.18) && inter.cgst === 0 && inter.sgst === 0);
  check("TDS 2% exact", A.tdsOn(123456, 2) === 2469.12);
  const ro = A.roundOffTo(1180.44);
  check("Round-off nearest rupee", ro.rounded === 1180 && ro.roundOff === -0.44);
}

console.log("2. Seed hisaab — teeno niche tally");
for (const niche of ["auto-parts", "cycle-parts", "fasteners"]) {
  const db = base(niche);
  const tb = A.trialBalance(db);
  const bs = A.balanceSheet(db);
  const pl = A.profitLoss(db);
  check(`${niche}: chart 40+ account`, db.accounts.length >= 40, String(db.accounts.length));
  check(`${niche}: voucher 25+ (posted+draft)`, db.vouchers.length >= 25, String(db.vouchers.length));
  check(`${niche}: Trial Balance tally`, tb.tallied, `${tb.totalDebit} vs ${tb.totalCredit}`);
  check(`${niche}: Balance Sheet tally`, bs.tallied, `farak ${bs.difference}`);
  check(`${niche}: P&L sales > 0, margin banta hai`, pl.sales > 0 && pl.grossMarginPct > 0,
    JSON.stringify({ sales: pl.sales, gm: pl.grossMarginPct }));
  check(`${niche}: validateTransition seed pass`, validateTransition(db, clone(db), "manager") === null,
    validateTransition(db, clone(db), "manager") ?? "");
}

console.log("3. Debit=Credit validation");
{
  const db = base();
  const bad = clone(db);
  bad.vouchers.unshift({
    id: "v-bad", number: "JV-999", type: "Journal", date: "2026-12-29",
    narration: "galat", status: "Posted",
    lines: [
      { accountId: A.accByCode(bad, "1001").id, debit: 1000, credit: 0 },
      { accountId: A.accByCode(bad, "4001").id, debit: 0, credit: 900 },
    ],
  });
  check("Debit≠Credit save block", /do not match/.test(validateTransition(db, bad, "manager") ?? ""),
    validateTransition(db, bad, "manager") ?? "null aaya");
  const good = clone(db);
  good.vouchers.unshift({
    id: "v-good", number: "JV-998", type: "Journal", date: "2026-12-29",
    narration: "sahi", status: "Posted",
    lines: [
      { accountId: A.accByCode(good, "1001").id, debit: 1000, credit: 0 },
      { accountId: A.accByCode(good, "4001").id, debit: 0, credit: 1000 },
    ],
  });
  check("Barabar voucher pass", validateTransition(db, good, "manager") === null,
    validateTransition(db, good, "manager") ?? "");
}

console.log("4. Posted voucher edit block + reversal");
{
  const db = base();
  const posted = db.vouchers.find((v) => v.status === "Posted");
  const edited = clone(db);
  edited.vouchers.find((v) => v.id === posted.id).narration = "chup-chaap badla";
  check("Posted edit block", /posted voucher cannot be edited/.test(validateTransition(db, edited, "manager") ?? ""));
  const reversed = clone(db);
  const target = reversed.vouchers.find((v) => v.id === posted.id);
  const rev = A.reversalVoucher(reversed, target);
  reversed.vouchers.unshift(rev);
  target.status = "Reversed"; target.reversedBy = rev.id;
  check("Reversal ke saath Reversed mark pass",
    validateTransition(db, reversed, "manager") === null,
    validateTransition(db, reversed, "manager") ?? "");
  const tb = A.trialBalance(reversed);
  check("Reversal ke baad bhi tally", tb.tallied);
}

console.log("5. Autonomous drafts idempotent");
{
  const db = base();
  const draftsBefore = db.vouchers.filter((v) => v.status === "Draft").length;
  check("Seed mein auto draft bane (GRN/dispatch/challan)", draftsBefore >= 3, String(draftsBefore));
  const again = A.runAccountingAuto(db);
  check("Dobara chalane par duplicate nahi", again.length === 0, again.join(","));
  // Naya GRN aaye to naya purchase draft
  const next = clone(db);
  next.grns.unshift({
    id: "grn-test", number: "GRN-099", date: new Date().toISOString().slice(0, 10),
    poId: next.pos[0].id, gateEntryId: next.gateEntries[0].id,
    lines: [{ itemId: next.pos[0].lines[0].itemId, acceptedQty: 10, rejectedQty: 0 }],
  });
  const created = A.runAccountingAuto(next);
  check("Naye GRN par purchase draft khud bana", created.length >= 1 &&
    next.vouchers.some((v) => v.source === "GRN" && v.sourceId === "grn-test" && v.status === "Draft"));
}

console.log("6. Outstanding ageing buckets");
{
  const db = base();
  const pay = A.paymentDue(db);
  const rec = A.receivableDue(db);
  check("Payable outstanding hai", pay.totalPayable > 0, String(pay.totalPayable));
  check("Receivable outstanding hai", rec.totalReceivable > 0, String(rec.totalReceivable));
  const bucketSum = pay.rows.reduce((s, r) =>
    s + r.buckets["0-30"] + r.buckets["31-60"] + r.buckets["61-90"] + r.buckets["90+"], 0);
  check("Ageing buckets ka jod = kul payable", Math.abs(bucketSum - pay.totalPayable) < 0.01,
    `${bucketSum} vs ${pay.totalPayable}`);
}

console.log("7. GST summary + ratios + cash flow");
{
  const db = base();
  const gst = A.gstSummary(db);
  check("GST output > 0", gst.totalOutput > 0);
  check("GST input > 0 (IGST bhi)", gst.totalInput > 0 && gst.input.igst > 0,
    JSON.stringify(gst.input));
  check("Net payable = output − input",
    gst.netPayable === A.r2(gst.totalOutput - gst.totalInput));
  const ratios = A.ratioCards(db);
  check("Ratio cards bante hain", ratios.currentRatio > 0 && ratios.debtorDays >= 0 &&
    ratios.creditorDays >= 0, JSON.stringify(ratios));
  const cf = A.cashFlow(db);
  check("Cash flow net = in − out", Math.abs(cf.net - A.r2(cf.inflow - cf.outflow)) < 0.01);
}

console.log("8. Depreciation WDV/SLM");
{
  const wdv = { id: "a1", name: "CNC", purchaseDate: "2025-01-01", cost: 100000, method: "WDV", ratePct: 15 };
  check("WDV saal 1 = 15000", A.depreciationForYear(wdv, 0) === 15000);
  check("WDV saal 2 = 12750", A.depreciationForYear(wdv, 1) === 12750);
  const slm = { id: "a2", name: "Press", purchaseDate: "2025-01-01", cost: 100000, method: "SLM", ratePct: 10, salvageValue: 10000 };
  check("SLM har saal 9000", A.depreciationForYear(slm, 0) === 9000 && A.depreciationForYear(slm, 3) === 9000);
}

console.log("9. Bank rec CSV + match");
{
  const db = base();
  const parsed = A.parseBankCsv(
    "Date,Narration,Debit,Credit,Balance\n29-12-2026,NEFT INWARD,0,200000,685000\n28/12/2026,BANK CHARGES,590,0,485000");
  check("CSV 2 line parse", parsed.length === 2 && parsed[0].credit === 200000 && parsed[1].debit === 590,
    JSON.stringify(parsed));
  const bankReceipt = db.vouchers.find((v) => v.type === "Receipt" &&
    v.lines.some((l) => l.accountId === A.accByCode(db, "1002").id && l.debit === 200000));
  const line = { id: "b1", date: bankReceipt.date,
    narration: "test", debit: 0, credit: 200000 };
  check("Amount+date match suggestion", A.bankMatchSuggestions(db, line).length >= 1);
}

console.log("10. Role masking");
{
  const db = base();
  const store = maskForRole(clone(db), "store_keeper");
  check("Store Keeper ko accounting bilkul nahi",
    store.accounts.length === 0 && store.vouchers.length === 0);
  const purchase = maskForRole(clone(db), "purchase");
  check("Purchase ko sirf purchase/payment/debit-note",
    purchase.vouchers.length > 0 && purchase.vouchers.every(
      (v) => ["Purchase Invoice", "Payment", "Debit Note"].includes(v.type)));
  check("Purchase ko sales voucher nahi dikhta",
    !purchase.vouchers.some((v) => v.type === "Sales Invoice"));
  const manager = maskForRole(clone(db), "manager");
  check("Manager ko poora hisaab", manager.vouchers.length === db.vouchers.length);
  // Non-manager accounting badle to block
  const tamper = clone(db);
  tamper.vouchers.unshift({
    id: "v-tamper", number: "PV-999", type: "Payment", date: "2026-12-29",
    narration: "tamper", status: "Posted",
    lines: [
      { accountId: A.accByCode(tamper, "6001").id, debit: 500, credit: 0 },
      { accountId: A.accByCode(tamper, "1001").id, debit: 0, credit: 500 },
    ],
  });
  check("Purchase accounting nahi badal sakta",
    /Only the Manager/.test(validateTransition(db, tamper, "purchase") ?? ""));
}

console.log("11. Month-end checklist");
{
  const db = base();
  const list = A.monthEndChecklist(db);
  check("Checklist 8 point", list.length === 8);
  check("Trial/Balance Sheet checklist mein ok",
    list.find((c) => c.key === "trial").ok && list.find((c) => c.key === "bs").ok);
}

console.log(`\nAccounts test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
