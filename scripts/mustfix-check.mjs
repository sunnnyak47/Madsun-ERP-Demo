// Must-fix 6 (29 Dec 2026) ke server-side test case.
// Chalao: npm run test:mustfix
// lib/*.ts ko temp folder mein compile karke asli validateTransition,
// import planner aur xlsx writer par case chalata hai — koi DB nahi chhoota.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-mustfix-"));
// tsc emit kar deta hai; seed.ts ke .ts-extension import par type error
// aata hai jo runtime ko nahi rokta — asli type check `npx tsc --noEmit` hai.
spawnSync("npx", ["tsc",
  "lib/server-state.ts", "lib/import-template.ts", "lib/xlsx.ts",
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
const { validateTransition } = require(join(out, "server-state.js"));
const { seedDB } = require(join(out, "seed.js"));
const { normalizeDB, returnableQty } = require(join(out, "phase2.js"));
const { planImport } = require(join(out, "import.js"));
const { importTemplateSheets } = require(join(out, "import-template.js"));
const { xlsxWorkbookBlob } = require(join(out, "xlsx.js"));
const { diffSummary } = require(join(out, "relational.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const base = () => normalizeDB(seedDB("auto-parts"));
const clone = (db) => JSON.parse(JSON.stringify(db));
const today = new Date().toISOString().slice(0, 10);

console.log("1. Factory Board machine/operator add");
{
  const prev = base(); const next = clone(prev);
  next.machines.push("Laser Cutting-1"); next.operators.push("Balwinder Singh");
  next.floorEntries.unshift({ id: "fe-test", date: today, machine: "Laser Cutting-1",
    operator: "Balwinder Singh", targetQty: 100, goodQty: 90, rejectQty: 2,
    downtimeMins: 0, pieceRate: 1 });
  check("Manager naya machine/operator add + floor entry chalti hai",
    validateTransition(prev, next, "manager") === null,
    validateTransition(prev, next, "manager") ?? "");
  check("Store Keeper master nahi badal sakta",
    /Only the Manager/.test(validateTransition(prev, next, "store_keeper") ?? ""));
  const dup = clone(prev); dup.machines.push(dup.machines[0].toLowerCase());
  check("Duplicate machine blocked",
    /Duplicate/.test(validateTransition(prev, dup, "manager") ?? ""));
  const unknown = clone(prev);
  unknown.floorEntries.unshift({ id: "fe-x", date: today, machine: "Ghost Machine",
    operator: prev.operators[0], targetQty: 1, goodQty: 1, rejectQty: 0,
    downtimeMins: 0, pieceRate: 0 });
  check("Master mein na ho to floor entry blocked",
    /is not in the master/.test(validateTransition(prev, unknown, "manager") ?? ""));
  const legacy = base(); delete legacy.machines; delete legacy.operators;
  normalizeDB(legacy);
  check("Purana data: master floor entry/job se khud ban jata hai",
    legacy.machines.length >= 4 && legacy.operators.length >= 4);
  check("Audit summary mein machine add dikhta hai",
    diffSummary(prev, next).includes("Machine added: Laser Cutting-1"));
}

console.log("2. Boss branding saaf");
{
  const bad = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|md|json|svg)$/.test(name)) {
        const text = readFileSync(p, "utf8");
        if (/boss engineers|bossengineers|boss-engineers|boss-store/i.test(text)) bad.push(p);
      }
    }
  };
  for (const d of ["app", "lib", "components", "public"]) walk(join(root, d));
  check("User-facing Boss naam/URL kahin nahi", bad.length === 0, bad.join(","));
  check("Alert email Madsun branding",
    readFileSync(join(root, "lib/alerts.ts"), "utf8").includes("MADSUN FACTORY ERP"));
}

