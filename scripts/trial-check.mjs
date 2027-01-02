// Trial test: demo saaf karo, factory ki Excel daalo, aur pehla order invoice tak le jao.
// Chalao: npm run test:trial
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), out = mkdtempSync(join(tmpdir(), "madsun-trial-"));
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/import-template.ts", "lib/planning.ts", "lib/seed-forging.ts", "--outDir", out, "--module", "commonjs", "--target", "es2022",
  "--esModuleInterop", "--skipLibCheck", "--strict", "false", "--moduleResolution", "node10"], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) { const p = join(out, f); writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"')); }
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const need = createRequire(import.meta.url), at = (f) => need(join(out, f + ".js"));
const J = at("job-card"), A = at("accounting"), P = at("planning"), B = at("billing"), G = at("forging"), { opsOf } = at("forging-modules"), { heatBalance } = at("lot-hold"),
  { planImport } = at("import"), { importTemplateSheets } = at("import-template"), { seedForgeFactory } = at("seed-forging"), { emptyDB, normalizeDB, stockOfDb } = at("phase2"),
  { validateTransition, cleanDB } = at("server-state"), { todayISO } = at("types");

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`  ${ok ? "PASS" : "FAIL"} ${name} ${ok ? "" : JSON.stringify(extra)}`); };
const demo = seedForgeFactory(), by = (db, c) => db.items.find((i) => i.code === c), today = todayISO();

/** Khali template mein header ke naam se row bharo. */
const fill = (rows) => Object.fromEntries(importTemplateSheets().filter((s) => s.name !== "Instructions").map((s) => {
  const head = s.rows[0];
  for (const r of rows[s.name] ?? []) for (const k of Object.keys(r)) if (!head.includes(k)) throw new Error(`${s.name}: template has no "${k}"`);
  return [s.name, [head, ...(rows[s.name] ?? []).map((r) => head.map((h) => r[h] ?? ""))]];
}));
const item = (code, name, category, unit, rate, x = {}) => ({ "Item Code": code, "Item Name": name, Category: category, Unit: unit, "Rate (Rs)": rate, "Issue Type": "Job-wise", ...x });
const DATA = {
  "Item Master": [
    item("EN8-50", "EN8 round 50", "Raw Material", "Kg", 62, { "HSN Code": "7214", "GST %": 18 }),
    item("SCRAP", "Forging scrap", "Raw Material", "Kg", 34, { "HSN Code": "7204", "GST %": 18, "Forging Type": "Scrap" }),
    item("BOX", "Wooden box", "Consumable", "Nos", 180, { "Forging Type": "Packing" }),
    item("HOOK-2", "Hook 2 ton", "Finished Good", "Nos", 210, { "HSN Code": 73261910, "GST %": 18, "Weight per Piece (kg)": 2.1 }),
  ],
  "Supplier Master": [{ "Supplier Name": "Steel House", "GST Number": "03AAAAA0000A1Z5", "Opening Balance (Rs)": 150000, "Due Date": "15/01/2027" }],
  "Customer Master": [{ "Customer Name": "Lift Works", "GST Number": "06BBBBB0000B1Z5", Address: "Plot 4, Faridabad", Pincode: 121001, "Opening Balance (Rs)": 90000 }, { "Customer Name": "Cash party", "State Code": 3 }],
  "Opening Stock": [
    { "Item Code": "EN8-50", "Opening Qty": 1200, Unit: "Kg", "Heat Number": "h101", "Mill Certificate": "MTC/101" },
    { "Item Code": "EN8-50", "Opening Qty": 800, Unit: "Kg", "Heat Number": "H102", "Mill Certificate": "MTC/102" },
    { "Item Code": "HOOK-2", "Opening Qty": 40, Unit: "Nos" }, { "Item Code": "BOX", "Opening Qty": 50, Unit: "Nos" },
  ],
};
const load = (db, rows, opts = {}) => { const r = planImport(db, fill(rows), { actor: "manager", ...opts }); normalizeDB(r.next); return r; };

