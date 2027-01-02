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
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/job-card.ts", "lib/bills.ts", "lib/quality.ts", "lib/owner-control.ts", "--outDir", out,
  "--module", "commonjs", "--target", "es2022", "--esModuleInterop", "--skipLibCheck",
  "--strict", "false", "--moduleResolution", "node10"], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) {
  const p = join(out, f);
  writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"'));
}
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const require = createRequire(import.meta.url);
const J = require(join(out, "job-card.js")), F = require(join(out, "forging.js")), M = require(join(out, "forging-modules.js"));
const { runAccountingAuto, ensureChart, outstanding } = require(join(out, "accounting.js"));
const { runJobAccounts, jobWip, wipSummary } = require(join(out, "job-accounts.js")), B = require(join(out, "bills.js"));
const H = require(join(out, "lot-hold.js")), S = require(join(out, "shop-floor.js")), Q = require(join(out, "quality.js"));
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
  if (err) return { err, db };
  const problem = validateTransition(prev, clone(next), role);
  if (!problem) { runAccountingAuto(next); runJobAccounts(next); } // server save ke baad yahi chalta hai
  return { err: problem, db: next };
};
const newJob = (db, over = {}) => {
  const row = J.openOrderLines(db).find((r) => F.gradeStockOf(db, r.line.itemId, db.grades[0].id).qty > 0) ?? J.openOrderLines(db)[0];
  const r = J.recipeFor(db, row.line.itemId);
  return J.createJob(db, { lineKey: row.key, pcs: 50, due: "2027-01-10", rawItemId: r.rawItemId, cutKg: 3.6, pieceKg: 2.8,
    unit: "HRC", lo: 35, hi: 42, needHt: true, by: "test", ...over });
};
const FULL = {
  mat: { heat: "H-2481", kg: 186 }, cut: { pcs: 50, scrap: 5, back: 0 },
  forge: { good: 49, rej: 1, rejWhy: "Not filled", machine: "Hammer 1", die: "DIE-01", operator: "Ramesh" }, trim: { scrap: 39 },
  send: { party: "Outside heat treater", rate: 14, due: "2027-01-02" }, back: { back: 49 },
  qc: { tested: 5, read: 38, high: 40, crack: "No crack", method: "MPI (magnetic)", size: "OK", rej: 0, rejWhy: "", by: "Harpreet" }, pack: { per: 25, boxItemId: "", tare: 1.5 },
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
  F.priceMaskedBatches(pv, m); runJobAccounts(m);
  check("store keeper batch ki asli lagat aur draft", b.rawRatePerKg > 0 && b.outputs[0].value > 0 && m.vouchers.some((v) => v.sourceId === b.number));
}
console.log("6. Khaata: WIP, ek hi baar");
{
  const net = (db, code, pick) => { const id = db.accounts.find((a) => a.code === code).id;
    return db.vouchers.filter(pick).flatMap((v) => v.lines).filter((l) => l.accountId === id).reduce((t, l) => t + l.debit - l.credit, 0); };
  const s = start().db, old = new Set(s.vouchers.map((v) => v.id)), mine = (v) => !old.has(v.id);
  const near = (a, b) => Math.abs(a - b) < 0.02, rate = (db, id) => db.items.find((i) => i.id === id).rate;
  const d0 = data(s), steelRs = 186 * rate(s, d0.rawItemId), sr = rate(s, d0.scrapItemId);
  const c = run(s, "cut").db;
  check("steel diya: raw se WIP", near(net(c, "1202", mine), steelRs) && near(net(c, "1201", mine), -steelRs), `${net(c, "1202", mine)} ${steelRs}`);
  check("chalte job ka WIP dikhta hai", wipSummary(c).jobs === 1 && near(wipSummary(c).value, steelRs));
  const bk = save(c, { pcs: 40, scrap: 2, back: 39 }).db;
  check("lauta bar raw mein, tukde scrap mein", near(net(bk, "1201", mine), -147 * rate(s, d0.rawItemId)) && near(net(bk, "1204", mine), 2 * sr));
  const p = run(s, "disp").db, b = p.forgingBatches.find((x) => x.jobCard === "JC-001");
  check("QC pass par WIP zero", near(jobWip(p, "JC-001"), 0) && near(net(p, "1202", mine), 0));
  check("finished ki value batch jitni", near(net(p, "1203", mine), b.outputs[0].value), `${net(p, "1203", mine)} ${b.outputs[0].value}`);
  check("scrap ek hi baar chadha", near(net(p, "1204", mine), 44 * sr), String(net(p, "1204", mine)));
  check("dobara chalane par nayi entry nahi", runJobAccounts(clone(p)).length === 0);
  const z = save(p, FULL.disp).db;
  check("dispatch ki lagat = job ki lagat, stock zero", near(net(z, "1203", mine), 0) && near(net(z, "5002", mine), b.outputs[0].value), `${net(z, "1203", mine)}`);
  const bad = save(run(s, "qc").db, { ...FULL.qc, read: 28 }).db, rej = step(bad, (d) => J.closeJob(d, "JC-001", "Rejected", "Too soft")).db;
  check("fail lot: WIP zero, nuksaan darj", near(net(rej, "1202", mine), 0) && net(rej, "5009", mine) > 0 && near(net(rej, "1204", mine), (44 + 137.2) * sr));
  const can = step(c, (d) => J.closeJob(d, "JC-001", "Cancelled", "Hold")).db;
  check("cancel: sab wapas raw mein", near(net(can, "1202", mine), 0) && near(net(can, "1201", mine), 0));
  const dear = clone(c); dear.items.find((i) => i.id === d0.rawItemId).rate *= 1.5;
  const q2 = run(dear, "disp").db;
  check("beech mein rate badla to bhi WIP zero, batch purane bhaav par", near(net(q2, "1202", mine), 0) && near(net(q2, "1203", mine), q2.forgingBatches[0].outputs[0].value), q2.forgingBatches[0]?.outputs[0].value);
  // Purane tareeke se khatam job (1201 seedha) ko dobara nahi chhedna.
  const legacy = clone(p); legacy.vouchers = legacy.vouchers.filter((v) => !["JobSteel", "JobCut", "JobTrim"].includes(v.source));
  check("purane khatam job ko nahi chhedta", runJobAccounts(legacy).length === 0);
  const zero = clone(s); zero.items.find((i) => i.id === d0.rawItemId).rate = 0;
  check("rate na ho to entry nahi, galti bhi nahi", !run(zero, "disp").err && !run(zero, "disp").db.vouchers.some((v) => v.source === "JobSteel"));
  const dv = p.vouchers.find((v) => v.source === "JobTrim");
  check("draft voucher Manager hata sakta hai", !step(p, (d) => { d.vouchers = d.vouchers.filter((v) => v.id !== dv.id); }).err);
  const done = step(p, (d) => { d.vouchers.find((v) => v.id === dv.id).status = "Posted"; });
  check("posted voucher nahi hat sakta", !done.err && /cannot be deleted/.test(step(done.db, (d) => { d.vouchers = d.vouchers.filter((v) => v.id !== dv.id); }).err ?? ""));
}

