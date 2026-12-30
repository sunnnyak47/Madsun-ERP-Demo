// Teeno niche presets ka seed data check — node --experimental-strip-types se chalta hai.
// Owner Control ke 7 feature ka dummy data bhi yahin verify hota hai:
// tower, bahar phansa paisa, yield, rate hike, factory board, dead stock, stockout.
import { seedDB } from "../lib/seed.ts";
import { PRESET_IDS as NICHE_IDS } from "../lib/niche-presets.ts";
import {
  controlTower, dailySummaryText, jobWorkerAgeing, yieldBoard, rateHikes,
  factoryBoard, deadStock, stockoutShield, waLink,
} from "../lib/owner-control.ts";

let fail = 0;
for (const niche of NICHE_IDS) {
  const db = seedDB(niche);
  const stock = (id) => db.ledger.filter((e) => e.itemId === id)
    .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
  const low = db.items.filter((i) => i.reorderLevel > 0 && stock(i.id) <= i.reorderLevel);
  const negative = db.items.filter((i) => stock(i.id) < 0);
  const bahar = jobWorkerAgeing(db);
  const hikes = rateHikes(db);
  const dead = deadStock(db);
  const shield = stockoutShield(db);
  const board = factoryBoard(db);
  const tower = controlTower(db);
  const summary = dailySummaryText(db, true);
  const checks = {
    items40to60: db.items.length >= 40 && db.items.length <= 60,
    suppliers: db.suppliers.length >= 8,
    jobs: db.jobs.length >= 6,
    pendingPR: db.prs.filter((p) => p.status === "Pending Approval").length >= 2,
    qcPending: db.gateEntries.filter((g) => g.status === "Awaiting QC").length >= 1,
    lowStock: low.length >= 3,
    noNegativeStock: negative.length === 0,
    overdueChallan: db.challans.some((c) => c.status !== "Closed" &&
      c.expectedReturnDate < new Date().toISOString().slice(0, 10)),
    dispatchNotInvoiced: db.dispatches.some((x) => !x.invoiced),
    firmDummy: /Demo/.test(db.firms[0].name) && db.firms[0].gstin.includes("DEMO"),
    noBoss: !JSON.stringify(db).includes("Boss"),
    // 1. Control tower + daily summary
    towerRows: tower.length >= 6 && tower.every((t) => t.href && t.action),
    summaryText: summary.includes("Daily Summary") && summary.includes("Pending today"),
    summaryNoMoneyForStore: !dailySummaryText(db, false).includes("₹"),
    waLink: waLink("98140 00101", "test").startsWith("https://wa.me/919814000101?text="),
    // 2. Bahar phansa paisa
    baharValue: bahar.totalValue > 0 && bahar.overdueValue > 0 && bahar.overdueCount >= 2,
    baharVarianceFlag: bahar.rows.some((r) => r.varianceFlag),
    baharReminder: bahar.rows.every((r) => r.reminderLink.includes("wa.me")),
    // 3. Yield / leakage
    yieldExtra: yieldBoard(db).monthExtraValue > 0 &&
      yieldBoard(db).byMachine.some((m) => m.redFlag) &&
      yieldBoard(db).byMachine.some((m) => !m.redFlag),
    // 4. Rate badha (2-3 case)
    rateHikes: hikes.length >= 2 && hikes.every((h) => h.hikePct >= 2 && h.annualImpact > 0),
    // 5. Factory board
    factoryToday: board.todayEntries.length >= 4 && board.todayTarget > board.todayGood &&
      board.downtimeToday > 0 && board.machines.length >= 4,
    factoryStuckJob: board.stuckJobs.some((x) => x.stuckDays >= 2),
    machineOperatorMaster: db.machines.length >= 4 && db.operators.length >= 4 &&
      db.floorEntries.every((e) => db.machines.includes(e.machine) && db.operators.includes(e.operator)),
    pieceRateQcOnly: board.operators.length >= 4 &&
      board.operators.some((o) => o.advance > 0 && o.net === o.earned - o.advance),
    // 6. Soya hua paisa
    deadBuckets: dead.value90 > 0 && dead.buckets.every((b) => b.count >= 1),
    // 7. Stockout shield
    stockoutCover: shield.some((r) => r.daysCover !== null && r.daysCover <= 1.2),
    stockoutDuplicatePo: shield.some((r) => r.openPoQty > 0),
    stockoutWaPo: shield.every((r) => r.poLink.includes("wa.me")),
  };
  const bad = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(`${niche}: items=${db.items.length} low=${low.length} ` +
    `pendingPR=${db.prs.filter((p) => p.status === "Pending Approval").length} ` +
    `tower=${tower.length} bahar=₹${Math.round(bahar.totalValue)} hikes=${hikes.length} ` +
    `dead90=₹${Math.round(dead.value90)} yieldExtra=₹${yieldBoard(db).monthExtraValue} ` +
    (bad.length ? "FAIL " + bad.join(",") : "OK"));
  if (bad.length) fail++;
}
process.exit(fail ? 1 : 0);
