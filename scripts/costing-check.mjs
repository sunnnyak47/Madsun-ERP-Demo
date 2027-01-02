// Quotation test: rate ka hisaab, asli lagat se milaan, order banna, aur kaun dekh sakta hai.
// Chalao: npm run test:costing
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), out = mkdtempSync(join(tmpdir(), "madsun-costing-"));
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/costing.ts", "lib/seed-forging.ts", "--outDir", out, "--module", "commonjs", "--target", "es2022",
  "--esModuleInterop", "--skipLibCheck", "--strict", "false", "--moduleResolution", "node10"], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) { const p = join(out, f); writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"')); }
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const need = createRequire(import.meta.url), at = (f) => need(join(out, f + ".js"));
const C = at("costing"), P = at("profit"), J = at("job-card"), { seedForgeFactory } = at("seed-forging"), { validateTransition, maskForRole } = at("server-state"), { todayISO } = at("types");

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`  ${ok ? "PASS" : "FAIL"} ${name} ${ok ? "" : JSON.stringify(extra)}`); };
const near = (a, b, by = 0.01) => Math.abs(a - b) <= by, sum = (x) => x.reduce((t, c) => t + c.amount, 0);
const today = todayISO(), plus = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
let ids = 0; const uid = () => `new-${++ids}`, number = (d, p) => { d.counters[p] = (d.counters[p] || 0) + 1; return `${p}-${d.counters[p]}`; };
const demo = seedForgeFactory(), fresh = () => structuredClone(demo), made = P.madeJobs(demo);

console.log("The sum");
// Haath se: 100 achhe ke liye 125 banane pade (20 reject). Steel 2.2 kg x 1.25 = 2.75 kg.
const base = { steelRate: 60, cutKg: 2, endPct: 10, burnPct: 5, pieceKg: 1.6, scrapRate: 30, rejPct: 20, htRate: 8, dieCost: 100000, dieLife: 10000, power: 10, wages: 6, packing: 2, transport: 1, other: 5, officePct: 10, profitPct: 20 };
const s = C.costSheet(base), line = (x, l) => x.lines.find((y) => y.label === l).amount;
check("steel counts end pieces and rejects", near(line(s, "Steel"), 165) && near(s.steelKg, 2.75));
// Flash 2*1.05-1.6 = 0.5 kg x 1.25 + reject 0.25 x 1.6 = 1.025 kg
check("scrap is flash plus rejected pieces, not burnt steel", near(line(s, "Scrap sold back"), -30.75));
check("heat treatment, die, power and wages", near(line(s, "Heat treatment"), 16) && near(line(s, "Die"), 12.5) && near(line(s, "Power and fuel"), 25) && near(line(s, "Wages"), 15));
check("total, office and rate", near(s.direct, 210.75) && near(s.cost, 231.83) && near(s.rate, 289.79));
check("profit is a share of the rate, not of the cost", near((s.rate - s.cost) / s.rate * 100, 20));
check("a die the customer pays is not in the rate", line(C.costSheet(base, "customer"), "Die") === 0);
for (const [name, x] of [["no steel rate", { steelRate: 0 }], ["piece heavier than its steel", { pieceKg: 2.3 }], ["minus cost", { wages: -1 }], ["not a number", { power: NaN }], ["die without life", { dieLife: 0 }], ["100% reject", { rejPct: 100 }], ["100% profit", { profitPct: 100 }]])
  check(`refused: ${name}`, typeof C.costSheet({ ...base, ...x }) === "string");

console.log("Same answer as the real jobs");
let worst = 0;
for (const m of made) {
  const steel = m.costs.find((c) => c.label === "Steel").amount / m.usedKg, sheet = C.costSheet({ ...C.quoteDefaults(demo, m.job.itemId, "", [m]).cost, steelRate: steel });
  const second = m.costs.find((c) => /Second/.test(c.label))?.amount ?? 0;
  worst = Math.max(worst, Math.abs(sheet.direct - (sum(m.costs) - second) / m.made) / (sum(m.costs) / m.made));
}
check(`a quotation with a job's own numbers gives that job's cost (${made.length} jobs)`, made.length > 25 && worst < 0.003, worst);
const rows = P.profitRows(demo).filter((r) => r.kind === "job"), jobOf = (r) => made.find((m) => m.job.number === r.job);
check("one piece costs the same as on the Profit page", rows.length > 25 && rows.every((r) => near(sum(r.costs.filter((c) => !/Transport|Returned/.test(c.label))) / r.pieces, sum(jobOf(r).costs) / jobOf(r).made, 0.01)), rows.length);