console.log("7. Bill: job work, bijli, fuel");
{
  const month = M.opsOf(base(), "PowerEntry")[0].date.slice(0, 7), G = "03ABCDE1234F1Z5";
  const day = M.opsOf(base(), "PowerEntry")[0].date;
  const near = (a, b) => Math.abs(a - b) < 0.02;
  const db = base(), w = B.unbilledWork(db), ht = w.find((x) => x.number.startsWith("HT-"));
  check("bhejne par kharcha nahi chadhta", !db.vouchers.some((v) => ["HeatTreatment", "ChallanReturn", "FuelEntry", "PowerEntry"].includes(v.source)));
  check("lauta kaam bill ke intezaar mein", ht && ht.expected === 504 * 14, JSON.stringify(w));
  const bill = { type: "Job work", party: ht.party, gstin: G, billNumber: "ht/55", date: day, taxable: 7056, gstRate: 18, tdsRate: 2, covers: [ht.number], by: "test" };
  const enter = (d, x) => step(d, (n) => B.saveBill(n, x).error);
  const ok = enter(db, bill);
  check("job work bill save", !ok.err, ok.err);
  const v = ok.db.vouchers.find((x) => x.source === "ServiceBill"), party = ok.db.accounts.find((a) => a.id === v.partyAccountId);
  check("party ke khaate mein, GST aur TDS ke saath", v.status === "Posted" && party.partyType === "Job Worker" &&
    near(v.lines.find((l) => l.accountId === party.id).credit, Math.round(7056 + 1270.08 - 141.12)), JSON.stringify(v.lines));
  check("job worker payable mein dikhta hai", outstanding(ok.db, "payable").some((r) => r.account.id === party.id));
  check("wahi bill dobara nahi", /already entered/.test(enter(ok.db, bill).err));
  check("wahi challan doosre bill mein nahi", /already billed/.test(enter(ok.db, { ...bill, billNumber: "HT/56" }).err));
  check("tay rate se zyada par wajah", /agreed rate/.test(enter(db, { ...bill, taxable: 8000 }).err) && !enter(db, { ...bill, taxable: 8000, why: "Extra tempering" }).err);
  check("GST ke liye GSTIN zaroori", /GSTIN/.test(enter(db, { ...bill, gstin: "" }).err));
  const rev = step(ok.db, (d) => { const x = d.vouchers.find((y) => y.id === v.id), r = require(join(out, "accounting.js")).reversalVoucher(d, x); d.vouchers.unshift(r); x.status = "Reversed"; x.reversedBy = r.id; });
  check("ulta karne par dobara bill ho sakta hai", !rev.err && !enter(rev.db, bill).err, rev.err ?? enter(rev.db, bill).err);
  const accrued = clone(db); ensureChart(accrued);
  const acc = (c) => accrued.accounts.find((a) => a.code === c).id;
  const old = (status) => { const x = clone(accrued); x.vouchers.unshift({ id: "old1", number: "JV-900", type: "Journal", date: day, narration: "old", status, source: "HeatTreatment", sourceId: ht.number,
    lines: [{ accountId: acc("5003"), debit: 7056, credit: 0 }, { accountId: acc("2401"), debit: 0, credit: 7056 }] }); return x; };
  const cost = (d) => { const id = d.accounts.find((a) => a.code === "5003").id; return d.vouchers.filter((x) => x.source === "HeatTreatment" || x.source === "ServiceBill").flatMap((x) => x.lines).filter((l) => l.accountId === id).reduce((t, l) => t + l.debit - l.credit, 0); };
  const e1 = enter(old("Draft"), bill), e2 = enter(old("Posted"), { ...bill, taxable: 7000 });
  check("purana draft hata, kharcha ek baar", !e1.err && near(cost(e1.db), 7056), `${e1.err} ${cost(e1.db)}`);
  check("purani posted entry ke saath bhi ek baar", !e2.err && near(cost(e2.db), 7000), `${e2.err} ${cost(e2.db)}`);
  const pw = { type: "Electricity", party: "PSPCL", billNumber: "E-1", date: day, month, taxable: 42500, gstRate: 0, units: 5000 };
  const e = enter(db, pw);
  check("bijli ka bill, bina GST", !e.err && e.db.vouchers.find((x) => x.source === "ServiceBill").lines.length === 2, e.err);
  check("meter entry se milaan", B.readings(db, "Electricity", month).units === 186);
  const paid = clone(db); paid.vouchers.unshift({ id: "old2", number: "JV-901", type: "Journal", date: day, narration: "old", status: "Posted", source: "PowerEntry", sourceId: M.opsOf(db, "PowerEntry")[0].number,
    lines: [{ accountId: acc("5005"), debit: 10, credit: 0 }, { accountId: acc("1002"), debit: 0, credit: 10 }] });
  check("purani posted entry ho to do baar nahi", /Reverse them/.test(enter(paid, pw).err));
  check("store keeper ko bill nahi dikhta", !maskForRole(clone(ok.db), "store_keeper").forgingOps.some((o) => o.kind === "ServiceBill"));
  check("bina voucher ka bill server rokta hai", /no accounts entry/.test(step(db, (d) => { B.saveBill(d, bill); d.vouchers = d.vouchers.filter((x) => x.source !== "ServiceBill"); }).err ?? ""));
  check("save hua bill badalta nahi", /cannot be changed/.test(step(ok.db, (d) => { d.forgingOps.find((o) => o.kind === "ServiceBill").amount = 1; }).err ?? ""));
}

