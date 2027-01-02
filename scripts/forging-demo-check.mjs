// Forging demo aur profit report: stock, khaate aur job ka hisaab aapas mein mile.
// Chalao: npm run test:forging-demo
import { seedForgeFactory } from "../lib/seed-forging.ts";
import { todayISO } from "../lib/types.ts";
import { seedDB } from "../lib/seed.ts";
import { accByCode, balanceOf, balanceSheet, profitLoss, ratioCards, receivableDue, runAccountingAuto, trialBalance } from "../lib/accounting.ts";
import { dataOf, jobCards, needsNow, saveStage, stageOf } from "../lib/job-card.ts";
import { runJobAccounts, wipSummary } from "../lib/job-accounts.ts";
import { heatBalance } from "../lib/lot-hold.ts";
import { dieState, openStop } from "../lib/shop-floor.ts";
import { certificate, rejectSummary } from "../lib/quality.ts";
import { isOpen, monthPool, monthProfit, profitBy, profitMonths, profitRows } from "../lib/profit.ts";
import { deadStock, rateHikes, stockoutShield } from "../lib/owner-control.ts";
import { gradeStockSummary, gstr2bMatch } from "../lib/forging.ts";
import { burningLossReport, opsOf } from "../lib/forging-modules.ts";
import { DEMO_GROUPS, FORGE_DEMOS } from "../lib/forging-demos.ts";
import { NICHE_IDS } from "../lib/niche-presets.ts";
import { quoteActual, steelMoved } from "../lib/costing.ts";
import { ewayAlerts } from "../lib/sales.ts";

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`  ${ok ? "PASS" : "FAIL"} ${name} ${ok ? "" : extra}`); };
const near = (a, b, by = 1) => Math.abs(a - b) <= by;
const stockOf = (db, id) => db.ledger.filter((e) => e.itemId === id).reduce((t, e) => t + e.qtyIn - e.qtyOut, 0);
/** Draft samet: Manager sab approve kar de to khaata yahan hoga. */
const withDrafts = (db, code) => { const id = accByCode(db, code).id; return db.vouchers.flatMap((v) => v.lines).filter((l) => l.accountId === id).reduce((t, l) => t + l.debit - l.credit, 0); };

/** Wo sach jo kisi bhi tareekh par tootne nahi chahiye. */
function problems(db, today) {
  const bad = [], say = (ok, text) => { if (!ok) bad.push(text); };
  for (const i of db.items) {
    let run = 0, low = 0;
    for (const e of db.ledger.filter((x) => x.itemId === i.id).sort((a, b) => a.date.localeCompare(b.date) || b.qtyIn - a.qtyIn)) { run += e.qtyIn - e.qtyOut; low = Math.min(low, run); }
    say(low > -0.01, `${i.code} stock went to ${low}`);
  }
  const worth = (test) => db.items.filter(test).reduce((t, i) => t + stockOf(db, i.id) * i.rate, 0);
  const pairs = [["1201", worth((i) => i.category !== "Finished Good" && !i.forgingKind)],
    ["1204", worth((i) => i.forgingKind === "Scrap" || i.forgingKind === "Iron Dust")], ["1205", worth((i) => i.forgingKind === "Packing")]];
  // Yahan ki saw/round-off paise ki hoti hai, isliye 50 rupaye tak.
  for (const [code, want] of pairs) say(near(withDrafts(db, code), want, 50), `${code} books ${withDrafts(db, code)} stock ${want}`);
  const fg = db.items.filter((i) => i.category === "Finished Good").reduce((t, i) => t + (stockOf(db, i.id) + db.challans.flatMap((c) => c.lines).filter((l) => l.itemId === i.id).reduce((u, l) => u + l.qty - l.returnedQty, 0)) * i.rate, 0);
  say(near(withDrafts(db, "1203"), fg, fg * 0.05), `1203 books ${withDrafts(db, "1203")} stock ${fg}`);
  say(near(withDrafts(db, "1202"), wipSummary(db).value, 1), `1202 ${withDrafts(db, "1202")} running ${wipSummary(db).value}`);
  for (const c of ["1001", "1002", "1201", "1202", "1203", "1204", "1205"]) {
    const id = accByCode(db, c).id, byDay = new Map(); let run = 0, low = 0;
    for (const v of db.vouchers) if (v.status !== "Draft") for (const l of v.lines) if (l.accountId === id) byDay.set(v.date, (byDay.get(v.date) ?? 0) + l.debit - l.credit);
    for (const d of [...byDay.keys()].sort()) { run += byDay.get(d); low = Math.min(low, run); }
    say(low > -1, `${c} is negative: ${low}`);
  }
  say(trialBalance(db).tallied && balanceSheet(db).tallied, "books do not tally");
  for (const j of jobCards(db)) { const d = dataOf(j); if (d.mat) say(heatBalance(db, d.mat.heat, d.rawItemId) > -0.01, `heat ${d.mat.heat} negative`); }
  say([...db.ledger, ...db.vouchers, ...db.forgingOps, ...db.dispatches, ...db.salesOrders].every((x) => x.date <= today), "something is dated in the future");
  for (const m of profitMonths(db)) { const p = monthProfit(db, m, today), rows = [...p.other.map(([, v]) => v), ...p.costs.map((c) => -c.amount)].reduce((t, v) => t + v, p.sales);
    say(near(rows, p.profit, 3), `${m} rows ${rows} profit ${p.profit}`); }
  return bad;
}