console.log("Filled by itself");
const cr = demo.items.find((i) => i.code === "CR-180"), f = C.quoteDefaults(demo, cr.id);
check("steel rate comes from the newest purchase order", f.cost.steelRate === 98 && /^PO-/.test(f.from.steelRate));
check("weights, losses and costs come from past jobs", f.cost.cutKg === 1.62 && f.cost.pieceKg === 1.25 && f.cost.rejPct > 0 && f.cost.power > 0 && f.cost.wages > 0 && f.cost.htRate > 0 && f.cost.dieLife > 0);
const blank = fresh(); blank.forgingOps = []; blank.forgingBatches = [];
const g = C.quoteDefaults(blank, "", blank.items.find((i) => i.code === "C45-50").id);
check("a new factory gets empty boxes, not guesses", g.cost.power === 0 && g.cost.wages === 0 && g.cost.rejPct === 0 && !g.from.power);

console.log("Save, yes and no");
const ask = (d, x = {}) => C.saveQuote(d, { customerId: d.customers[0].id, buyer: "", itemId: cr.id, part: "", drawing: "", rawItemId: f.rawItemId, qty: 1000, cost: f.cost, dieBy: "rate", showSteel: true, rate: 0, validTill: plus(15), delivery: "", payment: "", ...x });
const ok = (prev, next, role = "manager") => validateTransition(prev, next, role);
{
  const a = fresh(), r = ask(a);
  check("saved with the worked out rate", r.op.rate === C.costSheet(f.cost).rate && near(r.op.amount, r.op.rate * 1000) && r.op.number === "QT-005", r);
  check("server accepts it", ok(demo, a) === null, ok(demo, a));
  check("number is not used twice", ask(a).op.number === "QT-006");
  for (const [name, x] of [["no customer", { customerId: "" }], ["no part", { itemId: "" }], ["no quantity", { qty: 0 }], ["no steel", { rawItemId: "" }], ["old date", { validTill: plus(-1) }]]) check(`refused: ${name}`, !!ask(fresh(), x).error);
  const before = structuredClone(a), e = C.saveQuote(a, { ...C.quoteOf(r.op), customerId: r.op.customerId, itemId: cr.id, qty: 1000, rate: 250, validTill: plus(15) }, r.op.id);
  check("a changed rate keeps the old one", e.op.rate === 250 && C.quoteOf(e.op).past.length === 1 && C.quoteOf(e.op).past[0].rate === C.costSheet(f.cost).rate && ok(before, a) === null);

  const b = structuredClone(a), yes = { orderNo: "PO-77", delivery: plus(20), advance: 5000, code: "", customerId: "", stateCode: "" };
  check("yes needs the customer's order number and a date", !!C.quoteWon(b, r.op.id, { ...yes, orderNo: "" }, uid, number) && !!C.quoteWon(b, r.op.id, { ...yes, delivery: "" }, uid, number));
  const w = C.quoteWon(b, r.op.id, yes, uid, number), order = b.salesOrders[0];
  check("yes makes the sales order at the quoted rate", w === null && order.lines[0].rate === 250 && order.lines[0].qty === 1000 && order.advanceReceived === 5000 && order.customerOrderNumber === "PO-77", w);
  check("server accepts the order", ok(a, b) === null, ok(a, b));
  check("the order is ready for a job card", J.openOrderLines(b).some((l) => l.order.id === order.id));
  check("yes cannot be pressed twice", !!C.quoteWon(b, r.op.id, yes, uid, number) && b.salesOrders.length === a.salesOrders.length + 1);
  const c = structuredClone(b); C.quotes(c).find((o) => o.id === r.op.id).rate = 999;
  check("server refuses a change to a closed quotation", !!ok(b, c));
  const h = structuredClone(a); C.quotes(h).find((o) => o.id === r.op.id).status = "Won";
  check("server refuses yes without an order", !!ok(a, h));
  const z = structuredClone(a);
  check("no needs a reason", !!C.quoteLost(z, r.op.id, " ") && C.quoteLost(z, r.op.id, "Rate too high") === null && ok(a, z) === null);
}
{
  const a = fresh(), c45 = a.items.find((i) => i.code === "C45-50").id;
  const r = ask(a, { customerId: "", buyer: "New Buyer", itemId: "", part: "Lever 30", rawItemId: c45, cost: { ...base, steelRate: 61 } }), b = structuredClone(a);
  const yes = { orderNo: "1", delivery: plus(9), advance: 0, code: "lv-30", customerId: "", stateCode: "06" };
  check("a new customer needs a state, a new part needs a free code", !!C.quoteWon(b, r.op.id, { ...yes, stateCode: "" }, uid, number) && !!C.quoteWon(structuredClone(a), r.op.id, { ...yes, code: "CR-180" }, uid, number));
  const d = structuredClone(a), w = C.quoteWon(d, r.op.id, yes, uid, number);
  const item = d.items.find((i) => i.code === "LV-30"), buyer = d.customers.find((x) => x.name === "New Buyer");
  check("yes adds the new customer and the new part", w === null && item?.weightPerPieceKg === 1.6 && buyer?.stateCode === "06" && ok(a, d) === null, w ?? ok(a, d));
  const recipe = J.recipeFor(d, item.id);
  check("the first job card is filled from the quotation", recipe.rawItemId === c45 && recipe.cutKg === 2 && recipe.pieceKg === 1.6, recipe);
}