console.log("8. Scrap: ek dispatch, ek invoice");
{
  const db = base(), scrap = db.items.find((i) => i.forgingKind === "Scrap"), have = F.itemStockOf(db, scrap.id), old = new Set(db.vouchers.map((v) => v.id));
  const sell = (d, over = {}) => M.recordScrapSale(d, { scrapItemId: scrap.id, customerId: d.customers[0].id, qtyKg: 50, ratePerKg: 34, vehicle: "PB10AB1", distanceKm: 20, ...over }).error;
  const r = step(db, (d) => sell(d)), dsp = r.db.dispatches[0], made = r.db.vouchers.filter((v) => !old.has(v.id));
  check("scrap invoice bana", !r.err && dsp.invoiced && !!dsp.invoiceNumber, r.err);
  check("stock 50 kg kam", F.itemStockOf(r.db, scrap.id) === have - 50);
  const amt = (code) => { const id = r.db.accounts.find((a) => a.code === code).id; return made.flatMap((v) => v.lines).filter((l) => l.accountId === id).reduce((t, l) => t + l.credit - l.debit, 0); };
  check("bikri ek baar, Scrap Sales mein", made.filter((v) => v.type === "Sales Invoice").length === 1 && amt("4003") === 1700 && amt("4001") === 0);
  check("scrap stock ki value kam, finished ki nahi", amt("1204") === 50 * scrap.rate && amt("1203") === 0);
  check("bina rate ke nahi", /rate/.test(sell(clone(db), { ratePerKg: 0 })));
  check("report mein ek baar", M.scrapSaleReport(r.db).soldKg === M.scrapSaleReport(db).soldKg + 50);
  const run1 = run(start().db, "send").db;
  check("chalte job ka scrap bhi bana hua ginta hai", Math.abs(M.scrapSaleReport(run1).generatedKg - M.scrapSaleReport(db).generatedKg - 44) < 0.01);
}
console.log("9. Die aur machine ki rok, server par bhi");
{
  const f = run(start().db, "forge").db, role = "store_keeper";
  const go = (db, over = {}, r) => save(db, { ...FULL.forge, ...over }, r).err ?? "";
  check("die chunna zaroori", /Choose the die/.test(go(f, { die: "" })));
  check("reject ki wajah zaroori", /why/.test(go(f, { rejWhy: "" })));
  check("trimming die forging mein nahi dikhti", S.diesFor(f, card(f).itemId).every((d) => d.dieId !== "DIE-02"));
  const sent = step(f, (d) => S.sendDie(d, { code: "DIE-01", party: "Guru Die Works", due: "2027-01-10", cost: 12000 }));
  check("bahar gayi die se forging nahi", !sent.err && /out for repair/.test(go(sent.db)), sent.err);
  check("doosri die na ho to bina die chal sakta hai", !S.needsDie(sent.db, card(f).itemId) && !go(sent.db, { die: "" }));
  check("do baar nahi bhej sakte", !!step(sent.db, (d) => S.sendDie(d, { code: "DIE-01", party: "x", due: "2027-01-10" })).err);
  const back = step(sent.db, (d) => S.receiveDie(d, { code: "DIE-01", work: "Re-sinking" }), role);
  check("store keeper wapas le sakta hai, life naye sire se", !back.err && M.dieStatus(back.db, "DIE-01").usedShots === 0 && !go(back.db), back.err);
  check("life badalna sirf Manager", !!step(sent.db, (d) => S.receiveDie(d, { code: "DIE-01", life: 9000, work: "x" }), role).err &&
    !step(sent.db, (d) => S.receiveDie(d, { code: "DIE-01", life: 9000, work: "x" })).err);
  const worn = clone(f); M.opsOf(worn, "Die").find((o) => o.dieId === "DIE-01").qty = 4000;
  check("life khatam: wajah ke bina nahi", /reason/.test(go(worn)) && !go(worn, { why: "New die comes on Monday" }), go(worn));
  const bill = B.unbilledWork(back.db).find((w) => w.type === "Repairs");
  check("marammat bill ke intezaar mein", bill?.account === "5010" && bill.expected === 12000, JSON.stringify(bill));
  const billed = step(back.db, (d) => B.saveBill(d, { type: "Repairs", party: "Guru Die Works", billNumber: "G-1", date: "2026-12-29", taxable: 12000, gstRate: 0, covers: [bill.number], by: "t" }).error);
  const id = (c) => billed.db.accounts.find((a) => a.code === c).id;
  check("bill 5010 mein ek baar", !billed.err && billed.db.vouchers.find((v) => v.source === "ServiceBill").lines.some((l) => l.accountId === id("5010") && l.debit === 12000) &&
    !B.unbilledWork(billed.db).some((w) => w.type === "Repairs"), billed.err);
  const dead = step(f, (d) => S.retireDie(d, "DIE-01", "Broken"));
  check("band die nahi chalti", !dead.err && /retired/.test(go(dead.db)));
  check("die band karna sirf Manager", !!step(f, (d) => S.retireDie(d, "DIE-01", "Broken"), role).err);

  const m = clone(f); m.machines = [...f.machines, "Hammer 1", "Hammer 2"];
  const now = S.nowLocal(), stop = step(m, (d) => S.stopMachine(d, { machine: "Hammer 1", reason: "Ram guide broken", from: now }), role);
  check("ruki machine par forging nahi", !stop.err && /stopped/.test(go(stop.db)) && !go(stop.db, { machine: "Hammer 2" }), stop.err);
  check("Today par dikhti hai", J.needsNow(stop.db).some((x) => /Hammer 1 is stopped/.test(x.text)));
  check("aage ka samay nahi", !!S.stopMachine(clone(m), { machine: "Hammer 1", reason: "x", from: "2099-01-01T10:00" }));
  const on = step(stop.db, (d) => S.startMachine(d, { machine: "Hammer 1", to: S.nowLocal(), work: "New guide", party: "Modern Engineers" }), role);
  check("chalu hone par rok hati", !on.err && !go(on.db), on.err);
  check("bahar ki marammat 6006 mein", B.unbilledWork(on.db).find((w) => w.type === "Repairs")?.account === "6006");
  const hack = (db, fn, r = "manager") => { const n = clone(db); fn(n); return validateTransition(jsonb(clone(db)), n, r); };
  const dieOf = (d) => M.opsOf(d, "Die").find((o) => o.dieId === "DIE-01");
  check("hits khud zero karna", !!hack(f, (d) => { dieOf(d).qty2 = 0; }));
  check("life khud badhana", !!hack(f, (d) => { dieOf(d).qty = 99999; }));
  check("purane hits mitana", !!hack(f, (d) => { M.opsOf(d, "DieUsage")[0].data.beforeResinking = true; }));
  check("breakdown ka record badalna", !!hack(on.db, (d) => { M.opsOf(d, "Breakdown")[0].data.reason = "x"; }));
  check("purchase entry nahi", !!hack(m, (d) => { S.stopMachine(d, { machine: "Hammer 1", reason: "x", from: now }); }, "purchase"));
  check("purani screen par bhi rok", /stopped/.test(F.postForgingBatch(clone(stop.db), { rawItemId: data(f).rawItemId, issueKg: 10, outputItemId: card(f).itemId, outputs: [{ gradeId: f.grades[0].id, qty: 3 }], machine: "Hammer 1" }).error ?? ""));
  // Store Keeper ko lagat 0 dikhti hai: phir bhi uska save paas hona chahiye (server lagat wapas lagata hai).
  check("lagat store keeper ko nahi dikhti", M.opsOf(maskForRole(clone(sent.db), role), "DieResinking").every((o) => o.amount === 0));
}

