// Job Card test: steel se invoice tak, heat, stock, fail lot ki rok.
// Chalao: npm run test:job-card
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-job-card-"));
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/job-card.ts", "--outDir", out,
  "--module", "commonjs", "--target", "es2022", "--esModuleInterop", "--skipLibCheck",
  "--strict", "false", "--moduleResolution", "node10"], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) {
  const p = join(out, f);
  writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"'));
}
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const require = createRequire(import.meta.url);
const J = require(join(out, "job-card.js")), F = require(join(out, "forging.js")), M = require(join(out, "forging-modules.js"));
const H = require(join(out, "lot-hold.js"));
const { validateTransition, maskForRole } = require(join(out, "server-state.js"));
const { seedDB } = require(join(out, "seed.js")), { normalizeDB } = require(join(out, "phase2.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const clone = (x) => JSON.parse(JSON.stringify(x));
// Postgres JSONB keys ka kram badal deta hai — wahi yahan bhi.
const jsonb = (v) => Array.isArray(v) ? v.map(jsonb) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).map((k) => [k, jsonb(v[k])])) : v;
const base = () => normalizeDB(seedDB("auto-parts"));
/** Ek save: draft badlo, phir server ki poori jaanch. */
const step = (db, fn, role = "manager") => {
  const prev = jsonb(clone(db)), next = clone(prev), err = fn(next);
  return err ? { err, db } : { err: validateTransition(prev, clone(next), role), db: next };
};
const newJob = (db, over = {}) => {
  const row = J.openOrderLines(db).find((r) => F.gradeStockOf(db, r.line.itemId, db.grades[0].id).qty > 0) ?? J.openOrderLines(db)[0];
  const r = J.recipeFor(db, row.line.itemId);
  return J.createJob(db, { lineKey: row.key, pcs: 50, due: "2027-01-10", rawItemId: r.rawItemId, cutKg: 3.6, pieceKg: 2.8,
    unit: "HRC", lo: 35, hi: 42, needHt: true, by: "test", ...over });
};
const FULL = {
  mat: { heat: "H-2481", kg: 186 }, cut: { pcs: 50, scrap: 5, back: 0 },
  forge: { good: 49, rej: 1, machine: "Hammer 1", die: "DIE-01", operator: "Ramesh" }, trim: { scrap: 39 },
  send: { party: "Outside heat treater", rate: 14, due: "2027-01-02" }, back: { back: 49 },
  qc: { read: 38, crack: "No crack", by: "Harpreet" }, pack: { per: 25, boxItemId: "", tare: 1.5 },
  disp: { qty: 49, vehicle: "PB10AB1234", kata: 140, km: 35 },
};
const keyNow = (db) => { const d = J.dataOf(J.jobCards(db)[0]), k = J.stageOf(d); return k === "ht" ? (d.ht ? "back" : "send") : k; };
const run = (db, until, over = {}, role = "manager") => {
  let r = { err: null, db };
  for (let i = 0; i < 12 && keyNow(r.db) !== until && keyNow(r.db) !== "done"; i++) {
    const k = keyNow(r.db);
    r = step(r.db, (d) => J.saveStage(d, J.jobCards(d)[0].number, { ...FULL[k], ...(over[k] ?? {}) }, "test"), role);
    if (r.err) return { ...r, at: k };
  }
  return r;
};
const start = (over) => step(base(), (d) => { const r = newJob(d, over); return r.error; });
const save = (db, x, role) => step(db, (d) => J.saveStage(d, J.jobCards(d)[0].number, x, "test"), role);
const card = (db) => J.jobCards(db)[0], data = (db) => J.dataOf(card(db));