console.log("Start fresh"); {
  const db = cleanDB(demo), live = cleanDB({ ...demo, machines: [...demo.machines, "Our hammer"] }, true);
  const text = JSON.stringify(db);
  check("nothing from the demo is left", !/demo|operator [a-e]/i.test(text), text.match(/.{40}(demo|operator [a-e]).{20}/i)?.[0]);
  check("no money is left in any account", A.accountBalances(db).every((b) => !b.balance) && !db.vouchers.length);
  check("the company is blank, so no bill can go out with a wrong GST number", db.firms.length === 1 && !db.firms[0].gstin && db.firms[0].isDefault);
  check("it stays blank after every load", !normalizeDB(structuredClone(db)).firms[0].gstin && normalizeDB(structuredClone(db)).firms.length === 1);
  check("a real factory keeps its machines", live.machines.includes("Our hammer") && live.machines.length === demo.machines.length + 1);
  const named = structuredClone(demo); named.firms = [{ ...named.firms[0], name: "Real Forge", gstin: "03AAAAA1111A1Z5" }]; named.machines.push("Our hammer");
  check("a company and machine the Manager filled are kept", cleanDB(named).firms[0].name === "Real Forge" && cleanDB(named).machines.join() === "Our hammer");
  check("the server accepts it", validateTransition(db, db, "manager") === null);
}

const start = cleanDB(demo), first = load(start, DATA), db = first.next;
console.log("Excel"); {
  const bad = first.plan.rows.filter((r) => r.action === "error");
  check("every row goes in", !bad.length, bad);
  check("the server accepts it", validateTransition(start, db, "manager") === null, validateTransition(start, db, "manager"));
  check("steel of two heats is one stock", stockOfDb(db, by(db, "EN8-50").id) === 2000 && heatBalance(db, "H101", by(db, "EN8-50").id) === 1200 && heatBalance(db, "H102", by(db, "EN8-50").id) === 800);
  check("finished pieces can be sold as first quality", G.gradeStockOf(db, by(db, "HOOK-2").id, "grade-a").qty === 40);
  check("HSN, GST, weight and type are kept", by(db, "HOOK-2").hsn === "73261910" && by(db, "HOOK-2").weightPerPieceKg === 2.1 && by(db, "SCRAP").forgingKind === "Scrap");
  check("pincode and state are kept", db.customers[0].pincode === "121001" && db.customers[1].stateCode === "03");
  check("opening entries wait for approval", db.vouchers.length === 3 && db.vouchers.every((v) => v.status === "Draft" && !A.validateVoucher(db, v)));
  const again = load(db, DATA), moved = again.next;
  check("the same file again adds no stock and no money", moved.vouchers.length === 3 && stockOfDb(moved, by(db, "EN8-50").id) === 2000 && moved.items.length === db.items.length && moved.customers.length === 2);
  const forced = load(db, { "Opening Stock": [{ "Item Code": "HOOK-2", "Opening Qty": 30 }, { "Item Code": "EN8-50", "Opening Qty": 900, "Heat Number": "H101" }] }, { overrideOpening: true });
  check("override corrects pieces, grade and money together", stockOfDb(forced.next, by(db, "HOOK-2").id) === 30 && G.gradeStockOf(forced.next, by(db, "HOOK-2").id, "grade-a").qty === 30 && forced.next.vouchers[0].lines.some((l) => l.credit === 2100));
  check("override never doubles a heat", stockOfDb(forced.next, by(db, "EN8-50").id) === 2000 && forced.plan.summary.error === 1);
  const blank = load(db, { "Item Master": [item("HOOK-2", "Hook 2 ton", "Finished Good", "Nos", 210)] }).next;
  check("a blank cell does not wipe HSN or weight", by(blank, "HOOK-2").hsn === "73261910" && by(blank, "HOOK-2").weightPerPieceKg === 2.1);
  const no = (sheet, row) => load(db, { [sheet]: [row] }).plan.rows[0];
  for (const [name, sheet, row] of [["18% typed as a percent", "Item Master", item("X", "X", "Raw Material", "Kg", 1, { "GST %": 0.18 })], ["a 5 digit HSN", "Item Master", item("X", "X", "Raw Material", "Kg", 1, { "HSN Code": "73261" })],
    ["a wrong forging type", "Item Master", item("X", "X", "Raw Material", "Kg", 1, { "Forging Type": "Scrp" })], ["a wrong state", "Customer Master", { "Customer Name": "X", "State Code": 55 }], ["a wrong pincode", "Customer Master", { "Customer Name": "X", Pincode: 1410 }],
    ["minus balance", "Supplier Master", { "Supplier Name": "X", "Opening Balance (Rs)": -5 }], ["a heat on finished pieces", "Opening Stock", { "Item Code": "HOOK-2", "Opening Qty": 1, "Heat Number": "H9" }]])
    check(`refused with a reason: ${name}`, no(sheet, row).action === "error" && !!no(sheet, row).reason, no(sheet, row));
}