console.log("10. Quality: kuch piece reject, baaki paas, certificate");
{
  const s = start().db, q = run(s, "qc").db, raw = data(s).scrapItemId, item = card(s).itemId;
  const bad = (over) => save(q, { ...FULL.qc, ...over });
  check("wajah ke bina reject nahi", /why/.test(bad({ rej: 4 }).err ?? ""));
  check("reading ulti nahi", /cannot be below/.test(bad({ read: 41, high: 38 }).err ?? ""));
  check("sabse zyada reading limit se upar = fail", !bad({ high: 45 }).err && card(bad({ high: 45 }).db).status === "Stopped", bad({ high: 45 }).err);
  check("naap galat = fail", card(bad({ size: "Not OK" }).db).status === "Stopped");
  check("sab reject to pass nahi", !!bad({ rej: 49, rejWhy: "Crack" }).err);
  const r = bad({ rej: 4, rejWhy: "Crack" }), b = r.db.forgingBatches[0], bal = F.itemStockOf;
  check("45 stock mein, 4 scrap mein", !r.err && b.outputs[0].qty === 45 && bal(r.db, item) - bal(q, item) === 45 && Math.abs(bal(r.db, raw) - bal(q, raw) - 11.2) < 0.01, r.err);
  check("WIP zero", Math.abs(jobWip(r.db, "JC-001")) < 0.02, String(jobWip(r.db, "JC-001")));
  const fg = r.db.vouchers.find((v) => v.sourceId === b.number), acc = (c) => r.db.accounts.find((a) => a.code === c).id;
  check("finished ki value batch jitni", Math.abs(fg.lines.find((l) => l.accountId === acc("1203")).debit - b.outputs[0].value) < 0.02, `${JSON.stringify(fg.lines)} ${b.outputs[0].value}`);
  const p = run(r.db, "disp"), over = save(p.db, FULL.disp), z = save(p.db, { ...FULL.disp, qty: 45, kata: 129 });
  check("reject piece dispatch nahi hote", !p.err && !!over.err && !z.err, `${p.err} ${z.err}`);
  const sp = J.steelSplit(card(z.db));
  check("steel ka hisaab poora, reject ke saath", Math.abs(sp.parts.reduce((t, x) => t + x.kg, 0) - sp.kg) < 0.01, JSON.stringify(sp));
  const sum = Q.rejectSummary(z.db, "reason");
  check("reject report: 5 of 50", sum.made === 50 && sum.pieces === 5 && sum.list.find((g) => g.name === "Crack").pieces === 4, JSON.stringify(sum));
  check("die ke hisaab se 10%", Q.rejectSummary(z.db, "die").list.find((g) => g.name === "DIE-01").pct === 10);

  const c = Q.certificate(z.db, "JC-001"), dsp = z.db.dispatches[0];
  check("certificate: invoice, heat, reading", !c.error && c.pieces === 45 && c.invoice === dsp.invoiceNumber && c.heat === "H-2481" && c.low === 38 && c.high === 40 && c.crack === "No crack" && c.customerId === dsp.customerId, JSON.stringify(c));
  check("bina test ke certificate nahi", /not tested/.test(Q.certificate(q, "JC-001").error));
  check("fail lot ka certificate nahi", /failed/.test(Q.certificate(bad({ read: 20 }).db, "JC-001").error));
  const again = save(bad({ read: 20 }).db, FULL.qc).db;
  check("dobara pass hone par certificate naye test se", Q.certificate(again, "JC-001").test === data(again).qc.test);
  const chem = step(z.db, (d) => Q.saveChemistry(d, "H-2481", data(s).rawItemId, { C: "0.44", Mn: "0.7" }));
  check("chemistry chhapti hai", !chem.err && Q.certificate(chem.db, "JC-001").chemistry.C === 0.44, chem.err);
  check("carbon ke bina chemistry nahi", !!Q.saveChemistry(clone(z.db), "H-2481", data(s).rawItemId, { Mn: "0.7" }));

  // Purana card: ek reading, reject ka khaana nahi.
  const old = clone(run(s, "pack").db);
  for (const k of ["high", "tested", "method", "size", "rej"]) { delete data(old).qc[k]; delete M.opsOf(old, "HardnessTest")[0].data[k]; }
  check("purana card chalta rehta hai", !run(old, "disp").err && Q.certificate(old, "JC-001").low === 38, run(old, "disp").err);
  const hack = (fn) => { const n = clone(q); J.saveStage(n, "JC-001", { ...FULL.qc, rej: 4, rejWhy: "Crack" }, "t"); fn(n); return validateTransition(jsonb(clone(q)), n, "manager"); };
  check("reject chhupana", !!hack((n) => { data(n).qc.rej = 0; }));
  check("alag se jhootha pass test", /job card/.test(step(bad({ read: 20 }).db, (d) => M.recordHardnessTest(d, { itemId: item, batchNumber: "JC-001", reading: 38, unit: "HRC", minLimit: 35, maxLimit: 42 }).error).err ?? ""));

  const lot = base(), bt = lot.forgingBatches[0].number, t = { lot: bt, heat: "", itemId: "", tested: 5, low: 37, high: 41, unit: "HRC", lo: 35, hi: 42, crack: "No crack", method: "By eye", size: "OK", tester: "Harpreet" };
  const st = step(lot, (d) => Q.saveTest(d, t).error);
  check("bina job card ka lot: test aur certificate", !st.err && Q.certificate(st.db, bt).number === `TC/${bt}`, st.err ?? Q.certificate(st.db, bt).error);
  check("job card ka lot yahan se nahi", /job card/.test(Q.saveTest(clone(r.db), { ...t, lot: b.number }).error ?? ""));
}
console.log("Rework, B/C aur scrap ek hi quality entry se");
{
  const q = run(start().db, "qc").db, itemId = card(q).itemId, g = (c) => q.grades.find((x) => x.code === c).id, A = data(q).gradeId;
  const qty = (db, c) => F.gradeStockOf(db, itemId, c).qty, scrapId = data(q).scrapItemId;
  const split = { ...FULL.qc, rew: 3, [`g_${g("B")}`]: 3, [`g_${g("C")}`]: 1, rej: 1, rejWhy: "Crack" };
  check("bina wajah ruke", /why/.test(save(q, { ...split, rejWhy: "" }).err ?? ""));
  check("lot se zyada nahi", /Only 49/.test(save(q, { ...split, rew: 60 }).err ?? ""));
  check("adhoora piece nahi", /whole/.test(save(q, { ...split, rew: 1.5 }).err ?? ""));
  check("A grade mein reject nahi", /rejected pieces/.test(save(q, { ...split, [`g_${A}`]: 1 }).err ?? ""));
  const r = save(q, split), db = r.db;
  check("49 = 41 A, 3 rework, 3 B, 1 C, 1 scrap", !r.err && J.goodOf(data(db), 50) === 41 && qty(db, A) - qty(q, A) === 41 && qty(db, g("B")) - qty(q, g("B")) === 3 && qty(db, g("C")) - qty(q, g("C")) === 1 && J.reworkOpen(data(db)) === 3, r.err);
  check("scrap sirf 1 piece ka", Math.abs(F.itemStockOf(db, scrapId) - F.itemStockOf(q, scrapId) - 2.8) < 0.01);
  const b = db.forgingBatches.find((x) => x.jobCard === "JC-001"), each = (c) => { const o = b.outputs.find((x) => x.gradeId === c); return o.value / o.qty; };
  check("B/C ki keemat A se kam", each(g("B")) < each(A) && each(g("C")) < each(A), JSON.stringify(b.outputs));
  check("rework ki lagat WIP mein", jobWip(db, "JC-001") > 0 && wipSummary(db).jobs >= 1, jobWip(db, "JC-001"));
  check("Store Keeper bhi bhar sake", !save(q, split, "store_keeper").err, save(q, split, "store_keeper").err);
  const sp = J.steelSplit(card(db));
  check("steel ka hisaab poora", Math.abs(sp.parts.reduce((t, x) => t + x.kg, 0) - sp.kg) < 0.01, JSON.stringify(sp));
  const hack = (fn) => { const n = clone(q); J.saveStage(n, "JC-001", split, "t"); fn(n); return validateTransition(jsonb(clone(q)), n, "manager"); };
  check("B ko chupke se A banana", !!hack((n) => { const e = n.gradeStock.filter((x) => x.gradeId === g("B")).at(-1); e.gradeId = A; }));
  check("rework chhupana", !!hack((n) => { delete data(n).qc.rew; }));

  const back = (from, x, role) => step(from, (d) => J.saveRework(d, "JC-001", { good: 2, rej: 1, rejWhy: "Crack", by: "Harpreet", ...x }, "t"), role);
  check("rework ka hisaab poora hona chahiye", /not accounted/.test(back(db, { good: 1 }).err ?? "") && /Only 3/.test(back(db, { good: 5 }).err ?? ""));
  const early = back(db);
  check("packing se pehle aaye to lot mein jude", !early.err && J.goodOf(data(early.db), 50) === 43 && qty(early.db, A) - qty(q, A) === 43, early.err);
  check("rework band hote hi WIP zero", Math.abs(jobWip(early.db, "JC-001")) < 0.02, jobWip(early.db, "JC-001"));
  check("dobara wapas nahi", /No pieces/.test(back(early.db).err ?? ""));
  const sent = run(db, "done", { disp: { qty: 41, why: "Rest in rework" } });
  check("41 bhej diye, rework baad mein stock mein", !sent.err && data(sent.db).disp.qty === 41, sent.err);
  const late = back(sent.db, {}, "store_keeper");
  check("band card par bhi rework wapas, 2 A stock mein", !late.err && qty(late.db, A) - qty(sent.db, A) === 2 && !data(late.db).rw.joined && Math.abs(jobWip(late.db, "JC-001")) < 0.02, late.err);
  const v = late.db.vouchers.filter((x) => x.source === "JobRework");
  check("rework ki entry barabar aur ek", v.length === 1 && Math.abs(v[0].lines.reduce((t, l) => t + l.debit - l.credit, 0)) < 0.01);
  const sum = Q.sortSummary(late.db);
  check("quality report: 3 gaye, 2 bache, 2 scrap", sum.rework === 3 && sum.saved === 2 && sum.open === 0 && sum.scrap === 2, JSON.stringify(sum));
  check("reject report rework se bache ko nahi ginta", Q.rejectSummary(late.db, "reason").pieces === 1 + 4 + 1 + 1, JSON.stringify(Q.rejectSummary(late.db, "reason")));
}
console.log(`\nJob card: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