console.log("1. Poora safar, har save server se paas");
{
  const s = start();
  check("order line se job bana", !s.err && card(s.db)?.number === "JC-001", s.err);
  const op = card(s.db), raw = data(s.db).rawItemId, scrap = data(s.db).scrapItemId;
  const at = (db) => [F.itemStockOf(db, raw), F.itemStockOf(db, scrap), F.itemStockOf(db, op.itemId), H.heatBalance(db, "H-2481", raw)];
  const a = at(s.db), r = run(s.db, "disp");
  check("dispatch tak sab save", !r.err, `${r.at}: ${r.err}`);
  const b = at(r.db);
  check("steel 186 kg kam", Math.abs(a[0] - b[0] - 186) < 0.01, `${a[0]} ${b[0]}`);
  check("scrap 44 kg badha", Math.abs(b[1] - a[1] - 44) < 0.01);
  check("49 taiyar piece stock mein", b[2] - a[2] === 49);
  check("heat balance 186 kg kam", Math.abs(a[3] - b[3] - 186) < 0.01);
  const batch = r.db.forgingBatches.find((x) => x.jobCard === "JC-001");
  check("ek hi batch, wazan baithta hai", batch && Math.abs(batch.issueKg - 137.2 - batch.scrapKg - batch.burningLossKg) < 0.01);
  check("die ke hits 50 badhe", M.opsOf(r.db, "DieUsage").find((o) => o.batchNumber === "JC-001")?.qty === 50);
  check("batch ka journal draft barabar", (() => { const v = r.db.vouchers.find((x) => x.sourceId === batch.number);
    return v && Math.abs(v.lines.reduce((t, l) => t + l.debit - l.credit, 0)) < 0.01; })());
  const order = r.db.salesOrders.find((o) => o.id === data(r.db).orderId), line = (o) => o.lines.find((l) => l.itemId === op.itemId), sent = line(order).dispatchedQty, n = r.db.dispatches.length;
  const z = save(r.db, FULL.disp);
  check("dispatch + invoice ek saath", !z.err && z.db.dispatches.length === n + 1 && z.db.dispatches[0].invoiced, z.err);
  if (!z.err) {
    const dsp = z.db.dispatches[0], o2 = z.db.salesOrders.find((o) => o.id === order.id);
    check("order rate par bill, heat saath", dsp.lines[0].rate === line(order).rate && dsp.lines[0].heatNumber === "H-2481");
    check("order mein 49 bheje", line(o2).dispatchedQty === sent + 49);
    check("49 stock se gaye", F.itemStockOf(z.db, op.itemId) === a[2]);
    check("job khatam", card(z.db).status === "Dispatched" && J.stageOf(data(z.db)) === "done");
    check("dobara dispatch nahi", !!save(z.db, FULL.disp).err);
    const sp = J.steelSplit(card(z.db));
    check("steel ka hisaab poora", Math.abs(sp.parts.reduce((t, p) => t + p.kg, 0) - sp.kg) < 0.01);
  }
}

console.log("2. Galat entry rukti hai");
{
  const s = start().db;
  check("anjaan heat", /not registered/.test(save(s, { heat: "FAKE-1", kg: 100 }).err));
  check("stock se zyada steel", !!save(s, { heat: "H-2481", kg: 4000 }).err);
  check("fail heat", !!save(s, { heat: "H-2482", kg: 100, cert: "MC-1" }).err);
  const c = run(s, "cut").db;
  check("jitna diya usse zyada nikla", /More came out/.test(save(c, { pcs: 50, scrap: 40, back: 0 }).err));
  check("saw loss par wajah", /reason/.test(save(c, { pcs: 50, scrap: 1, back: 0 }).err));
  check("wajah ke saath save", !save(c, { pcs: 50, scrap: 1, back: 0, why: "Blade was worn" }).err);
  const bk = save(c, { pcs: 40, scrap: 2, back: 39 });
  check("bacha bar store aur heat mein wapas", !bk.err && Math.abs(H.heatBalance(bk.db, "H-2481", data(c).rawItemId) - H.heatBalance(c, "H-2481", data(c).rawItemId) - 39) < 0.01, bk.err);
  const f = run(s, "forge").db;
  check("piece ka hisaab poora", /not accounted/.test(save(f, { ...FULL.forge, good: 45 }).err));
  const t = run(s, "trim").db;
  check("burning loss par wajah", /reason/.test(save(t, { scrap: 20 }).err));
  const b = run(s, "back").db;
  check("bheje se zyada wapas nahi", /Only 49/.test(save(b, { back: 60 }).err));
  check("kam aaye to wajah", /reason/.test(save(b, { back: 47 }).err));
  const sh = save(b, { back: 47, why: "2 cracked" });
  const q = run(sh.db, "pack");
  check("47 hi stock mein aaye", !q.err && q.db.forgingBatches[0].outputs[0].qty === 47, q.err);
  const p = run(s, "disp").db;
  check("kata farak par wajah", /reason/.test(save(p, { ...FULL.disp, kata: 160 }).err));
}