console.log("Demo factory"); {
  const today = todayISO(), db = seedDB("forging");
  check("the clock is back to the real day", todayISO() === new Date().toISOString().slice(0, 10));
  const bad = problems(db, today);
  check("stock, books, heats and dates agree", !bad.length, bad.join("; "));
  check("forging is the first demo", seedDB().firms[0].name === db.firms[0].name);
  const jobs = jobCards(db), at = new Set(jobs.map((j) => stageOf(dataOf(j))));
  check("40 or more job cards over three months", jobs.length >= 40);
  check("running jobs stand at different stages", at.size >= 4, [...at].join());
  check("one lot is stopped, one was scrapped", jobs.some((j) => j.status === "Stopped") && jobs.some((j) => j.status === "Scrapped"));
  check("one lot is late from heat treatment", needsNow(db).some((x) => /late from heat treatment/.test(x.text)));
  check("one machine is stopped now", db.machines.some((m) => openStop(db, m)));
  check("a die needs attention", opsOf(db, "Die").some((d) => dieState(db, d.dieId) !== "Ready"));
  check("rejects have reasons", rejectSummary(db, "reason").rows?.length >= 4 || rejectSummary(db, "reason").pieces > 0);
  check("certificates can be printed", !("error" in certificate(db, jobs.find((j) => j.status === "Dispatched").number)));
  check("some customer payment is late", receivableDue(db).overdue > 0);
  check("a few entries wait for the Manager", db.vouchers.filter((v) => v.status === "Draft").length > 0);
  check("rate rise, idle stock and low stock are there", rateHikes(db).length > 0 && deadStock(db).value90 > 0 && stockoutShield(db).length > 0);
  check("GSTR-2B has matched and unmatched bills", gstr2bMatch(db).matched > 3 && gstr2bMatch(db).onlyInBook > 0);
  check("running the accounts again adds nothing", !runAccountingAuto(db).length && !runJobAccounts(db).length);
  check("only dummy names", db.customers.every((c) => /^Demo /.test(c.name)) && db.suppliers.every((c) => /Demo/.test(c.name)) && /Demo/.test(db.firms[0].name));
  const eway = ewayAlerts(db, today), burn = burningLossReport(db);
  check("delivered goods do not stay in the e-way expiry list", eway.expiring.every((d) => d.ewayValidTill >= new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)) && eway.missing.length <= 3);
  check("only real burning loss is red", burn.overTargetCount === 1 && burn.rows.find((r) => r.overTarget).burningPct > 4.5);
  check("customer payment days are counted on the days we have", ratioCards(db).debtorDays > 20 && ratioCards(db).debtorDays < 100, String(ratioCards(db).debtorDays));
  const graded = gradeStockSummary(db).reduce((s, g) => s + g.value, 0), fg = withDrafts(db, "1203"); // naya bana maal abhi Manager ki haan ke intezaar mein ho sakta hai
  check("grade stock value is close to finished goods in the accounts", graded > 0 && Math.abs(graded - fg) < fg * 0.25, `${graded} vs ${fg}`);
  const j = jobs.find((x) => stageOf(dataOf(x)) === "forge" || stageOf(dataOf(x)) === "cut");
  check("a running job can be carried on", !j || typeof saveStage(db, j.number, {}) === "string");
}