console.log("3. Return-to-Store validation");
{
  const prev = base();
  const cap = returnableQty(prev, "i1", "j1"); // issue 840, return 25
  check("Returnable hisaab sahi", cap.issued === 840 && cap.returned === 25 && cap.returnable === 815,
    JSON.stringify(cap));
  const okNext = clone(prev);
  okNext.movements.unshift({ id: "ret-ok", number: "RET-900", date: today,
    type: "Return to Store", itemId: "i1", qty: 100, jobId: "j1" });
  okNext.ledger.unshift({ id: "led-ret-ok", date: today, itemId: "i1",
    docNumber: "RET-900", type: "Return to Store", qtyIn: 100, qtyOut: 0, note: "test" });
  check("Valid return chalta hai", validateTransition(prev, okNext, "store_keeper") === null,
    validateTransition(prev, okNext, "store_keeper") ?? "");
  const excess = clone(prev);
  excess.movements.unshift({ id: "ret-big", number: "RET-901", date: today,
    type: "Return to Store", itemId: "i1", qty: 816, jobId: "j1" });
  check("Issued se zyada return blocked",
    /is more than issued/.test(validateTransition(prev, excess, "store_keeper") ?? ""));
  const noIssue = clone(prev);
  noIssue.movements.unshift({ id: "ret-none", number: "RET-902", date: today,
    type: "Return to Store", itemId: "i2", qty: 10, jobId: "j1" });
  check("Bina issue return blocked",
    /was never issued/.test(validateTransition(prev, noIssue, "store_keeper") ?? ""));
  const noJob = clone(prev);
  noJob.movements.unshift({ id: "ret-nojob", number: "RET-903", date: today,
    type: "Return to Store", itemId: "i1", qty: 10 });
  check("Job-wise return bina job blocked",
    /job number is compulsory/.test(validateTransition(prev, noJob, "store_keeper") ?? ""));
}

console.log("4. PO cancel / short-close / amend");
{
  const prev = base();
  const cancel = clone(prev);
  const po4 = cancel.pos.find((p) => p.id === "po4");
  Object.assign(po4, { status: "Cancelled", closureReason: "Supplier band ho gaya",
    closedBy: "manager", closedDate: today });
  check("Manager PO cancel (reason ke saath) chalta hai",
    validateTransition(prev, cancel, "manager") === null,
    validateTransition(prev, cancel, "manager") ?? "");
  check("Purchase PO cancel nahi kar sakta",
    /Only the Manager/.test(validateTransition(prev, cancel, "purchase") ?? ""));
  const noReason = clone(prev);
  noReason.pos.find((p) => p.id === "po4").status = "Cancelled";
  check("Bina reason cancel blocked",
    /reason is compulsory/.test(validateTransition(prev, noReason, "manager") ?? ""));
  check("Audit summary mein cancel + reason",
    diffSummary(prev, cancel).includes("PO-004 Cancelled: Supplier band ho gaya"));

  const short = clone(prev);
  const po1 = short.pos.find((p) => p.id === "po1");
  Object.assign(po1, { status: "Short Closed", closureReason: "Baaki maal nahi aayega",
    closedBy: "manager", closedDate: today });
  short.prs.find((r) => r.id === "pr4").status = "Approved";
  check("Manager short-close + PR wapas Approved chalta hai",
    validateTransition(prev, short, "manager") === null,
    validateTransition(prev, short, "manager") ?? "");
  const cancelReceived = clone(prev);
  Object.assign(cancelReceived.pos.find((p) => p.id === "po1"),
    { status: "Cancelled", closureReason: "galti", closedBy: "manager", closedDate: today });
  check("Received wala PO cancel blocked (short-close karo)",
    /use Short Close, not Cancel/.test(validateTransition(prev, cancelReceived, "manager") ?? ""));

  const amend = clone(prev);
  const apo = amend.pos.find((p) => p.id === "po4");
  apo.lines[0].qty = 700; apo.lines[0].rate = 80; apo.expectedDate = "2027-01-10";
  apo.amendments = [{ date: today, by: "manager", reason: "Rate badha, qty zyada",
    changes: ["EN8 Round Bar 32mm qty 600 → 700", "rate 78 → 80"] }];
  check("Manager amend (reason + history) chalta hai",
    validateTransition(prev, amend, "manager") === null,
    validateTransition(prev, amend, "manager") ?? "");
  check("Purchase amend nahi kar sakta",
    /Only the Manager/.test(validateTransition(prev, amend, "purchase") ?? ""));
  const silentAmend = clone(prev);
  silentAmend.pos.find((p) => p.id === "po4").lines[0].qty = 9999;
  check("Chup-chaap qty badalna blocked",
    /reason is compulsory/.test(validateTransition(prev, silentAmend, "manager") ?? ""));
  const belowReceived = clone(prev);
  const bpo = belowReceived.pos.find((p) => p.id === "po1");
  bpo.lines[0].qty = 500; // received 540
  bpo.amendments = [{ date: today, by: "manager", reason: "kam karo", changes: ["qty 900 → 500"] }];
  check("Received se kam qty amend blocked",
    /cannot be less than/.test(validateTransition(prev, belowReceived, "manager") ?? ""));
  const gateOnCancelled = clone(cancel);
  gateOnCancelled.gateEntries.unshift({ id: "ge-x", number: "GE-900", date: today,
    poId: "po4", kind: "Normal", supplierInvoice: "INV-X", vehicle: "-",
    lines: [{ itemId: "i1", qty: 10 }], status: "Awaiting QC" });
  check("Cancelled PO par gate entry blocked",
    /gate entry is not allowed on a closed PO/.test(validateTransition(cancel, gateOnCancelled, "store_keeper") ?? ""));
}

