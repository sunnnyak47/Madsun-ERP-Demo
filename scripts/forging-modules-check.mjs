// Forging 21 Modules test (29 Dec 2026) — poori list.
// Chalao: npm run test:forging-modules
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-forging-modules-"));
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/forging-modules.ts", "lib/owner-control.ts",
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
const M = require(join(out, "forging-modules.js"));
const F = require(join(out, "forging.js"));
const S = require(join(out, "shop-floor.js"));
const { validateTransition, maskForRole } = require(join(out, "server-state.js"));
const { seedDB } = require(join(out, "seed.js"));
const { normalizeDB } = require(join(out, "phase2.js"));
const { controlTower } = require(join(out, "owner-control.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const base = (niche = "auto-parts") => normalizeDB(seedDB(niche));
const clone = (db) => JSON.parse(JSON.stringify(db));

console.log("0. Seed — teeno niche 21 modules data");
for (const niche of ["auto-parts", "cycle-parts", "fasteners"]) {
  const db = base(niche);
  check(`${niche}: forgingOps seed (${db.forgingOps.length} record)`, db.forgingOps.length >= 15);
  check(`${niche}: heat + die + fuel + hardness seed`,
    M.opsOf(db, "HeatLot").length >= 2 && M.opsOf(db, "Die").length >= 2 &&
    M.opsOf(db, "FuelEntry").length >= 1 && M.opsOf(db, "HardnessTest").length >= 2);
  check(`${niche}: validateTransition seed pass`,
    validateTransition(db, clone(db), "manager") === null,
    validateTransition(db, clone(db), "manager") ?? "");
}

const db = base();
const prevSnapshot = clone(db);
const batch = db.forgingBatches[0];
const output = db.items.find((i) => i.id === batch.outputItemId);
const raw = db.items.find((i) => i.id === batch.rawItemId);
const scrap = db.items.find((i) => i.forgingKind === "Scrap");
const customer = db.customers[0];
const gradeA = db.grades.find((g) => g.code === "A");

console.log("1. Heat/lot traceability");
{
  const t = M.heatTraceability(db, "H-2481");
  check("heat received 5000 kg, batch issue 700", t.receivedKg === 5000 && t.issueKg === 700);
  check("yield % nikla", t.yieldPct > 90, String(t.yieldPct));
  check("rejection % (50/230)", Math.abs(t.rejectionPct - 21.74) < 0.1, String(t.rejectionPct));
  check("lot recall dispatch list", Array.isArray(M.lotRecall(db, "H-2481")));
  const bad = M.recordHeatLot(db, { heatNumber: "", itemId: raw.id, qtyKg: 100 });
  check("bina heat number block", "error" in bad);
}

console.log("2. Die life + cost per piece");
{
  const st = M.dieStatus(db, "DIE-01");
  check("shots 3900 + batch 230 = 4130", st.usedShots === 4130, String(st.usedShots));
  check("80% alert (82.6%)", st.usedPct > 80 && st.alert.includes("80%"), st.alert);
  check("cost per piece planned 85000/5000=17", st.plannedCostPerPiece === 17);
  const dup = M.addDie(db, { code: "DIE-01", name: "x", lifeShots: 100, cost: 1 });
  check("duplicate die block", "error" in dup);
  // Batch ke hits wali die: marammat ke baad life sach mein naye sire se.
  const d = clone(db), vouchers = d.vouchers.length;
  const sent = S.sendDie(d, { code: "DIE-01", party: "Guru Die Works", due: "2027-01-10", cost: 12000 });
  check("marammat par gayi die ruki", !sent && S.dieState(d, "DIE-01") === "Out for repair" && !!S.dieProblem(d, "DIE-01"));
  const back = S.receiveDie(d, { code: "DIE-01", work: "Re-sinking" }), a = M.dieStatus(d, "DIE-01");
  check("wapas aane par hits zero, purane yaad", !back && a.usedShots === 0 && a.pastShots === 4130 && S.dieState(d, "DIE-01") === "Ready", JSON.stringify([back, a]));
  check("lagat per piece poori umar par", a.plannedCostPerPiece === Math.round((85000 + 12000) / (4130 + 5000) * 100) / 100);
  check("marammat apne aap voucher nahi banati", d.vouchers.length === vouchers);
}

console.log("3. Kg+piece dual unit");
{
  const d = M.dualUnitStock(db, output.id);
  check("stock piece + kg dono", d.stockPieces > 0 && d.stockKg > 0);
  check("rate per kg nikla", d.ratePerKg > 0);
  const bad = M.setDualUnit(db, output.id, { secondaryUnit: "Kg", weightPerPieceKg: 0 });
  check("bina wazan block", "error" in bad);
  const ok = M.setDualUnit(db, output.id, {
    secondaryUnit: "Kg", weightPerPieceKg: 2.8, theoreticalWeightKg: 2.75,
  });
  check("dual unit set", !("error" in ok) && output.secondaryUnit === "Kg");
}

console.log("4. Burning loss % report");
{
  const r = M.burningLossReport(db, 2.5);
  check("batch burning 15/700=2.14%", Math.abs(r.rows[0].burningPct - 2.14) < 0.01);
  check("machine/operator group bana", r.byMachine.length >= 1 && r.byOperator.length >= 1);
  check("nuksan ₹ mein", r.totalLossValue > 0);
  const strict = M.burningLossReport(db, 2);
  check("target 2% par laal flag", strict.overTargetCount >= 1);
}

console.log("5. Billet cutting");
{
  const calc = M.billetCuttingCalc({
    barLengthMm: 6000, cutLengthMm: 145, kerfMm: 3, barWeightKg: 118, bars: 2,
  });
  check("40 piece/bar, kul 80", calc.piecesPerBar === 40 && calc.pieces === 80);
  check("tukda + loss hisaab", calc.remnantKg > 0 && calc.cuttingLossPct > 0);
  check("cut weight per piece", calc.cutWeightPerPieceKg > 2 && calc.cutWeightPerPieceKg < 3);
  const rawBefore = F.itemStockOf(db, raw.id);
  const r = M.recordBilletCutting(db, {
    barItemId: raw.id, billetItemId: output.id, scrapItemId: scrap.id,
    heatNumber: "H-2482", barLengthMm: 6000, cutLengthMm: 145,
    barWeightKg: 118, bars: 1,
  });
  check("cutting save, bar stock kam", !("error" in r) &&
    F.itemStockOf(db, raw.id) === rawBefore - 118);
}

console.log("6. Fuel per kg + 11. Power per batch");
{
  const f = M.fuelReport(db);
  check("fuel per kg nikla", f.fuelPerKg > 0 && f.costPerKg > 0);
  const bad = M.recordFuelEntry(db, {
    fuelType: "Gas", litres: 0, ratePerLitre: 52, productionKg: 700,
  });
  check("bina litre block", "error" in bad);
  const p = M.powerReport(db);
  check("power unit/kg (186/700)", Math.abs(p.unitPerKg - 0.266) < 0.01, String(p.unitPerKg));
  const badP = M.recordPowerEntry(db, {
    meterStart: 100, meterEnd: 90, ratePerUnit: 8, productionKg: 700,
  });
  check("ulti meter reading block", "error" in badP);
}

console.log("7. Piece-rate mahine ka hisaab");
{
  const month = new Date().toISOString().slice(0, 7);
  const r = M.pieceRateMonthly(db, month);
  check("operator rows bane", Array.isArray(r.rows));
  // Seed floor entries purani date ki ho sakti hain — apni entry daal kar check.
  db.operators.push("Test Operator");
  db.floorEntries.push({
    id: "fe-test", date: month + "-15", machine: db.machines[0],
    operator: "Test Operator", targetQty: 100, goodQty: 90, rejectQty: 10,
    downtimeMins: 30, downtimeReason: "Die change", pieceRate: 12, advance: 200,
  });
  const r2 = M.pieceRateMonthly(db, month);
  const row = r2.rows.find((x) => x.operator === "Test Operator");
  check("sirf QC pass par paisa 90x12=1080, payable 880",
    row && row.amount === 1080 && row.payable === 880, JSON.stringify(row));
  const draft = M.pieceRateWagesDraft(db, month, "manager");
  check("wages draft bana", !("error" in draft));
  const again = M.pieceRateWagesDraft(db, month, "manager");
  check("dobara draft block", "error" in again);
}

console.log("8. Scrap sale hisaab");
{
  const r = M.scrapSaleReport(db);
  check("scrap bana/bika/stock hisaab", r.generatedKg > 0 && r.soldKg >= 120);
  check("scrap income ₹", r.income > 0);
  const stockBefore = F.itemStockOf(db, scrap.id);
  const sale = M.recordScrapSale(db, {
    scrapItemId: scrap.id, customerId: customer.id, qtyKg: 50, ratePerKg: 34,
  });
  check("scrap sale stock kam + invoice draft",
    !("error" in sale) && F.itemStockOf(db, scrap.id) === stockBefore - 50 &&
    !!sale.invoice);
  const tooMuch = M.recordScrapSale(db, {
    scrapItemId: scrap.id, customerId: customer.id, qtyKg: 99999, ratePerKg: 34,
  });
  check("stock se zyada scrap block", "error" in tooMuch);
}

console.log("9. Asal piece cost");
{
  const c = M.pieceCost(db, batch.number, customer.id);
  check("cost per piece nikla", c && c.costPerPiece > 0, JSON.stringify(c?.costPerPiece));
  check("fuel+power+die cost juda", c.fuelCost > 0 && c.powerCost > 0 && c.dieCost > 0);
  check("scrap value minus hua", c.scrapValue > 0);
  check("margin laal/hara hisaab", typeof c.profitable === "boolean" && c.saleRate > 0);
}

console.log("10. Hammer/press downtime");
{
  const rows = M.downtimeReport(db);
  check("machine rows bane", rows.length >= 1);
  check("achievement % + downtime ghante",
    rows.every((r) => r.achievementPct >= 0 && r.downtimeHours >= 0));
}

console.log("12. Heat treatment + ITC-04");
{
  const r = M.itc04Report(db);
  check("ITC-04 rows + pending", r.rows.length >= 1 && r.totalPendingQty >= 30);
  const ht = M.recordHeatTreatment(db, {
    partyName: "Test HT", itemId: output.id, qty: 100, weightKg: 280,
    process: "Normalizing", ratePerKg: 10,
    expectedReturnDate: new Date().toISOString().slice(0, 10),
  });
  check("heat treatment challan + accrual", !("error" in ht) && ht.op.amount === 2800);
  const ret = M.returnHeatTreatment(db, {
    opId: ht.op.id, returnedQty: 100, returnedWeightKg: 278, rejectedQty: 2,
  });
  check("poora wapas = Closed", !("error" in ret) && ret.op.status === "Closed");
  const over = M.returnHeatTreatment(db, {
    opId: ht.op.id, returnedQty: 1, returnedWeightKg: 3,
  });
  check("bheje se zyada wapas block", "error" in over);
}

console.log("13. Hardness certificate");
{
  const h = M.hardnessReport(db);
  check("pass/fail hisaab", h.total >= 2 && h.pass >= 1 && h.fail >= 1);
  check("fail lot dispatch block", M.dispatchHardnessBlock(db, undefined, "H-2482").includes("FAIL"));
  check("pass lot block nahi", M.dispatchHardnessBlock(db, undefined, "H-2481") === "");
}

console.log("14. Customer grade rate");
{
  const rate = M.customerGradeRate(db, customer.id, output.id, gradeA.id);
  check("customer rate mila", rate > 0);
  M.setCustomerGradeRate(db, {
    customerId: customer.id, itemId: output.id, gradeId: gradeA.id, rate: 999,
  });
  check("rate badla, purana record raha",
    M.customerGradeRate(db, customer.id, output.id, gradeA.id) === 999 &&
    M.opsOf(db, "CustomerGradeRate").some((o) => o.data.previousRate !== undefined));
}

console.log("15. Maintenance schedule");
{
  const alerts = M.maintenanceAlerts(db);
  check("due alert list", alerts.length >= 1);
  const d = clone(db), machine = S.machineNames(d)[0], today = new Date().toISOString().slice(0, 10);
  check("service lagi", !S.planService(d, { machine, task: "Belt check", due: today, days: 15 }));
  check("wahi service do baar nahi", !!S.planService(d, { machine, task: "belt check", due: today }));
  const plan = S.servicesOf(d, machine).find((o) => o.data.task === "Belt check");
  check("ho gayi, agli 15 din baad", !S.doService(d, { id: plan.id, party: S.OWN }) &&
    S.servicesOf(d, machine).find((o) => o.data.task === "Belt check").data.dueDate === new Date(Date.parse(today) + 15 * 86400000).toISOString().slice(0, 10));
}

console.log("16. Weighbridge + 17. Freight");
{
  const wb = M.recordWeighbridge(db, {
    vehicle: "PB10-TEST-1", grossKg: 8000, tareKg: 3000, invoiceWeightKg: 4900,
  });
  check("net 5000, farak 100 flag", !("error" in wb) && wb.netKg === 5000 && wb.flag.length > 0);
  const bad = M.recordWeighbridge(db, {
    vehicle: "X", grossKg: 100, tareKg: 200, invoiceWeightKg: 0,
  });
  check("gross<tare block", "error" in bad);
  const fr = M.recordFreight(db, {
    transporter: "Test Transport", weightKg: 5000, freightAmount: 10000,
    tdsRate: 1, paidBy: "Us",
  });
  check("freight TDS 100, payable 9900, per kg 2",
    !("error" in fr) && fr.tds === 100 && fr.payable === 9900 && fr.perKg === 2);
  check("freight report payable", M.freightReport(db).totalPayable > 0);
}

console.log("18. Tool room + 19. Energy audit");
{
  const rep = M.toolRoomReport(db);
  check("tool list + issued", rep.tools.length >= 2 && rep.issued.length >= 1);
  check("calibration due flag", rep.calibrationDue.length >= 1);
  const ret = M.returnTool(db, "PUNCH-01");
  check("tool return + use count", !("error" in ret) && ret.tool.status === "In Store");
  const ea = M.energyAudit(db);
  check("energy mahina row + per kg", ea.rows.length >= 1 && ea.rows[0].energyCostPerKg > 0);
  check("sabse mehenga batch", !!ea.costliestBatch);
}

console.log("20. Export packing + 21. PPAP");
{
  const calc = M.exportPackingCalc({
    pieces: 1200, piecesPerBox: 50, boxesPerPallet: 12,
    netWeightPerPieceKg: 2.8, boxTareKg: 1.2, palletTareKg: 18,
  });
  check("24 box, 2 pallet, gross hisaab",
    calc.boxes === 24 && calc.pallets === 2 &&
    Math.abs(calc.grossKg - (3360 + 28.8 + 36)) < 0.01, JSON.stringify(calc));
  const pl = M.packingList(db, M.opsOf(db, "ExportPacking")[0].id);
  check("packing list data", !!pl && pl.boxes > 0 && pl.grossKg > pl.netKg);
  const ppap = M.ppapChecklist(db, output.id, customer.id);
  check("PPAP checklist 9 doc, kuch ready", ppap.total === 9 && ppap.ready >= 5);
  const add = M.addPpapDoc(db, {
    itemId: output.id, customerId: customer.id, docType: "PFMEA", status: "Approved",
  });
  check("PPAP doc update", !("error" in add) && add.op.status === "Approved");
}

console.log("Masking + Owner Control");
{
  const masked = maskForRole(clone(db), "store_keeper");
  check("store keeper ko forging amount/rate 0",
    masked.forgingOps.every((o) => o.amount === 0 && o.rate === 0));
  check("customer grade rate store keeper ko nahi",
    !masked.forgingOps.some((o) => o.kind === "CustomerGradeRate"));
  const maskedPurchase = maskForRole(clone(db), "purchase");
  check("customer grade rate purchase ko bhi nahi",
    !maskedPurchase.forgingOps.some((o) => o.kind === "CustomerGradeRate"));
  const tower = controlTower(db);
  check("tower mein die/maintenance/hardness alert",
    tower.some((r) => r.key === "die-life") &&
    tower.some((r) => r.key === "maintenance") &&
    tower.some((r) => r.key === "hardness-fail"),
    tower.map((r) => r.key).join(","));
  check("validateTransition naye data par pass",
    validateTransition(prevSnapshot, db, "manager") === null,
    validateTransition(prevSnapshot, db, "manager") ?? "");
}

console.log(`\nForging modules test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
