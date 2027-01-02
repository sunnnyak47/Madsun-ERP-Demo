// Planning test: delivery ki tareekhein, machine ka plan, steel ki kami, aur kaun badal sakta hai.
// Chalao: npm run test:planning
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), out = mkdtempSync(join(tmpdir(), "madsun-planning-"));
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/planning.ts", "lib/seed-forging.ts", "--outDir", out, "--module", "commonjs", "--target", "es2022",
  "--esModuleInterop", "--skipLibCheck", "--strict", "false", "--moduleResolution", "node10"], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) { const p = join(out, f); writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"')); }
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const need = createRequire(import.meta.url), at = (f) => need(join(out, f + ".js"));
const P = at("planning"), J = at("job-card"), A = at("sales"), F = at("shop-floor"), { opsOf } = at("forging-modules"), { seedForgeFactory } = at("seed-forging"), { validateTransition, maskForRole } = at("server-state"), { todayISO } = at("types"), { FORGE_DEMOS } = at("forging-demos");

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`  ${ok ? "PASS" : "FAIL"} ${name} ${ok ? "" : JSON.stringify(extra)}`); };
const today = todayISO(), plus = (n) => P.addDays(today, n), demo = seedForgeFactory(), fresh = () => structuredClone(demo);
const ok = (next, role = "manager", prev = demo) => validateTransition(prev, next, role);
const code = (db, c) => db.items.find((i) => i.code === c).id;
const orderOf = (db, c, qty) => db.salesOrders.find((o) => A.isOpenOrder(o) && o.lines[0].itemId === code(db, c) && (!qty || o.lines[0].qty === qty));
const KP = (db) => orderOf(db, "KP-38", 1800), key = (o) => A.lineKey(o.lines[0]);

console.log("Delivery dates"); {
  const db = fresh(), o = KP(db), l = o.lines[0], k = key(o), job = J.jobCards(db).find((j) => J.dataOf(j).orderId === o.id);
  const parts = [{ date: plus(20), qty: 800 }, { date: plus(9), qty: 1000 }];
  check("dates are saved in order", !P.saveDeliveries(db, o.id, k, parts, "M") && A.deliveriesOf(db, o, l).map((p) => p.date).join() === [plus(9), plus(20)].join());
  check("one entry for one order line", opsOf(db, "Delivery").filter((x) => x.data.orderId === o.id).length === 1);
  check("the running job gets the new due date and says so", J.dataOf(J.jobByNumber(db, job.number)).due === plus(9) && J.dataOf(J.jobByNumber(db, job.number)).log[0].head === "Due date changed");
  check("the server accepts it", ok(db) === null, ok(db));
  check("the order is late by its next delivery, not its last", A.nextDelivery(db, o) === plus(9) && A.orderOverdueDays(db, o, plus(11)) === 2);
  l.dispatchedQty = 1200; o.status = "Partially Dispatched";
  check("goods already sent go against the first dates", A.deliveriesOf(db, o, l).map((p) => p.left).join() === "0,600" && A.nextDelivery(db, o) === plus(20));
  const say = (list) => P.saveDeliveries(fresh(), o.id, k, list);
  for (const [name, list] of [["less than the order", [{ date: plus(3), qty: 1799 }]], ["more than the order", [{ date: plus(3), qty: 1801 }]], ["same date twice", [{ date: plus(3), qty: 900 }, { date: plus(3), qty: 900 }]],
    ["no date", [{ date: "", qty: 1800 }]], ["half pieces", [{ date: plus(3), qty: 900.5 }, { date: plus(4), qty: 899.5 }]], ["minus", [{ date: plus(3), qty: 1900 }, { date: plus(4), qty: -100 }]], ["nothing", []]]) check(`refused: ${name}`, typeof say(list) === "string");
  const e = P.splitEvenly(1000, plus(1), 3, 7);
  check("split evenly keeps every piece", e.map((p) => p.qty).join() === "334,333,333" && e[2].date === plus(15));
  const bad = fresh(); opsOf(bad, "Delivery")[0].data.parts[0].qty += 5;
  check("the server refuses a wrong total", /more than the order/.test(ok(bad)), ok(bad));
  const twice = fresh(), d0 = opsOf(twice, "Delivery")[0]; twice.forgingOps.push({ ...structuredClone(d0), id: "x1", number: "DS-999" });
  check("the server refuses two plans for one line", typeof ok(twice) === "string");
  const due = fresh(), dj = J.jobByNumber(due, job.number); dj.data = { ...dj.data, due: plus(40) };
  check("only the Manager changes a due date", ok(due) === null && /Only the Manager|only the Manager/.test(ok(due, "store_keeper")), ok(due));
  dj.data = { ...dj.data, cutKg: 9 };
  check("nothing else can change with it", typeof ok(due) === "string");
}