console.log("3. Fail lot ki rok");
{
  const s = start().db, q = run(s, "qc").db, n = q.forgingBatches.length;
  const bad = save(q, { ...FULL.qc, read: 28 });
  check("fail test save, lot ruka", !bad.err && card(bad.db).status === "Stopped", bad.err);
  check("fail maal stock mein nahi aaya", bad.db.forgingBatches.length === n);
  check("ruka lot pack nahi hota", keyNow(bad.db) === "qc");
  check("Today par dikhta hai", J.needsNow(bad.db).some((x) => x.key === "JC-001q"));
  const ok = save(bad.db, FULL.qc);
  check("naya test pass, rok hati", !ok.err && keyNow(ok.db) === "pack", ok.err);
  const again = step(bad.db, (d) => J.heatTreatAgain(d, "JC-001"));
  check("dobara heat treatment", !again.err && keyNow(again.db) === "send", again.err);
  const e = run(again.db, "disp");
  check("dobara treatment ke baad aage", !e.err, `${e.at} ${e.err}`);
  const rej = step(bad.db, (d) => J.closeJob(d, "JC-001", "Rejected", "Too soft"));
  check("fail lot scrap, 137.2 kg", !rej.err && Math.abs(F.itemStockOf(rej.db, data(q).scrapItemId) - F.itemStockOf(q, data(q).scrapItemId) - 137.2) < 0.01, rej.err);
  check("pass lot scrap nahi hota", !!step(ok.db, (d) => J.closeJob(d, "JC-001", "Rejected", "x")).err);

  // Purane tareeke ka batch: heat likhe bina bhi fail maal nahi bikna chahiye.
  const db = base(), b = db.forgingBatches[0], g = b.outputs[0].gradeId, item = b.outputItemId;
  const test = (d, reading) => M.recordHardnessTest(d, { itemId: item, batchNumber: b.number, reading, unit: "HRC", minLimit: 35, maxLimit: 42 }).error;
  const f = step(db, (d) => test(d, 20));
  const all = F.gradeStockOf(db, item, g).qty;
  const sell = (d) => F.recordGradeSale(d, { customerId: d.customers[0].id, itemId: item, gradeId: g, qty: all, rate: 900 }).error;
  check("heat likhe bina fail maal ki bikri ruki", /quality test failed/.test(step(f.db, sell).err));
  const sneaky = clone(f.db); // rok ko bypass karke seedha save
  const pr = clone(sneaky);
  pr.forgingOps = pr.forgingOps.filter((o) => o.kind !== "HardnessTest");
  sell(pr); pr.forgingOps = clone(sneaky.forgingOps);
  check("server bhi rokta hai", /quality test failed/.test(validateTransition(sneaky, pr, "manager") ?? ""), validateTransition(sneaky, pr, "manager"));
  const p = step(f.db, (d) => test(d, 38));
  check("pass ke baad bikri khuli", !p.err && !step(p.db, sell).err, step(p.db, sell).err);
}