console.log("Quoted and real");
{
  const op = C.quotes(demo).find((o) => o.status === "Won"), a = C.quoteActual(demo, op), m = made.find((x) => x.job.number === a.jobs[0]);
  check("real cost is the job's cost for one piece", a.jobs.length === 1 && near(a.actualCost, sum(m.costs) / m.made, 0.05), a);
  check("difference in cost is the difference in profit", near(a.quotedProfit - a.actualProfit, a.actualCost - a.quotedCost, 0.02));
  check("it shows that steel was dearer", a.why[0].actual > a.why[0].quoted);
  const bare = fresh(); bare.forgingOps = bare.forgingOps.filter((o) => !["PowerEntry", "FuelEntry", "ServiceBill"].includes(o.kind));
  const p = C.quoteActual(bare, op).lines.find((l) => l.label === "Power and fuel");
  check("a cost with no entry is marked, not taken as zero", p.state === "missing" && p.actual === null, p);
  check("an order with no job yet has no real cost", C.quoteActual(demo, { ...op, data: { ...op.data, orderId: "none" } }) === null);
  const own = fresh(), dear = ask(own, { cost: { ...f.cost, steelRate: 105 } }).op;
  check("a steel rate the Manager typed is not called old", C.steelMoved(own, dear) === null);
  own.pos.forEach((p) => p.lines.forEach((l) => { if (l.itemId === f.rawItemId) l.rate = 110; }));
  check("but a later purchase at a new rate is", C.steelMoved(own, dear).now === 110);
  const open = C.quotes(demo).find((o) => o.itemId === cr.id), mv = C.steelMoved(demo, open);
  check("dearer steel gives a new rate with the same profit share", mv.was === 94 && mv.now === 98 && mv.rate > open.rate);
}

console.log("Every demo factory");
for (const id of Object.keys(at("forging-demos").FORGE_DEMOS)) {
  const x = at("phase2").normalizeDB(seedForgeFactory(undefined, id)), e = validateTransition(x, x, "manager");
  check(`the server accepts the ${id} demo`, e === null, e);
}

console.log("Who can see it");
for (const role of ["store_keeper", "purchase"]) {
  const seen = maskForRole(demo, role), x = fresh(); ask(x);
  check(`${role} gets no quotation`, C.quotes(seen).length === 0 && !JSON.stringify(seen.forgingOps).includes("Demo Farm Implements"));
}
console.log(`costing: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