console.log("Where the goods come from"); {
  const db = fresh(), rows = P.deliveryRows(db), pending = db.salesOrders.filter(A.isOpenOrder).reduce((t, o) => t + A.orderPendingQty(o), 0);
  check("every pending piece has a delivery", Math.abs(rows.reduce((t, r) => t + r.left, 0) - pending) < 0.01);
  check("a stopped job is not counted as on time", rows.some((r) => r.state === "Stopped") && rows.some((r) => r.state === "No job") && rows.some((r) => r.state === "On time") && rows.some((r) => r.state === "Not planned"), rows.map((r) => r.state));
  // Taiyar stock do baar na bate: har item par (stock se dhaka) <= jitna sach mein khaali hai.
  const sp = code(db, "SP-32"), mine = rows.filter((r) => r.line.itemId === sp), free = at("forging").itemStockOf(db, sp), inJobs = J.jobCards(db).filter((j) => J.isRunning(j) && j.itemId === sp).reduce((t, j) => t + J.goodOf(J.dataOf(j), j.qty), 0);
  check("stock is used only once", mine.reduce((t, r) => t + r.left - r.short, 0) <= free + inJobs + 0.01);
  const o = orderOf(db, "SP-32", 3000), last = mine.find((r) => r.short > 0);
  const lineNo = J.openOrderLines(db).find((x) => x.order.id === last.order.id);
  check("make a job opens the same order line", `${last.order.id}|${last.order.lines.indexOf(last.line)}` === lineNo.key);
  check("the new job is due on the first date nobody covers", P.jobDue(db, KP(db), KP(db).lines[0], 1200) === P.deliveryRows(db).filter((r) => r.order.id === KP(db).id)[1].date);
  const r0 = J.recipeFor(db, last.line.itemId), made = J.createJob(db, { lineKey: lineNo.key, pcs: lineNo.free, due: "", ...r0 });
  check("after making the job the delivery asks for a plan", !("error" in made) && P.deliveryRows(db).find((r) => r.key === last.key).state === "Not planned", made.error);
  void o;
}