console.log("4. Server par chhed-chhaad");
{
  const s = start().db, t = run(s, "trim").db;
  const hack = (db, fn, role = "manager") => { const n = clone(db); fn(n); return validateTransition(jsonb(clone(db)), n, role); };
  check("purana stage badalna", !!hack(t, (d) => { data(d).cut.pcs = 60; }));
  check("stage chhodna", !!hack(t, (d) => { data(d).trim = { scrap: 39 }; data(d).pack = { per: 10, boxes: 5, boxItemId: "", tare: 1 }; }));
  check("bina stock entry ke stage", /stock of/.test(hack(t, (d) => { data(d).trim = { scrap: 39 }; }) ?? ""));
  check("status khud badalna", !!hack(t, (d) => { card(d).status = "Dispatched"; }));
  const q = run(s, "qc").db, bad = save(q, { ...FULL.qc, read: 28 }).db;
  check("fail ko pass likhna", !!hack(bad, (d) => { data(d).qc.pass = true; card(d).status = "Running"; }));
  check("purana test badalna", !!hack(bad, (d) => { const x = M.opsOf(d, "HardnessTest")[0]; x.status = "Pass"; x.qty = 38; }));
  check("jhootha test result", !!hack(q, (d) => { M.recordHardnessTest(d, { itemId: card(d).itemId, batchNumber: "JC-001", reading: 20, unit: "HRC", minLimit: 35, maxLimit: 42 }); M.opsOf(d, "HardnessTest")[0].status = "Pass"; }));
}

console.log("5. Role, cancel, stock mein rakhna");
{
  const s = start().db;
  const mask = maskForRole(clone(s), "store_keeper");
  const names = s.customers.map((c) => c.name);
  check("card mein customer ya rate nahi", !names.some((n) => JSON.stringify(J.jobCards(mask)).includes(n)) && !/"rate":[1-9]/.test(JSON.stringify(J.jobCards(mask))));
  check("store keeper dispatch tak chala sakta hai", !run(s, "disp", {}, "store_keeper").err, run(s, "disp", {}, "store_keeper").err);
  check("store keeper dispatch nahi", !!save(run(s, "disp").db, FULL.disp, "store_keeper").err);
  check("purchase role nahi", !!save(s, FULL.mat, "purchase").err);
  const c = run(s, "cut").db, x = step(c, (d) => J.closeJob(d, "JC-001", "Cancelled", "Order on hold"));
  check("cancel: steel aur heat wapas", !x.err && F.itemStockOf(x.db, data(s).rawItemId) === F.itemStockOf(s, data(s).rawItemId) &&
    H.heatBalance(x.db, "H-2481", data(s).rawItemId) === H.heatBalance(s, "H-2481", data(s).rawItemId), x.err);
  check("cutting ke baad cancel nahi", !!step(run(s, "forge").db, (d) => J.closeJob(d, "JC-001", "Cancelled", "x")).err);
  const k = step(run(s, "disp").db, (d) => J.closeJob(d, "JC-001", "Stock", "Customer wants it later"));
  check("maal stock mein rakh kar band", !k.err && card(k.db).status === "Kept in stock", k.err);
  const nh = start({ needHt: false }), r = run(nh.db, "disp");
  check("bina heat treatment wala job", !r.err && !data(r.db).ht, `${r.at} ${r.err}`);
  check("ek order line do baar nahi banti", J.openOrderLines(s).every((l) => l.line.itemId !== card(s).itemId || l.free < 50));
  // Store Keeper ke batch ki lagat server lagata hai.
  const m = clone(run(s, "disp").db), pv = clone(s), b = m.forgingBatches[0];
  b.rawRatePerKg = 0; b.outputs[0].value = 0; m.vouchers = m.vouchers.filter((v) => v.sourceId !== b.number);
  F.priceMaskedBatches(pv, m);
  check("store keeper batch ki asli lagat aur draft", b.rawRatePerKg > 0 && b.outputs[0].value > 0 && m.vouchers.some((v) => v.sourceId === b.number));
}
console.log(`\nJob card: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
