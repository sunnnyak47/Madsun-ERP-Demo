// Teeno niche presets ka seed data check — node --experimental-strip-types se chalta hai.
import { seedDB } from "../lib/seed.ts";
import { NICHE_IDS } from "../lib/niche-presets.ts";

let fail = 0;
for (const niche of NICHE_IDS) {
  const db = seedDB(niche);
  const stock = (id) => db.ledger.filter((e) => e.itemId === id)
    .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
  const low = db.items.filter((i) => i.reorderLevel > 0 && stock(i.id) <= i.reorderLevel);
  const negative = db.items.filter((i) => stock(i.id) < 0);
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
  };
  const bad = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  console.log(`${niche}: items=${db.items.length} low=${low.length} ` +
    `pendingPR=${db.prs.filter((p) => p.status === "Pending Approval").length} ` +
    (bad.length ? "FAIL " + bad.join(",") : "OK"));
  if (bad.length) fail++;
}
process.exit(fail ? 1 : 0);