console.log("First order, steel to invoice"); {
  let prev = structuredClone(db);
  const save = (name, fn, role = "manager") => { const n = structuredClone(prev), e = fn(n), p = e || validateTransition(prev, n, role); check(name, !p, p); if (!p) prev = n; };
  save("company is filled", (d) => { Object.assign(d.firms[0], { name: "Real Forge", address: "Focal Point, Ludhiana", billingAddress: "Focal Point, Ludhiana", gstin: "03AAAAA1111A1Z5", state: "Punjab", stateCode: "03", pincode: "141010" }); });
  save("opening entries are approved", (d) => { for (const v of d.vouchers) { v.status = "Posted"; v.postedBy = "manager"; } });
  check("books match and stock value is right", A.trialBalance(prev).tallied && A.balanceOf(prev, "1201") === 124000 && A.balanceOf(prev, "1203") === 8400 && A.balanceOf(prev, "1205") === 9000);
  check("both parties show what is due", A.outstanding(prev, "receivable")[0]?.total === 90000 && A.outstanding(prev, "payable")[0]?.total === 150000);
  save("machine is added", (d) => { d.machines.push("Hammer 1 ton"); });
  save("order is written", (d) => { d.counters.SO = 1; d.salesOrders.unshift({ id: "so1", number: "SO-001", date: today, customerId: d.customers[0].id, customerOrderNumber: "LW/77", deliveryDate: P.addDays(today, 12),
    lines: [{ itemId: by(d, "HOOK-2").id, qty: 300, rate: 240, gstRate: 18, dispatchedQty: 0, gradeId: "grade-a" }], status: "Pending", advanceReceived: 0, advanceAdjusted: 0, invoicedTaxable: 0 }); });
  save("job card is made", (d) => { const r = J.createJob(d, { lineKey: "so1|0", pcs: 310, due: "", rawItemId: by(d, "EN8-50").id, cutKg: 2.6, pieceKg: 2.1, unit: "HRC", lo: 28, hi: 34, needHt: true, by: "manager" }); return r.error; });
  save("it is planned on the machine", (d) => P.savePlan(d, { job: "JC-001", machine: "Hammer 1 ton", perDay: 150, place: 1, by: "manager" }));
  const step = (name, x, role = "store_keeper") => save(name, (d) => J.saveStage(d, "JC-001", x, "staff"), role);
  step("steel from heat H101", { heat: "H101", kg: 830 });
  step("cutting", { pcs: 310, scrap: 9, back: 5, why: "" });
  step("forging", { good: 306, rej: 4, rejWhy: "Not filled", machine: "Hammer 1 ton", operator: "Ramesh" });
  step("trimming", { scrap: 150, why: "" });
  step("sent for heat treatment", { party: "HT works", due: P.addDays(today, 3), rate: 9 });
  step("back from heat treatment", { back: 306, why: "", rate: "" });
  step("quality", { tested: 10, read: 29, high: 33, crack: "No crack", method: "By eye", size: "OK", rej: 2, rejWhy: "Crack", by: "QA" });
  step("packing in boxes", { per: 50, boxItemId: by(prev, "BOX").id, tare: 4 });
  step("dispatch with invoice", { qty: 300, vehicle: "PB10 AB 1234", kata: 654, km: 320, transporter: "Roadways", why: "" }, "manager");
  const dsp = prev.dispatches[0], bill = dsp && B.dispatchBill(prev, dsp).invoice;
  check("the invoice is real: our name, IGST, right amount", dsp?.invoiced && bill.firm.name === "Real Forge" && bill.igst === 12960 && !/demo/i.test(JSON.stringify(dsp)), bill);
  check("the order is complete and the job is finished", prev.salesOrders[0].status === "Completed" && !J.isRunning(J.jobByNumber(prev, "JC-001")));
  check("steel in the store matches by hand: 2000 - 830 + 5", stockOfDb(prev, by(prev, "EN8-50").id) === 1175 && heatBalance(prev, "H101", by(prev, "EN8-50").id) === 375);
  check("finished pieces match by hand: 40 + 304 - 300", stockOfDb(prev, by(prev, "HOOK-2").id) === 44 && G.gradeStockOf(prev, by(prev, "HOOK-2").id, "grade-a").qty === 44);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