console.log("Machine plan"); {
  const db = fresh(), m0 = P.machinePlan(db), press = m0.machines.find((m) => m.name === "Press 1000 ton"), [a, b] = press.list;
  check("jobs on one machine never run together", press.list.length === 2 && b.start >= a.end);
  check("nothing is planned on the day off", m0.machines.flatMap((m) => m.list).every((r) => new Date(r.start).getUTCDay() !== 0 && new Date(r.end).getUTCDay() !== 0));
  check("day off moves dates", P.workDay("2027-01-02", 1, 0) === "2027-01-04" && P.workDay("2027-01-03", 0, 0) === "2027-01-04" && P.workDay("2027-01-02", 1, null) === "2027-01-03" && P.workDay("2027-01-02", 6, 0) === "2027-01-09");
  check("no steel in store means the job waits", b.steel.date > today && b.start >= P.workDay(b.steel.date, 0, 0));
  const kp = m0.unplanned[0];
  check("one job is left to plan", m0.unplanned.length === 1 && kp.job.itemId === code(db, "KP-38"));
  check("the last machine is offered", P.planGuess(db, kp.job).machine === "Hammer 1 ton");
  check("plan all does not guess the speed", P.planAll(db).left === 1 && P.machinePlan(db).unplanned.length === 1);
  const input = { job: kp.job.number, machine: "Press 1000 ton", perDay: 300, place: 1 };
  check("put first in the line", !P.savePlan(db, input) && P.machinePlan(db).machines.find((m) => m.name === "Press 1000 ton").list.map((r) => r.job.number).join() === [kp.job.number, a.job.number, b.job.number].join());
  check("the others move back", P.machinePlan(db).rows.get(a.job.number).end > a.end);
  check("the server accepts the plan", ok(db) === null, ok(db));
  const kpRow = P.machinePlan(db).rows.get(kp.job.number), from = P.daysAfterForging(db, kp.job.itemId, true);
  check("600 pieces at 300 a day take two working days", P.workDay(kpRow.start, 1, 0) === kpRow.end, kpRow);
  check("the days after forging come from old jobs", from.from >= 3 && from.days >= 4 && kpRow.ready === P.addDays(kpRow.end, from.days), from);
  check("late jobs say how many days", kpRow.late === Math.max(0, (Date.parse(kpRow.ready) - Date.parse(J.dataOf(kpRow.job).due)) / 86400000) && P.deliveryRows(db).find((r) => r.job === kp.job.number).state === (kpRow.ready > J.dataOf(kpRow.job).due ? "Will be late" : "On time"));
  const back = structuredClone(db);
  check("taken out of the plan", !P.dropPlan(db, kp.job.number) && P.machinePlan(db).unplanned.length === 1 && ok(db, "manager", back) === null);
  check("plan all now knows the speed", P.planAll(db).planned === 1 && ok(db, "manager", back) === null, ok(db, "manager", back));
  for (const [name, x] of [["no machine", { machine: "" }], ["no speed", { perDay: 0 }], ["half piece a day", { perDay: 1.5 }], ["more made than the job", { made: 99999 }], ["a job past forging", { job: J.jobCards(db).find((j) => J.stageOf(J.dataOf(j)) === "ht").number }]]) check(`refused: ${name}`, typeof P.savePlan(fresh(), { ...input, ...x }) === "string");
  const stopped = fresh(); F.stopMachine(stopped, { machine: "Press 1000 ton", reason: "Belt", from: `${plus(-1)}T10:00` });
  check("a stopped machine starts from the next day", P.machinePlan(stopped).rows.get(a.job.number).start > today);
  const off = fresh(); P.setDayOff(off, null);
  check("day off is kept once and accepted", P.dayOff(off) === null && ok(off) === null && (P.setDayOff(off, 2), opsOf(off, "MachinePlan").filter((x) => x.status === "Calendar").length === 1));
}