console.log("5. PO qty approved PR se validate");
{
  const prev = base(); // PR-003 Approved, i1 x 1200
  const mkPo = (qty, itemId = "i1") => {
    const next = clone(prev);
    next.pos.unshift({ id: "po-new", number: "PO-900", date: today, supplierId: "s1",
      prId: "pr3", expectedDate: today, status: "Open", approvedBy: "Manager",
      lines: [{ itemId, qty, rate: 78, receivedQty: 0 }] });
    next.prs.find((r) => r.id === "pr3").status = "PO Created";
    return next;
  };
  check("Approved qty tak PO chalta hai",
    validateTransition(prev, mkPo(1200), "purchase") === null,
    validateTransition(prev, mkPo(1200), "purchase") ?? "");
  check("Approved se zyada PO blocked",
    /approved PR/.test(validateTransition(prev, mkPo(1201), "purchase") ?? ""));
  check("PR se alag item PO mein blocked",
    validateTransition(prev, mkPo(10, "i2"), "purchase") !== null);
  // Short-closed PO ke baad balance (900-540=360) ka naya PO; 361 blocked.
  const prevShort = base();
  Object.assign(prevShort.pos.find((p) => p.id === "po1"),
    { status: "Short Closed", closureReason: "baaki nahi aayega", closedBy: "manager", closedDate: today });
  prevShort.prs.find((r) => r.id === "pr4").status = "Approved";
  const balancePo = (qty) => {
    const next = clone(prevShort);
    next.pos.unshift({ id: "po-bal", number: "PO-901", date: today, supplierId: "s1",
      prId: "pr4", expectedDate: today, status: "Open", approvedBy: "Manager",
      lines: [{ itemId: "i2", qty, rate: 76, receivedQty: 0 }] });
    next.prs.find((r) => r.id === "pr4").status = "PO Created";
    return next;
  };
  check("Short-close ke baad balance qty ka PO chalta hai",
    validateTransition(prevShort, balancePo(360), "purchase") === null,
    validateTransition(prevShort, balancePo(360), "purchase") ?? "");
  check("Balance se 1 zyada bhi blocked",
    /approved PR/.test(validateTransition(prevShort, balancePo(361), "purchase") ?? ""));
}

console.log("6. Import template");
{
  const sheets = importTemplateSheets();
  const names = sheets.map((s) => s.name);
  check("Template mein 5 master sheet + instructions",
    ["Item Master", "Supplier Master", "Customer Master", "Job Master", "Opening Stock"]
      .every((n) => names.includes(n)), names.join(","));
  const sheetRows = Object.fromEntries(sheets.map((s) => [s.name, s.rows]));
  const { plan } = planImport(base(), sheetRows, { actor: "test" });
  check("Template jaisa hai waisa import preview: example skip, error 0",
    plan.summary.error === 0 && plan.summary.skip >= 5 && plan.summary.add === 0,
    JSON.stringify(plan.summary));
  // Asli data bhar kar dekho — add hona chahiye.
  const filled = clone(sheetRows);
  filled["Item Master"].push(["TEST-001", "Test Item", "Raw Material", "pcs", 10, 5, 50, 10, "A-9", "ST-9", 2, 5, 1, "Bulk"]);
  filled["Opening Stock"].push(["TEST-001", 40, "pcs", "Tester", today]);
  const filledPlan = planImport(base(), filled, { actor: "test" }).plan;
  check("Template mein asli row add hoti hai",
    filledPlan.summary.add === 2 && filledPlan.summary.error === 0,
    JSON.stringify(filledPlan.summary));
  const blob = xlsxWorkbookBlob(sheets);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  check("Template .xlsx bytes valid (PK zip)", bytes[0] === 0x50 && bytes[1] === 0x4b && bytes.length > 1000);
  // Wapas padh kar sheet naam verify karo (read-excel-file app bhi yahi use karta hai).
  const readXlsxFile = (await import("read-excel-file/node")).default;
  const parsed = await readXlsxFile(Buffer.from(bytes));
  check("Download hui file wapas khulti hai, saari sheet ke saath",
    parsed.length === sheets.length &&
    parsed.map((s) => s.sheet).join("|") === names.join("|"),
    parsed.map((s) => s.sheet).join(","));
}

console.log(`\nMust-fix check: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
