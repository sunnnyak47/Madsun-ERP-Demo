// Interconnection fixes ke test case (29 Dec 2026).
// Chalao: npm run test:interconnection
// 1) Approve All Drafts + Auto-post setting
// 2) Bill Received -> purchase draft link + amount mismatch flag
// 3) Rejection debit note auto voucher (+ replacement link)
// 4) Daily consolidated stock issue journal
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname);
const out = mkdtempSync(join(tmpdir(), "madsun-interconnection-"));
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/accounting.ts", "lib/owner-control.ts",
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
const { validateTransition } = require(join(out, "server-state.js"));
const { controlTower } = require(join(out, "owner-control.js"));
const { seedDB } = require(join(out, "seed.js"));
const { normalizeDB } = require(join(out, "phase2.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const base = () => normalizeDB(seedDB("auto-parts"));
const clone = (db) => JSON.parse(JSON.stringify(db));
const byCode = (db, code) => db.accounts.find((a) => a.code === code);
const line = (db, v, code) => v.lines.find((l) => l.accountId === byCode(db, code)?.id);
const balanced = (v) =>
  Math.abs(v.lines.reduce((s, l) => s + l.debit, 0) -
           v.lines.reduce((s, l) => s + l.credit, 0)) < 0.01;

console.log("1. Draft summary + Approve All");
{
  const db = base();
  const s = A.draftSummary(db);
  check("Seed mein draft hain", s.count > 0 && s.total > 0, JSON.stringify(s));
  check("Auto-post default OFF", db.accountingSettings.autoPostDrafts === false);
  // Ek kharab (unbalanced) manual draft ghusao — approve-all use chhode.
  db.vouchers.push({
    id: "v-bad", number: "JV-BAD", type: "Journal", date: "2026-12-29",
    narration: "bad", status: "Draft", source: "Manual",
    lines: [{ accountId: byCode(db, "1201").id, debit: 100, credit: 0 }],
  });
  const before = db.vouchers.filter((v) => v.status === "Posted").length;
  const res = A.approveAllDrafts(db, "Manager");
  check("Approve All: valid draft post hue", res.posted.length === s.count, JSON.stringify(res));
  check("Approve All: kharab draft skip + number bataya",
    res.skipped.includes("JV-BAD") &&
    db.vouchers.find((v) => v.number === "JV-BAD").status === "Draft");
  check("Posted count badha",
    db.vouchers.filter((v) => v.status === "Posted").length === before + s.count);
  check("Trial Balance ab bhi tally", A.trialBalance(db).tallied);
  const tower = controlTower(db, "2026-12-29");
  check("Approve ke baad tower par draft alert nahi (sirf kharab bacha)",
    tower.some((r) => r.key === "draft-vouchers" && /— 1$/.test(r.title)));
}
{
  const db = base();
  const tower = controlTower(db, "2026-12-29");
  const row = tower.find((r) => r.key === "draft-vouchers");
  check("Owner Control: draft alert row", !!row && row.href === "/accounts");
  check("Alert mein saaf likha: approve ke baad hi hisaab",
    !!row && /only after approval/.test(row.detail));
}

console.log("2. Auto-post setting");
{
  const db = base();
  // Naya GRN banao — auto-post OFF hai, draft hi banna chahiye.
  const grn = {
    id: "grn-x1", number: "GRN-X1", date: "2026-12-29", poId: "po4",
    gateEntryId: "gate-x", billReceived: false,
    lines: [{ itemId: "i1", acceptedQty: 100, rejectedQty: 0 }],
  };
  db.grns.push(grn);
  A.runAccountingAuto(db);
  const v = db.vouchers.find((x) => x.source === "GRN" && x.sourceId === "grn-x1");
  check("Auto-post OFF: naya GRN draft raha", !!v && v.status === "Draft");
  // Setting ON — maujooda auto draft post, manual draft nahi.
  db.vouchers.push({
    id: "v-man", number: "JV-MAN", type: "Journal", date: "2026-12-29",
    narration: "manual", status: "Draft", source: "Manual",
    lines: [
      { accountId: byCode(db, "1201").id, debit: 50, credit: 0 },
      { accountId: byCode(db, "1202").id, debit: 0, credit: 50 },
    ],
  });
  db.accountingSettings.autoPostDrafts = true;
  A.runAccountingAuto(db);
  check("Auto-post ON: GRN draft seedha post", v.status === "Posted" && v.postedBy === "Auto-post");
  check("Auto-post ON: manual draft draft hi raha",
    db.vouchers.find((x) => x.number === "JV-MAN").status === "Draft");
  check("Auto-post ON: koi auto draft nahi bacha",
    db.vouchers.every((x) => x.status !== "Draft" || !A.isAutoDraft(x)));
  // ON rehte hue naya rejection -> debit note seedha post.
  db.rejections.push({
    id: "rej-x1", number: "REJ-X1", date: "2026-12-29", grnId: "grn-x1",
    poId: "po4", lines: [{ itemId: "i1", qty: 10, fault: "Crack" }],
  });
  A.runAccountingAuto(db);
  const dn = db.vouchers.find((x) => x.source === "RejectionDebitNote" && x.sourceId === "rej-x1");
  check("Auto-post ON: naya debit note seedha post", !!dn && dn.status === "Posted");
}

console.log("3. Bill Received -> purchase draft link");
{
  const db = base();
  const grn = db.grns.find((g) => g.number === "GRN-001");
  const v = db.vouchers.find((x) => x.source === "GRN" && x.sourceId === grn.id);
  check("Bill se pehle badge nahi", !v.billReceived);
  const grnTotal = A.grnValue(db, grn);
  // Sahi amount ka bill.
  grn.billReceived = true; grn.billNumber = "PS/2026/991";
  grn.billDate = "2026-12-27"; grn.billReceivedDate = "2026-12-29";
  grn.billAmount = grnTotal;
  A.runAccountingAuto(db);
  check("Bill Received badge draft par", v.billReceived === true && v.refNumber === "PS/2026/991");
  check("Bill date + amount draft par", v.refDate === "2026-12-27" && v.refAmount === grnTotal);
  check("Narration mein bill number juda", v.narration.includes("PS/2026/991"));
  check("Sahi amount: mismatch flag nahi", v.amountMismatch === false);
  // Galat amount ka bill.
  grn.billAmount = grnTotal + 5000;
  A.runAccountingAuto(db);
  check("Farak amount: mismatch flag ON", v.amountMismatch === true);
  check("Narration mein mismatch warning", /AMOUNT MISMATCH/.test(v.narration));
  // Wapas sahi karo to flag hat jaye.
  grn.billAmount = grnTotal;
  A.runAccountingAuto(db);
  check("Amount theek: flag OFF", v.amountMismatch === false);
  // Server validation: bill number bina bill received nahi chalega.
  const prev = base();
  const next = clone(prev);
  const g2 = next.grns.find((g) => g.number === "GRN-001");
  g2.billReceived = true; g2.billNumber = ""; g2.billAmount = -5;
  const err = validateTransition(prev, next, "purchase");
  check("Server: bill number compulsory / amount negative block",
    !!err && /bill/i.test(err), String(err));
  const next2 = clone(prev);
  const g3 = next2.grns.find((g) => g.number === "GRN-001");
  g3.billReceived = true; g3.billNumber = "PS/1"; g3.billDate = "2026-12-28";
  g3.billAmount = 12345;
  check("Server: sahi bill entry chalti hai",
    validateTransition(prev, next2, "purchase") === null);
  // Non-manager auto-post setting nahi badal sakta (restore hota hai —
  // validateTransition se pehle server restore karta hai; yahan seedha
  // check: setting badli hui copy par bhi accounting change block).
  const next3 = clone(prev);
  next3.accountingSettings.autoPostDrafts = true;
  check("Setting field normalize hota hai",
    normalizeDB(clone(next3)).accountingSettings.autoPostDrafts === true);
}

console.log("4. Rejection debit note auto voucher");
{
  const db = base();
  const rej = db.rejections[0];
  const dn = db.vouchers.find(
    (x) => x.source === "RejectionDebitNote" && x.sourceId === rej.id);
  check("Seed rejection ka debit note draft auto bana",
    !!dn && dn.type === "Debit Note" && dn.status === "Draft");
  check("Debit note balanced", !!dn && balanced(dn));
  // 5 qty x PO rate 76 = 380 taxable, GST 18% = 68.4, total 448.
  check("Supplier creditor Dr 448", line(db, dn, "21100")?.debit === 448);
  check("Raw material stock Cr 380", line(db, dn, "1201")?.credit === 380);
  check("GST input ulta (CGST+SGST Cr)",
    line(db, dn, "1301")?.credit === 34.2 && line(db, dn, "1302")?.credit === 34.2);
  // Dobara run par duplicate nahi.
  const n0 = db.vouchers.length;
  A.runAccountingAuto(db);
  check("Dobara run: duplicate debit note nahi",
    db.vouchers.length === n0 &&
    db.vouchers.filter((x) => x.source === "RejectionDebitNote").length === 1);
  // Approve karne par supplier payable kam.
  const payBefore = A.outstanding(db, "payable")
    .find((p) => p.account.name.includes("Punjab"))?.total ?? 0;
  A.approveAllDrafts(db, "Manager");
  const payAfter = A.outstanding(db, "payable")
    .find((p) => p.account.name.includes("Punjab"))?.total ?? 0;
  check("Approve ke baad hisaab post (payable hisaab chala)",
    dn.status === "Posted" && Number.isFinite(payAfter) && payBefore !== payAfter,
    `${payBefore} -> ${payAfter}`);
  // Replacement GRN ka purchase draft rejection se juda.
  const db2 = base();
  db2.gateEntries.push({
    id: "gate-rep", number: "GE-REP", date: "2026-12-29", poId: "po1",
    supplierInvoice: "REP-1", vehicle: "", status: "GRN Created",
    kind: "Replacement", replacementForRejectionId: rej.id,
    lines: [{ itemId: "i2", qty: 5 }],
  });
  db2.grns.push({
    id: "grn-rep", number: "GRN-REP", date: "2026-12-29", poId: "po1",
    gateEntryId: "gate-rep", billReceived: false,
    lines: [{ itemId: "i2", acceptedQty: 5, rejectedQty: 0 }],
  });
  A.runAccountingAuto(db2);
  const pv = db2.vouchers.find((x) => x.source === "GRN" && x.sourceId === "grn-rep");
  check("Replacement purchase draft bana + rejection reference",
    !!pv && pv.narration.includes("REJ-001") && /replacement/i.test(pv.narration),
    pv?.narration);
}

console.log("5. Daily consolidated stock journal");
{
  const db = base();
  const daily = db.vouchers.filter((v) => v.source === "StockIssueDaily");
  check("Har din ka ek hi journal draft (4 din = 4 draft)",
    daily.length === 4, String(daily.length));
  check("Saare daily journal balanced", daily.every(balanced));
  const d29 = daily.find((v) => v.coveredIds.length === 4) || daily[daily.length - 1]; const D29 = d29?.date;
  check("29 Dec: issue+return+scrap+consumable ek draft mein",
    !!d29 && d29.coveredIds.length === 4, JSON.stringify(d29?.coveredIds));
  check("Material issue -> WIP Dr", (line(db, d29, "1202")?.debit ?? 0) > 0);
  check("Consumable -> Material Consumption Dr", (line(db, d29, "5012")?.debit ?? 0) > 0);
  check("Scrap -> scrap stock Dr + loss Dr",
    (line(db, d29, "1204")?.debit ?? 0) > 0 && (line(db, d29, "5009")?.debit ?? 0) > 0);
  check("Raw material stock Cr", (line(db, d29, "1201")?.credit ?? 0) > 0);
  // Usi din ek aur issue — wahi draft update, naya draft nahi.
  const item = db.items.find((i) => i.id === "i1");
  db.movements.push({
    id: "mov-x1", number: "ISS-X1", date: D29,
    type: "Material Issue", itemId: "i1", qty: 10, jobId: "j1",
  });
  const wipBefore = line(db, d29, "1202").debit;
  A.runAccountingAuto(db);
  check("Usi din ka naya issue usi draft mein juda",
    db.vouchers.filter((v) => v.source === "StockIssueDaily" && v.date === D29).length === 1 &&
    d29.coveredIds.includes("mov-x1") &&
    line(db, d29, "1202").debit === A.r2(wipBefore + 10 * item.rate));
  // Draft approve kar do, phir usi din aur issue — supplementary draft.
  d29.status = "Posted"; d29.postedBy = "Manager";
  db.movements.push({
    id: "mov-x2", number: "ISS-X2", date: D29,
    type: "Material Issue", itemId: "i1", qty: 5, jobId: "j1",
  });
  A.runAccountingAuto(db);
  const supp = db.vouchers.filter(
    (v) => v.source === "StockIssueDaily" && v.date === D29 && v.status === "Draft");
  check("Posted ke baad naya issue = supplementary draft",
    supp.length === 1 && supp[0].coveredIds.includes("mov-x2") &&
    !supp[0].coveredIds.includes("mov-x1"));
  // Return ulta entry: sirf return wala din.
  const db2 = base();
  db2.movements.push({
    id: "mov-r1", number: "RET-X1", date: "2027-01-15",
    type: "Return to Store", itemId: "i1", qty: 10, jobId: "j1",
  });
  A.runAccountingAuto(db2);
  const rv = db2.vouchers.find(
    (v) => v.source === "StockIssueDaily" && v.date === "2027-01-15");
  check("Return: stock Dr, WIP Cr (ulta)",
    !!rv && line(db2, rv, "1201")?.debit === 10 * item.rate &&
    line(db2, rv, "1202")?.credit === 10 * item.rate);
}

console.log("6. Rejection aur consumable ka paisa do baar nahi");
{
  const po4 = base().pos.find((p) => p.id === "po4"), rate = po4.lines.find((l) => l.itemId === "i1")?.rate ?? base().items.find((i) => i.id === "i1").rate;
  const bill = (qty) => Math.round(qty * rate * 1.18);
  const owed = (db, ids) => db.vouchers.filter((v) => ids.includes(v.sourceId)).flatMap((v) => v.lines.map((l) => [v, l]))
    .filter(([v, l]) => l.accountId === v.partyAccountId).reduce((t, [, l]) => t + l.credit - l.debit, 0);
  const receive = (db) => {
    db.grns.push({ id: "grn-r", number: "GRN-R", date: "2026-12-29", poId: "po4", gateEntryId: "gate-r", billReceived: false, lines: [{ itemId: "i1", acceptedQty: 90, rejectedQty: 10 }] });
    db.rejections.push({ id: "rej-r", number: "REJ-R", date: "2026-12-29", grnId: "grn-r", poId: "po4", lines: [{ itemId: "i1", qty: 10, fault: "Crack" }] });
  };
  const db = base(); receive(db); A.runAccountingAuto(db);
  check("100 aaye, 10 reject: supplier ko 90 ka paisa", Math.abs(owed(db, ["grn-r", "rej-r"]) - bill(90)) <= 2, `${owed(db, ["grn-r", "rej-r"])} vs ${bill(90)}`);
  const grn = db.grns.find((g) => g.id === "grn-r"); grn.billReceived = true; grn.billNumber = "B-100"; grn.billAmount = bill(100); A.runAccountingAuto(db);
  check("supplier ka poore 100 ka bill mismatch nahi", db.vouchers.find((v) => v.sourceId === "grn-r").amountMismatch === false);
  db.grns.push({ id: "grn-r2", number: "GRN-R2", date: "2026-12-30", poId: "po4", gateEntryId: "gate-r2", billReceived: false, lines: [{ itemId: "i1", acceptedQty: 10, rejectedQty: 0 }] });
  A.runAccountingAuto(db);
  check("replacement ke baad poore 100 ka paisa", Math.abs(owed(db, ["grn-r", "rej-r", "grn-r2"]) - bill(100)) <= 2, `${owed(db, ["grn-r", "rej-r", "grn-r2"])} vs ${bill(100)}`);
  // Purana voucher jo sirf accept maal ka bana tha
  const old = base(); receive(old); const rej = old.rejections.pop(); old.grns.find((g) => g.id === "grn-r").lines[0].rejectedQty = 0; A.runAccountingAuto(old);
  old.grns.find((g) => g.id === "grn-r").lines[0].rejectedQty = 10; old.rejections.push(rej); A.runAccountingAuto(old);
  check("purane GRN voucher se reject dobara nahi katta", !old.vouchers.some((v) => v.sourceId === "rej-r") && Math.abs(owed(old, ["grn-r"]) - bill(90)) <= 2);
}
{
  const db = base(), con = db.items.find((i) => i.category === "Consumable"), po = db.pos[0];
  db.grns.push({ id: "grn-c", number: "GRN-C", date: "2027-02-01", poId: po.id, gateEntryId: "gate-c", billReceived: false, lines: [{ itemId: con.id, acceptedQty: 4, rejectedQty: 0 }] });
  A.runAccountingAuto(db);
  const buy = db.vouchers.find((v) => v.sourceId === "grn-c");
  check("consumable kharidna stock hai, kharcha nahi", !!line(db, buy, "1201")?.debit && !line(db, buy, "5012"));
  db.movements.push({ id: "mov-c", number: "ISS-C", date: "2027-02-02", type: "Consumable Issue", itemId: con.id, qty: 4 });
  const pack = { ...con, id: "pack-x", code: "PACK-X", forgingKind: "Packing", rate: 20 }; db.items.push(pack);
  db.movements.push({ id: "mov-p", number: "ISS-P", date: "2027-02-03", type: "Consumable Issue", itemId: "pack-x", qty: 5 });
  A.runAccountingAuto(db);
  const use = db.vouchers.find((v) => v.source === "StockIssueDaily" && v.date === "2027-02-02"), box = db.vouchers.find((v) => v.source === "StockIssueDaily" && v.date === "2027-02-03");
  check("kharcha issue par, ek hi baar", line(db, use, "5012")?.debit === A.r2(4 * con.rate));
  check("dabbe apne packing stock se nikalte hain", line(db, box, "1205")?.credit === 100 && !line(db, box, "1201"));
}

console.log(`\nInterconnection: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