console.log("When work moves on"); {
  const db = fresh(), plan = P.machinePlan(db), row = [...plan.rows.values()].find((r) => r.plan && J.stageOf(J.dataOf(r.job)) !== "mat"), no = row.job.number;
  let d = J.dataOf(J.jobByNumber(db, no));
  const over = P.setMade(fresh(), no, 999999), early = P.setMade(fresh(), [...plan.rows.values()].find((r) => r.steel && r.plan).job.number, 10);
  if (J.stageOf(d) === "cut") { const e = J.saveStage(db, no, { pcs: row.job.qty, scrap: Math.round(row.job.qty * d.cutKg * 0.012), back: Math.round((d.mat.kg - row.job.qty * d.cutKg * 1.02) * 10) / 10, why: "test" }, "Store"); check("billets are cut", !e, e); }
  const cut = structuredClone(db), store = structuredClone(db);
  check("pieces made so far shorten the plan", !P.setMade(store, no, 900) && P.machinePlan(store).rows.get(no).pcs === J.dataOf(J.jobByNumber(store, no)).cut.pcs - 900);
  check("the Store Keeper can enter them, and only them", ok(store, "store_keeper", cut) === null && (opsOf(store, "MachinePlan").find((o) => o.batchNumber === no).data.perDay = 5, /Only the Manager/.test(ok(store, "store_keeper", cut))) && typeof ok(store, "purchase", cut) === "string");
  check("wrong entry is refused", typeof over === "string" && typeof early === "string");
  const s = J.stageDefaults(db, J.jobByNumber(db, no));
  check("the forging screen picks the planned machine", s.machine === row.plan.machine, s);
  const e = J.saveStage(db, no, { ...s, good: d.cut?.pcs ?? row.job.qty }, "Store");
  d = J.dataOf(J.jobByNumber(db, no));
  check("after forging the job leaves the machine by itself", !e && !P.machinePlan(db).rows.has(no) && P.machinePlan(db).ready.get(no) > today && ok(db, "store_keeper", cut) === null, e ?? ok(db, "store_keeper", cut));
  const late = structuredClone(cut); J.saveStage(late, no, { ...s, good: d.cut.pcs }, "Store"); const after = structuredClone(late); opsOf(after, "MachinePlan").find((o) => o.batchNumber === no).data.perDay = 10;
  check("a forged job cannot be planned again", typeof P.savePlan(after, { job: no, machine: row.plan.machine, perDay: 10, place: 1 }) === "string" && /already forged/.test(ok(after, "manager", late)));
}

console.log("Steel"); {
  const db = fresh(), need = P.steelNeeds(db), short = need.find((x) => x.short > 0), jobs = J.jobCards(db).filter((j) => J.isRunning(j) && !J.dataOf(j).mat);
  check("jobs without steel are counted", need.reduce((t, x) => t + x.forJobs, 0) === jobs.reduce((t, j) => t + Math.ceil(j.qty * J.dataOf(j).cutKg * 1.03), 0));
  check("short = need less store, less coming, less asked", need.every((x) => Math.abs(x.short - Math.max(0, Math.ceil(x.forJobs + x.forOrders - x.inStore - x.coming.reduce((t, c) => t + c.qty, 0) - x.asked))) < 0.01));
  const c45 = need.find((x) => x.itemId === code(db, "C45-50")), po = db.pos.filter((p) => ["Open", "Partially Received"].includes(p.status)).flatMap((p) => p.lines).filter((l) => l.itemId === c45.itemId).reduce((t, l) => t + l.qty - l.receivedQty, 0);
  check("steel at the gate is not counted two times", po > 0 && Math.abs(c45.coming.reduce((t, c) => t + c.qty, 0) - po) < 0.01);
  db.prs.unshift({ id: "p1", number: "PR-900", date: today, itemId: short.itemId, qty: short.short, requestedBy: "Store", reason: "Short", status: "Pending Approval" });
  check("after asking it is not short again", P.steelNeeds(db).find((x) => x.itemId === short.itemId).short === 0 && ok(db) === null);
}

console.log("Who can see it");
for (const role of ["store_keeper", "purchase"]) {
  const seen = maskForRole(demo, role);
  check(`${role} sees the machine plan but no customer dates`, opsOf(seen, "Delivery").length === 0 && P.machinePlan(seen).rows.size === P.machinePlan(demo).rows.size && P.deliveryRows(seen).length === 0 && !/Demo (Tractors|Gears)/.test(JSON.stringify(opsOf(seen, "MachinePlan"))));
}
console.log("Every demo factory");
for (const id of Object.keys(FORGE_DEMOS)) {
  const db = seedForgeFactory(undefined, id), rows = P.deliveryRows(db), m = P.machinePlan(db);
  check(`${id}: deliveries, plan and steel work`, rows.length >= 10 && rows.some((r) => r.state === "No job") && m.machines.flatMap((x) => x.list).length === 3 && m.unplanned.length === 1 && P.steelNeeds(db).length >= 2 && ok(db, "manager", db) === null && opsOf(db, "Delivery").length === 1);
}
console.log(`planning: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