console.log("Every kind of forging factory"); {
  const ids = DEMO_GROUPS.flatMap(([, list]) => list), today = todayISO(), sales = {};
  check("nine factories, small to large, and no other demo is offered", ids.length === 9 && ids.join() === NICHE_IDS.join() && Object.keys(FORGE_DEMOS).length === 9);
  for (const id of ids) {
    const D = FORGE_DEMOS[id], db = seedDB(id), bad = problems(db, today), jobs = jobCards(db), rows = profitRows(db), items = profitBy(rows, "item");
    const say = (ok, text) => { if (!ok) bad.push(text); }, parts = Object.values(D.parts), profit = (k) => items.find((g) => g.name === D.parts[k].name)?.profit;
    say(db.firms[0].name === D.firm && /^Demo /.test(D.firm) && db.customers.every((c) => /^Demo /.test(c.name)) && db.suppliers.every((c) => /Demo/.test(c.name)), "a name is not a demo name");
    say(parts.every((p) => D.steels.some((x) => x[0] === p.steel) && p.cut * 0.957 > p.piece - (p === D.parts.GB ? 0 : p.cut * 0.03) && p.cut > p.piece && p.sale > 0), "a part has a wrong weight or no rate");
    say(db.items.filter((i) => i.category === "Finished Good").length === 8, "finished goods");
    say(jobs.length >= 40 && ["Running", "Stopped", "Scrapped", "Dispatched"].every((s) => jobs.some((j) => j.status === s)), `jobs ${jobs.map((j) => j.status).join()}`);
    say(jobs.every((j) => parts.find((p) => p.code === db.items.find((i) => i.id === j.itemId).code).ht === dataOf(j).needHt), "heat treatment on the wrong part");
    say(profit("TR") < 0 && ["CR", "GB", "AX", "KP", "SP"].every((k) => profit(k) > 0), `profit by part ${items.map((g) => `${g.name} ${Math.round(g.profit)}`).join()}`);
    for (const m of profitMonths(db).slice(1, 3)) { const p = monthProfit(db, m, today), pct = p.profit / p.sales * 100; say(pct > -6 && pct < 16, `${m} profit ${pct.toFixed(1)}% on ${Math.round(p.sales)}`); }
    sales[id] = rows.reduce((t, r) => t + r.sale, 0);
    say(needsNow(db).length > 0 && rateHikes(db).length > 0, "nothing to act on");
    say(!runAccountingAuto(db).length && !runJobAccounts(db).length, "accounts change on a second run");
    const q = opsOf(db, "Quotation"); say(q.length === 4 && ["Won", "Lost", "Open"].every((x) => q.some((o) => o.status === x)), `quotations ${q.map((o) => o.status).join()}`);
    const won = q.find((o) => o.status === "Won"); say(won && quoteActual(db, won)?.actualCost > 0 && q.some((o) => steelMoved(db, o)), "quotation has no real cost or steel change");
    check(`${id}: ${D.label}, sales ${(sales[id] / 1e7 * 4).toFixed(1)} crore a year`, !bad.length, bad.join("; "));
  }
  const top = (g) => Math.max(...DEMO_GROUPS[g][1].map((id) => sales[id])), low = (g) => Math.min(...DEMO_GROUPS[g][1].map((id) => sales[id]));
  check("small factories sell less than medium, medium less than large", top(0) < low(1) && top(1) < low(2), JSON.stringify(sales));
}

console.log("Any day of the year"); {
  const bad = [];
  for (let k = 0; k < 36; k++) {
    const today = new Date(Date.UTC(2026, 9, 1) + k * 11 * 86400000).toISOString().slice(0, 10);
    try { const p = problems(seedForgeFactory(today), today); if (p.length) bad.push(`${today}: ${p.join("; ")}`); }
    catch (e) { bad.push(`${today}: ${e.message}`); }
  }
  check("the demo builds and agrees on 36 different days", !bad.length, `\n    ${bad.slice(0, 6).join("\n    ")}`);
}

console.log("Profit"); {
  const db = seedForgeFactory("2026-12-30"), rows = profitRows(db), months = profitMonths(db);
  const nov = profitRows(db, "2026-11"), r = nov.find((x) => x.kind === "job"), label = (x, l) => x.costs.find((c) => c.label === l);
  check("every invoice is in one row", rows.filter((x) => x.kind !== "scrapped").length === db.dispatches.filter((d) => d.invoiced && !db.items.find((i) => i.id === d.lines[0].itemId).forgingKind).length);
  check("sale matches the accounts", months.every((m) => near(profitRows(db, m).reduce((t, x) => t + x.sale, 0) , monthProfit(db, m).sales + db.vouchers.filter((v) => v.status === "Draft" && v.date.startsWith(m)).flatMap((v) => v.lines).filter((l) => l.accountId === accByCode(db, "4001").id).reduce((t, l) => t + l.credit - l.debit, 0), 2)));
  check("profit is sale minus cost, line by line", rows.every((x) => near(x.profit, x.sale - x.costs.reduce((t, c) => t + c.amount, 0), 0.05)));
  check("item, customer and job totals are the same", near(profitBy(nov, "item").reduce((t, g) => t + g.profit, 0), profitBy(nov, "customer").reduce((t, g) => t + g.profit, 0), 0.1));
  const d = dataOf(jobCards(db).find((j) => j.number === r.job)), batch = db.forgingBatches.find((b) => b.jobCard === r.job), made = batch.outputs[0].qty;
  const steel = batch.outputs[0].value + batch.burningLossKg * batch.rawRatePerKg;
  check("steel after scrap is the batch value with burning loss", near(label(r, "Steel").amount + label(r, "Scrap that came back").amount, steel * r.pieces / made, 2));
  check("only the pieces sent are costed", r.pieces === d.disp.qty && r.pieces <= made);
  const cardsNov = jobCards(db).filter((j) => dataOf(j).forge && dataOf(j).log.find((l) => l.head === "Forging saved").date.startsWith("2026-11")), pool = monthPool(db, "2026-11");
  const bills = profitLoss(db, "2026-11-01", "2026-11-30").expense.find((x) => x.account.code === "5005").amount;
  check("the month's power bill is what the jobs share", near(pool.power, bills) && near(cardsNov.reduce((t, j) => t + dataOf(j).cut.pcs * dataOf(j).cutKg, 0), pool.kg, 0.5));
  check("the tie rod end is a loss, as set in the demo", profitBy(rows, "item").find((g) => /Tie rod/.test(g.name)).profit < 0);
  const s = nov.find((x) => x.kind === "scrapped");
  check("a scrapped lot is a full loss for its customer", s && s.sale === 0 && s.profit < 0 && s.customer === "Demo Driveline Parts");
  check("goods sold from stock use the average making cost", rows.some((x) => x.kind === "stock" && x.costs[0].state === "estimate" && x.cost > 0));
  const dec = monthProfit(db, "2026-12", "2026-12-30");
  check("a running month takes out bills still to come", dec.due > 100000 && near(dec.profit, dec.booked - dec.due) && ["Power and fuel", "Wages", "Heat treatment and job work"].every((l) => dec.costs.find((c) => c.label === l)?.due > 0));
  check("a closed month is exactly the accounts", monthProfit(db, "2026-11", "2026-12-30").due === 0 && monthProfit(db, "2026-11", "2026-12-30").profit === profitLoss(db, "2026-11-01", "2026-11-30").netProfit);
  const bare = structuredClone(db);
  bare.forgingOps = bare.forgingOps.filter((o) => !["PowerEntry", "FuelEntry"].includes(o.kind));
  const x = profitRows(bare, "2026-12").find((q) => q.kind === "job");
  check("a cost nobody entered is marked, not guessed", isOpen(x) && label(x, "Power and fuel").state === "missing" && label(x, "Power and fuel").amount === 0);
  check("the old demos open on the profit page", ["auto-parts", "cycle-parts", "fasteners"].every((k) => { const o = seedDB(k); return profitMonths(o).every((m) => Number.isFinite(monthProfit(o, m).profit) && profitRows(o, m).every((q) => Number.isFinite(q.profit))); }));
}
console.log(`forging demo: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
