import type { Account, Category, DB, ForgingOp, Item, SalesOrder, Voucher, VoucherLine } from "./types.ts";
import { setDemoDay } from "./types.ts";
import {
  accByCode, balanceOf, ensureChart, ensurePartyAccount, nextVoucherNumber, r2, runAccountingAuto, validateVoucher,
} from "./accounting.ts";
import { saveBill, samePartyWork, type BillType } from "./bills.ts";
import { beforeForging, jobDue, saveDeliveries, savePlan } from "./planning.ts";
import { lineKey } from "./sales.ts";
import { ensureGrades, itemStockOf, r3, recordGradeSale } from "./forging.ts";
import {
  setCustomerGradeRate, addDie, addTool, dieStatus, issueTool, pieceRateWagesDraft, recordFreight, recordFuelEntry, recordHeatLot, recordPowerEntry, recordScrapSale,
} from "./forging-modules.ts";
import { quoteDefaults, quoteLost, saveQuote, type CostInput } from "./costing.ts";
import { BASE_LOT, FORGE_DEMOS, type DemoId, type ForgeDemo, type PartKey } from "./forging-demos.ts";
import { runJobAccounts } from "./job-accounts.ts";
import { closeJob, createJob, dataOf, heatTreatAgain, jobByNumber, openOrderLines, reworkOpen, saveRework, saveStage, stageCalc, type Input } from "./job-card.ts";
import { heatBalance } from "./lot-hold.ts";
import { saveChemistry } from "./quality.ts";
import { doService, openRepair, planService, receiveDie, sendDie, servicesOf, startMachine, stopMachine } from "./shop-floor.ts";

/**
 * Forging factory ka demo: teen mahine ka asli jaisa kaam.
 * Kaunsi factory (chhoti dukaan se badi tak) lib/forging-demos.ts se aati hai.
 *
 * Yahan koi rakam haath se nahi likhi. Opening stock ke baad har din ka kaam
 * unhi functions se hota hai jo app ke button chalate hain: steel aaya, job
 * card chala, bill chadha, paisa aaya. Isliye stock, khaate aur profit aapas
 * mein milte hain. Saare naam nakli hain, kisi asli factory ka data nahi.
 */
type Row = [code: string, name: string, category: Category, unit: string, rate: number, opening: number, reorder: number, hsn: string, kind?: Item["forgingKind"]];
const RAW = "Raw Material" as Category, CON = "Consumable" as Category, BUY = "Bought-Out" as Category, FIN = "Finished Good" as Category;
const ROWS: Row[] = [
  ["EN9-75", "EN9 round bar 75 mm", RAW, "Kg", 65, 640, 0, "7214"],
  ["SCRAP-MS", "Forging scrap (flash and end pieces)", RAW, "Kg", 34, 1850, 0, "7204", "Scrap"],
  ["SCALE", "Iron scale", RAW, "Kg", 6, 420, 0, "2619", "Iron Dust"],
  ["BOX-S", "Corrugated box, small", BUY, "Nos", 42, 900, 300, "4819", "Packing"],
  ["CRATE-M", "Wooden crate, medium", BUY, "Nos", 165, 260, 100, "4415", "Packing"],
  ["GRAPHITE", "Graphite die lubricant 20 L", CON, "Nos", 2850, 14, 6, "3403"],
  ["SHOT-S330", "Steel shot S330 (25 kg bag)", CON, "Nos", 1650, 22, 10, "7205"],
  ["GRIND-7", "Grinding wheel 7 inch", CON, "Nos", 95, 160, 60, "6804"],
  ["BAND-BLADE", "Bandsaw blade 34 mm", CON, "Nos", 3200, 9, 4, "8202"],
  ["GLOVES-H", "Heat resistant gloves", CON, "Pair", 240, 45, 20, "4203"],
  ["HYD-OIL", "Hydraulic oil 68 (bucket 26 L)", CON, "Nos", 3900, 6, 4, "2710"],
  ["BRG-22220", "Spherical bearing 22220", BUY, "Nos", 7400, 3, 2, "8482"],
  ["VBELT-C120", "V belt C120", BUY, "Nos", 780, 14, 8, "4010"],
  ["THERMO-K", "Thermocouple type K", BUY, "Nos", 1250, 5, 3, "9025"],
];
const SUPPLIERS: [string, string, string][] = [
  ["Demo Steel Traders", "Focal Point, Ludhiana", "03DEMOS1001A1Z5"], ["Demo Alloy Steels", "Mandi Gobindgarh, Punjab", "03DEMOS1002A1Z5"],
  ["Demo Packwell", "Jugiana, Ludhiana", "03DEMOS1003A1Z5"], ["Demo Industrial Stores", "Gill Road, Ludhiana", "03DEMOS1004A1Z5"],
  ["Demo Furnace Oil Agency", "Dhandari Kalan, Ludhiana", "03DEMOS1005A1Z5"], ["State Power Board (Demo)", "Ludhiana", ""],
];
const HT = [["Demo Heat Treaters", "03DEMOH3001A1Z5", 8.5], ["Demo Thermal Works", "03DEMOH3002A1Z5", 9]] as const;
/** Scrap kharidne wala har demo mein ek hi hai: [naam, pata, state, pin, udhaar din, der, km] */
const SCRAP_BUYER: ForgeDemo["customers"][0] = ["Demo Scrap Traders", "Mandi Gobindgarh, Punjab", "03", "147301", 7, 0, 58];
const BUYER: Record<PartKey, number> = { CR: 0, GB: 1, FY: 2, AX: 3, FL: 1, TR: 4, KP: 0, SP: 5 };
const DIE_SHOP = "Demo Die Works", MACHINE_SHOP = "Demo Machine Service", GST_OF: Record<string, string> = { [DIE_SHOP]: "03DEMOD4001A1Z5", [MACHINE_SHOP]: "03DEMOD4002A1Z5" };
const OPERATORS = ["Operator A", "Operator B", "Operator C", "Operator D", "Operator E"];
const COMMON_MACHINES = ["Trimming press", "Bandsaw 1", "Shot blast"];
/** Demo ki machine aur operator: saaf shuruaat par hat jaate hain. */
export const DEMO_NAMES = new Set([...OPERATORS, ...COMMON_MACHINES, ...Object.values(FORGE_DEMOS).flatMap((d) => [d.hammer, d.small, d.press])]);
/** Job ka plan: [piece, kitne, kis kaam ke din shuru]. 0 = aaj, -10 = das kaam ke din pehle. */
const PLAN: [PartKey, number, number, ("failed" | "again" | "scrapped" | "late" | "burn" | "short" | "oneout")?][] = [
  ["FY", 1400, -76], ["CR", 1600, -75], ["SP", 3200, -73], ["GB", 1100, -71], ["AX", 700, -69], ["TR", 2600, -67], ["FL", 1800, -65], ["KP", 1800, -63],
  ["FY", 1500, -61], ["CR", 1500, -59], ["GB", 1200, -57, "burn"], ["SP", 3000, -55], ["AX", 750, -53], ["FL", 1700, -51], ["TR", 2800, -49], ["KP", 1700, -48, "again"],
  ["CR", 1650, -46], ["FY", 900, -44, "scrapped"], ["GB", 1150, -42], ["AX", 720, -40], ["SP", 3400, -38], ["FL", 1900, -36], ["FY", 1450, -34], ["TR", 2500, -33],
  ["CR", 1550, -31, "short"], ["KP", 1850, -29], ["GB", 1250, -27], ["AX", 680, -25], ["FL", 1750, -23], ["SP", 3100, -21], ["FY", 1500, -19], ["CR", 1600, -17],
  ["GB", 1100, -15], ["TR", 2400, -14, "late"], ["AX", 700, -12], ["KP", 1700, -10, "failed"], ["FL", 1800, -8], ["CR", 1500, -6], ["FY", 1300, -4], ["SP", 3000, -3], ["GB", 1200, -1], ["AX", 650, 0],
];

/** Ek plan ka steel kitne ka (bhaav samet) aur har dabba kitna: isi anupaat mein bank, mazdoori aur khareed badhti hai. */
const volume = (D: ForgeDemo) => {
  const sum = { steel: 0, "BOX-S": 0, "CRATE-M": 0 };
  for (const [key, pcs] of PLAN) {
    const p = D.parts[key], qty = pcs * p.lot / BASE_LOT[key];
    sum.steel += qty * p.cut * D.steels.find((x) => x[0] === p.steel)![2]; sum[p.box] += qty / p.per;
  }
  return sum;
};
export function seedForgeFactory(today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10), id: DemoId = "forging"): DB {
  try { return build(today, FORGE_DEMOS[id]); } finally { setDemoDay(""); }
}

function build(today: string, D: ForgeDemo): DB {
  const PARTS = D.parts, MACHINES = [D.hammer, D.small, D.press, ...COMMON_MACHINES], [HAMMER, SMALL, PRESS] = MACHINES;
  const MACHINE_OF: Record<PartKey, string> = { CR: PRESS, GB: PRESS, FY: HAMMER, AX: HAMMER, FL: PRESS, TR: SMALL, KP: SMALL, SP: SMALL };
  const CUSTOMERS = [...D.customers, SCRAP_BUYER], KM = CUSTOMERS.map((c) => c[6]), CHEM = Object.fromEntries(D.steels.map((x) => [x[0], x[4]])), alloy = (c: string) => !!D.steels.find((x) => x[0] === c)?.[5];
  const mine = volume(D), base = volume(FORGE_DEMOS.forging), size = mine.steel / base.steel;
  /** Rakam factory ke size se, sau rupaye tak. */
  const big = (v: number) => Math.round(v * size / 100) * 100;
  const some = (c: string, q: number) => Math.max(1, Math.round(q * (c === "BOX-S" || c === "CRATE-M" ? mine[c] / base[c] : ["GRAPHITE", "GRIND-7", "SHOT-S330", "GLOVES-H", "BAND-BLADE", "HYD-OIL", "SCRAP-MS", "SCALE"].includes(c) ? size : 1)));
  const lotOf = (key: PartKey, pcs: number) => Math.round(pcs * PARTS[key].lot / BASE_LOT[key] / 10) * 10;
  const steelRows: Row[] = D.steels.map(([code, name, rate, hsn]) => [code, name, RAW, "Kg", rate, 0, 0, hsn]);
  const rows: Row[] = [...steelRows, ...ROWS.map((r) => [r[0], r[0] === "CRATE-M" ? D.crate ?? r[1] : r[1], r[2], r[3], r[4], some(r[0], r[5]), r[6] && some(r[0], r[6]), r[7], r[8]] as Row)];
  const day = (from: string, n: number) => new Date(Date.parse(from) + n * 86400000).toISOString().slice(0, 10);
  // Ek hi beej: har baar wahi demo bane.
  let seed = 20261;
  const rnd = (lo: number, hi: number) => { seed = (seed * 48271) % 2147483647; return lo + (hi - lo) * (seed / 2147483647); };
  const int = (lo: number, hi: number) => Math.round(rnd(lo, hi));
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const must = (r: string | void | { error: string } | object) => {
    if (typeof r === "string") throw new Error(`Forging demo: ${r}`);
    if (r && "error" in r) throw new Error(`Forging demo: ${(r as { error: string }).error}`);
  };

  /* ---------- Master ---------- */
  const bare = (i: number) => ({ reorderQty: 0, moq: 1, binLocation: `${"ABCD"[i % 4]}-0${(i % 8) + 1}`, storeNumber: i % 3 === 2 ? "Store 2" : "Store 1", deliveryDays: 4 + (i % 4) * 2, safetyStock: 0, avgDailyUse: 0, gstRate: 18 });
  const items: Item[] = rows.map(([code, name, category, unit, rate, , reorderLevel, hsn, forgingKind], i) => ({
    ...bare(i), id: "i" + (i + 1), code, name, category, unit, rate, reorderLevel, hsn, forgingKind,
    reorderQty: reorderLevel * 2, safetyStock: Math.round(reorderLevel * 0.3), issueType: category === CON ? "Bulk" : "Job-wise",
  }));
  const byCode = (code: string) => items.find((i) => i.code === code)!;
  const scrapRate = byCode("SCRAP-MS").rate;
  for (const p of Object.values(PARTS)) items.push({
    ...bare(items.length), id: "i" + (items.length + 1), code: p.code, name: p.name, category: FIN, unit: "Nos", reorderLevel: 0, hsn: p.hsn, issueType: "Job-wise",
    weightPerPieceKg: p.piece, gstRate: D.gst, rate: r2((p.cut * byCode(p.steel).rate - (p.cut * 0.988 - p.piece) * scrapRate) * 0.985),
  });
  // Reject ka hisaab rakh kar thode zyada piece banate hain.
  const extra = (part: PartKey, pcs: number) => Math.ceil(pcs * (part === "FY" ? 1.055 : 1.03) / 5) * 5;
  const plan = PLAN.map(([part, n, at, twist], i) => { const pcs = lotOf(part, n); return { i, part, p: PARTS[part], pcs, at, twist, make: extra(part, pcs), need: Math.ceil(extra(part, pcs) * PARTS[part].cut * 1.045 / 10) * 10 }; });
  const usedPerDay = (steel: string) => plan.filter((x) => x.p.steel === steel).reduce((t, x) => t + x.need, 0) / 92;
  for (const i of items) if (CHEM[i.code]) { i.avgDailyUse = r1(usedPerDay(i.code)); i.reorderLevel = Math.round(i.avgDailyUse * 12 / 50) * 50; i.reorderQty = i.reorderLevel * 2; i.safetyStock = Math.round(i.reorderLevel * 0.3); }
  for (const [code, use] of [["BOX-S", 9], ["CRATE-M", 7], ["GRAPHITE", 0.35], ["SHOT-S330", 0.6], ["GRIND-7", 4], ["BAND-BLADE", 0.2], ["GLOVES-H", 0.9], ["HYD-OIL", 0.15]] as const) byCode(code).avgDailyUse = r1(use * some(code, 100) / 100) || 0.1;

  const db: DB = {
    items,
    suppliers: SUPPLIERS.map(([name, address, gst], i) => ({ id: "s" + (i + 1), name, address, gst, phone: `98140 0000${i + 1}`, whatsapp: `98140 0000${i + 1}`, email: `supplier${i + 1}@example.com` })),
    customers: CUSTOMERS.map(([name, address, state, pincode], i) => ({ id: "c" + (i + 1), name, address, gst: `${state}DEMOC200${i + 1}A1Z5`, pincode, phone: `98720 0000${i + 1}`, email: `customer${i + 1}@example.com` })),
    jobs: [], prs: [], pos: [], gateEntries: [], grns: [], rejections: [], movements: [], ledger: [], boms: [], assemblyJobs: [], productionReceipts: [],
    finishedUnits: [], dispatches: [], salesReturns: [], salesOrders: [], challans: [], challanReturns: [], purchaseReturns: [], floorEntries: [],
    machines: [...MACHINES], operators: [...OPERATORS],
    firms: [{
      id: "firm-demo", name: D.firm, address: D.address, billingAddress: D.address,
      deliveryAddress: D.address, gstin: "03DEMOA0000A1Z5", state: "Punjab", stateCode: "03", pan: "", phone: "98140 00000",
      email: "demo@example.com", pincode: D.address.match(/\d{6}/)![0], bankDetails: "", terms: "Demo data, not a real factory.", isDefault: true,
    }],
    counters: {}, accounts: [], vouchers: [], fixedAssets: [], recurringVouchers: [], bankStatementLines: [],
    grades: [], gradeStock: [], forgingBatches: [], packingRules: [], billCorrections: [], gstr2bLines: [], forgingOps: [],
  };
  const next = (prefix: string) => { db.counters[prefix] = (db.counters[prefix] || 0) + 1; return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`; };
  let lid = 0;
  const ledger = (date: string, itemId: string, docNumber: string, type: string, qtyIn: number, qtyOut: number, note: string) =>
    db.ledger.push({ id: "led" + ++lid, date, itemId, docNumber, type, qtyIn, qtyOut, note });

  /* ---------- Kaam ke din (Sunday band) ---------- */
  const days: string[] = [];
  for (let n = -96; n <= 0; n++) { const d = day(today, n); if (new Date(d).getUTCDay() !== 0 || n === 0) days.push(d); }
  const last = days.length - 1, start = days[Math.max(0, last - 79)], at = (n: number) => last + n;
  const dateAt = (n: number) => days[Math.max(0, Math.min(last, last + n))];
  setDemoDay(start);
  ensureChart(db); ensureGrades(db);
  CUSTOMERS.forEach(([, , , , credit], i) => { db.accounts.find((a) => a.partyId === "c" + (i + 1))!.creditDays = credit; });
  const gradeA = "grade-a";

  /* ---------- Vouchers ---------- */
  const code = (c: string) => accByCode(db, c)!.id;
  const line = (accountId: string, debit: number, credit: number, note?: string): VoucherLine => ({ accountId, debit: r2(debit), credit: r2(credit), ...(note ? { note } : {}) });
  const book = (type: Voucher["type"], date: string, narration: string, lines: VoucherLine[], party?: Account, dueDate?: string) => {
    const v: Voucher = { id: `vch-demo-${db.vouchers.length}-${lid}`, number: nextVoucherNumber(db, type), type, date, narration, lines: lines.filter((l) => l.debit || l.credit),
      partyAccountId: party?.id, status: "Posted", source: "Manual", dueDate, createdBy: "Manager", postedBy: "Manager" };
    must(validateVoucher(db, v) ?? undefined);
    db.vouchers.unshift(v);
  };

  /* ---------- Opening: stock ledger aur khaate ek hi jagah se ---------- */
  const steels = Object.keys(CHEM), lots = new Map<string, { jobs: typeof plan; kg: number; heat: string }[]>();
  let heatNo = 2410;
  for (const steel of steels) {
    const mine = plan.filter((x) => x.p.steel === steel), chunks: { jobs: typeof plan; kg: number; heat: string }[] = [];
    for (let i = 0; i < mine.length; i += 2) {
      const jobs = mine.slice(i, i + 2);
      chunks.push({ jobs, kg: Math.ceil((jobs.reduce((t, x) => t + x.need, 0) + 90) / 50) * 50, heat: "" });
    }
    lots.set(steel, chunks);
  }
  const addHeat = (steel: string, kg: number, grn: string, supplierId: string) => {
    const heat = `H-${heatNo += int(3, 11)}`;
    must(recordHeatLot(db, { heatNumber: heat, itemId: byCode(steel).id, supplierId, qtyKg: kg, millCertificate: `MTC/${heatNo}/26`, grnNumber: grn, createdBy: "Store" }));
    must(saveChemistry(db, heat, byCode(steel).id, CHEM[steel]));
    return heat;
  };
  const value: Record<string, number> = { "1201": 0, "1203": 0, "1204": 0, "1205": 0 };
  const opening = (item: Item, qty: number, account: string, date = start) => {
    ledger(date, item.id, "OPEN-001", "Opening Stock", qty, 0, "Opening stock");
    if (account) value[account] += r2(qty * item.rate);
  };
  for (const [c, , , , , qty, , , kind] of rows) {
    const item = byCode(c), lot = lots.get(c)?.[0], kg = lot ? lot.kg : qty;
    if (lot) lot.heat = addHeat(c, kg, "", alloy(c) ? "s2" : "s1");
    if (kg) opening(item, kg, kind === "Packing" ? "1205" : kind ? "1204" : "1201", c === "EN9-75" ? day(today, -140) : c === "SCALE" ? day(today, -104) : start);
  }
  for (const [key, p] of Object.entries(PARTS)) {
    const item = byCode(p.code);
    opening(item, p.opening, "1203");
    db.gradeStock.push({ id: "gs-open-" + key, date: start, itemId: item.id, gradeId: gradeA, docNumber: "OPEN-001", type: "Opening Stock", qtyIn: p.opening, qtyOut: 0,
      weightInKg: r2(p.opening * p.piece), weightOutKg: 0, valueRate: item.rate, note: "Opening stock" });
    must(addDie(db, { code: `D-${p.code}`, name: `${p.name} forging die`, itemId: item.id, lifeShots: p.life, cost: p.die, currentShots: Math.round(p.life * rnd(0.12, 0.4) / 50) * 50 }));
    for (const [g, part] of [["grade-b", 0.6], ["grade-c", 0.4]] as const) must(setCustomerGradeRate(db, { itemId: item.id, gradeId: g, rate: r1(p.sale * part), createdBy: "Manager" }));
    db.packingRules.push({ id: "pr-" + key, itemId: item.id, packingItemId: byCode(p.box).id, piecesPerPack: p.per, ratePerPack: 0, active: true });
    db.boms.push({ id: "bom-" + key, itemId: item.id, note: "Per piece", lines: [
      { itemId: byCode(p.steel).id, qtyPerUnit: p.cut, kind: "Consumption" }, { itemId: byCode("SCRAP-MS").id, qtyPerUnit: r3(p.cut * 0.988 - p.piece), kind: "Byproduct" }] });
  }
  const ASSETS: [string, number][] = [[HAMMER, big(1850000)], [PRESS, big(2600000)], [SMALL, big(900000)], ["Induction heater", big(1150000)]];
  db.fixedAssets = ASSETS.map(([name, cost], i) => ({ id: "fa-" + (i + 1), name, purchaseDate: day(today, -240 + i * 20), cost, method: "WDV" as const, ratePct: 15 }));
  const plant = ASSETS.reduce((t, [, c]) => t + c, 0), bank = D === FORGE_DEMOS.forging ? 2200000 : big(D.customers.some((c) => c[4] >= 60 && size > 2) ? 4700000 : 3200000) + 200000, cash = 85000;
  const net = bank + cash + plant + Object.values(value).reduce((t, v) => t + v, 0);
  book("Journal", start, "Opening balances", [line(code("1002"), bank, 0), line(code("1001"), cash, 0), line(code("1501"), plant, 0),
    ...Object.entries(value).map(([c, v]) => line(code(c), v, 0)), line(code("3001"), 0, net)]);
  const partyOf = (kind: "Supplier" | "Customer", i: number) => {
    const x = (kind === "Supplier" ? db.suppliers : db.customers)[i];
    return ensurePartyAccount(db, kind, x.id, x.name, x.gst);
  };
  for (const [i, amount, due] of [[0, 412000, 6], [1, 534500, 14], [3, 298000, 21], [5, 186400, 9]] as const)
    book("Journal", start, `Opening balance to receive, ${CUSTOMERS[i][0]}`, [line(partyOf("Customer", i).id, big(amount), 0), line(code("3002"), 0, big(amount))], partyOf("Customer", i), day(start, due));
  for (const [i, amount, due] of [[0, 648000, 10], [1, 376000, 17], [2, 42500, 12]] as const)
    book("Journal", start, `Opening balance to pay, ${SUPPLIERS[i][0]}`, [line(code("3002"), big(amount), 0), line(partyOf("Supplier", i).id, 0, big(amount))], partyOf("Supplier", i), day(start, due));
  db.recurringVouchers = [
    { id: "rec-rent", name: "Factory rent", type: "Payment", dayOfMonth: 5, narration: "Monthly factory rent", active: true, lines: [line(code("6001"), big(65000), 0), line(code("1002"), 0, big(65000))] },
    { id: "rec-salary", name: "Office salary", type: "Payment", dayOfMonth: 7, narration: "Office and supervisor salary", active: true, lines: [line(code("6002"), big(88000), 0), line(code("1002"), 0, big(88000))] },
  ];
  // Opening se pehle ka kiraya aur tankhwah opening mein hi hai.
  for (const r of db.recurringVouchers) if (+start.slice(8) > r.dayOfMonth) r.lastGeneratedMonth = start.slice(0, 7);

  /* ---------- Khareed ---------- */
  const buy = (lines: { code: string; qty: number }[], supplier: number, orderAt: number, comeAt: number) => {
    const supplierId = "s" + (supplier + 1), ordered = dateAt(orderAt);
    const prNumber = next("PR"), prId = "pr-" + prNumber, first = byCode(lines[0].code);
    db.prs.unshift({ id: prId, number: prNumber, date: dateAt(orderAt - 1), itemId: first.id, qty: lines[0].qty, requestedBy: "Store", reason: "For the coming jobs", status: "PO Created", decidedBy: "Manager" });
    const number = next("PO"), po: DB["pos"][0] = { id: "po-" + number, number, date: ordered, supplierId, prId, expectedDate: day(ordered, 6), approvedBy: "Manager", status: "Open",
      lines: lines.map((l) => ({ itemId: byCode(l.code).id, qty: l.qty, rate: byCode(l.code).rate, receivedQty: 0 })) };
    db.pos.unshift(po);
    return { po, comeAt, supplierId };
  };
  const receive = (po: DB["pos"][0], date: string) => {
    const ge = next("GE"), bill = `${SUPPLIERS[+po.supplierId.slice(1) - 1][0].split(" ")[1].slice(0, 3).toUpperCase()}/${int(400, 980)}`;
    const gate: DB["gateEntries"][0] = { id: "ge-" + ge, number: ge, date, poId: po.id, supplierInvoice: bill, invoiceDate: date, vehicle: `PB 10 ${"CFGH"[int(0, 3)]}${"KLMN"[int(0, 3)]} ${int(1200, 9800)}`,
      lines: po.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })), status: "Awaiting QC" };
    db.gateEntries.unshift(gate);
    return gate;
  };
  const accept = (po: DB["pos"][0], gate: DB["gateEntries"][0], date: string) => {
    const number = next("GRN"), heats: string[] = [];
    gate.status = "QC Done"; gate.qcInspector = "Store"; po.status = "Closed";
    const lines = po.lines.map((l) => {
      const item = items.find((i) => i.id === l.itemId)!, heat = CHEM[item.code] ? addHeat(item.code, l.qty, number, po.supplierId) : "";
      l.receivedQty = l.qty; heats.push(heat);
      ledger(date, l.itemId, number, "GRN", l.qty, 0, `${number} from ${SUPPLIERS[+po.supplierId.slice(1) - 1][0]}`);
      return { itemId: l.itemId, acceptedQty: l.qty, rejectedQty: 0, ...(heat ? { heatNumber: heat, millCertificate: `MTC/${heatNo}/26` } : {}) };
    });
    db.grns.unshift({ id: "grn-" + number, number, date, poId: po.id, gateEntryId: gate.id, lines, billReceived: true, billNumber: gate.supplierInvoice, billReceivedDate: date, qcInspector: "Store" });
    return heats;
  };

  /* ---------- Bill, rakam, tankhwah ---------- */
  const billNos = new Set<string>(), billNo = (party: string) => {
    let n = int(1100, 9900);
    const name = () => `${party.split(" ")[1].slice(0, 2).toUpperCase()}-${n}`;
    while (billNos.has(name())) n++;
    billNos.add(name()); return name();
  };
  const bill = (type: BillType, party: string, gstin: string, gstRate: number, date: string, taxable: number, x: { covers?: string[]; month?: string; units?: number; fuel?: string; tdsRate?: number; payIn?: number }) =>
    must(saveBill(db, { type, party, gstin, billNumber: billNo(party), date, taxable: r2(taxable), gstRate, by: "Manager", payBy: day(date, x.payIn ?? 30), ...x }));
  const workBill = (type: BillType, party: string, gstin: string, date: string, tdsRate = 0) => {
    const byAccount = new Map<string, ReturnType<typeof samePartyWork>>();
    for (const w of samePartyWork(db, party, type)) byAccount.set(w.account, [...(byAccount.get(w.account) ?? []), w]);
    for (const list of byAccount.values()) {
      const sum = list.reduce((t, w) => t + w.expected, 0);
      if (sum > 0) bill(type, party, gstin, 18, date, sum, { covers: list.map((w) => w.number), tdsRate });
    }
  };
  const settled = new Set<string>();
  const settle = (date: string) => {
    for (const v of [...db.vouchers].reverse()) {
      const party = v.partyAccountId ? db.accounts.find((a) => a.id === v.partyAccountId) : undefined;
      if (!party || v.status !== "Posted" || settled.has(v.id) || !["Sales Invoice", "Purchase Invoice", "Journal"].includes(v.type)) continue;
      const due = r2(v.lines.filter((l) => l.accountId === party.id).reduce((t, l) => t + l.debit - l.credit, 0));
      const late = party.partyType === "Customer" ? CUSTOMERS[+party.partyId!.slice(1) - 1][5] : party.partyId === "s2" ? 9 : 0;
      if (!due || day(v.dueDate ?? v.date, late) > date) continue;
      settled.add(v.id);
      if (due > 0) book("Receipt", date, `Received from ${party.name}`, [line(code("1002"), due, 0), line(party.id, 0, due)], party);
      else book("Payment", date, `Paid to ${party.name}`, [line(party.id, -due, 0), line(code("1002"), 0, -due)], party);
    }
  };
  const clear = (date: string, codes: string[], text: string) => {
    const lines = codes.map((c) => [c, balanceOf(db, c)] as const).filter(([, v]) => v).map(([c, v]) => line(code(c), v < 0 ? -v : 0, v > 0 ? v : 0));
    const pay = r2(lines.reduce((t, l) => t + l.debit - l.credit, 0));
    if (pay > 0) book("Payment", date, text, [...lines, line(code("1002"), 0, pay)]);
  };
  const lastOf = (month: string) => days.filter((d) => d.startsWith(month)).at(-1)!;
  let meter = 48210;

  /* ---------- Order: har do job ka ek order ---------- */
  const orderFor = new Map<number, SalesOrder>();
  const makeOrder = (part: PartKey, qty: number, date: string, due: string): SalesOrder => {
    const number = next("SO"), o: SalesOrder = { id: "so-" + number, number, date, customerId: "c" + (BUYER[part] + 1), customerOrderNumber: `PO/26-27/${int(1100, 4900)}`, deliveryDate: due,
      lines: [{ itemId: byCode(PARTS[part].code).id, qty, rate: PARTS[part].sale, gstRate: D.gst, dispatchedQty: 0, gradeId: gradeA }], status: "Pending", advanceReceived: 0, advanceAdjusted: 0, invoicedTaxable: 0 };
    db.salesOrders.unshift(o);
    return o;
  };

  /* ---------- Roz ka kaam ---------- */
  type Task = () => void;
  const tasks = new Map<number, Task[]>();
  const on = (n: number, t: Task) => { const i = at(n); if (i >= 0 && i <= last) tasks.set(i, [...(tasks.get(i) ?? []), t]); };
  for (const [steel, chunks] of lots) chunks.slice(1).forEach((c) => {
    const need = c.jobs[0].at, supplier = alloy(steel) ? 1 : 0;
    let x: ReturnType<typeof buy>;
    on(Math.max(need - 9, -last), () => { x = buy([{ code: steel, qty: c.kg }], supplier, Math.max(need - 9, -last), need - 3); });
    on(need - 3, () => { c.heat = accept(x.po, receive(x.po, dateAt(need - 3)), dateAt(need - 3))[0]; });
  });
  /** Sabse naye dispatch par e-way bill; aakhri do din wale jaan-boojh kar baaki. */
  const ewayBill = (n: number) => { const dsp = db.dispatches[0]; if (n < -2) { dsp.ewayBillNumber = String(391000400000 + db.dispatches.length * 7919); dsp.ewayValidTill = day(dsp.date, 2); } };
  const numbers: string[] = [], why = ["Not filled", "Lap or fold", "Die shift", "Scale pits"];
  for (const x of plan) {
    const { p, part, twist } = x, steel = byCode(p.steel).id;
    const no = () => numbers[x.i], stage = (input: Input, by = "Store") => must(saveStage(db, no(), input, by));
    const cur = () => dataOf(jobByNumber(db, no())!), ht = HT[x.i % 3 === 2 ? 1 : 0];
    on(Math.max(x.at - 6, -79), () => orderFor.set(x.i, makeOrder(part, x.pcs, dateAt(x.at - 6), day(dateAt(x.at), 14))));
    on(x.at, () => {
      const row = openOrderLines(db).find((r) => r.order === orderFor.get(x.i))!;
      const j = createJob(db, { lineKey: row.key, pcs: x.make, due: "", rawItemId: steel, cutKg: p.cut, pieceKg: p.piece, ...p.test, needHt: p.ht, by: "Manager" });
      must(j); if ("job" in j) numbers[x.i] = j.job.number;
      if (x.at === 0) return; // aaj ka job: abhi steel nahi diya
      const heat = lots.get(p.steel)!.find((c) => c.jobs.includes(x))!.heat;
      stage({ heat, kg: Math.min(x.need, Math.floor(heatBalance(db, heat, steel))) });
    });
    if (x.at === 0) continue;
    const planned = x.make;
    on(x.at + (x.at > -3 ? 1 : 0), () => {
      const billets = planned * p.cut, scrap = r1(billets * rnd(0.011, 0.014));
      stage({ pcs: planned, scrap, back: Math.max(0, r1(cur().mat!.kg - billets - scrap - billets * rnd(0.006, 0.011))), why: "" });
    });
    on(x.at + (x.at > -3 ? 2 : 1), () => {
      const rej = Math.round(planned * (part === "FY" ? rnd(0.024, 0.034) : rnd(0.008, 0.017))), who = OPERATORS[(x.i + "CGFAFTKS".indexOf(part[0])) % 5];
      stage({ good: planned - rej, rej, rejWhy: part === "FY" ? "Not filled" : why[x.i % 4], machine: MACHINE_OF[part], die: `D-${p.code}`, operator: who, why: "Repair is planned after this lot" });
      db.floorEntries.push({ id: "fe-" + no(), date: dateAt(x.at + 1), machine: MACHINE_OF[part], operator: who, stage: "Forging", targetQty: Math.round(planned * 1.05 / (planned < 500 ? 10 : 50)) * (planned < 500 ? 10 : 50), goodQty: planned - rej, rejectQty: rej,
        downtimeMins: x.i % 4 === 1 ? 45 : 0, downtimeReason: x.i % 4 === 1 ? "Die setting" : undefined, pieceRate: r2(p.piece * D.perKg.wage) });
      const kg = r1(planned * p.cut);
      meter += Math.round(kg * D.perKg.power);
      must(recordPowerEntry(db, { meterStart: meter - Math.round(kg * D.perKg.power), meterEnd: meter, ratePerUnit: 8.1, productionKg: kg, pieces: planned, machine: MACHINE_OF[part], createdBy: "Store" }));
      must(recordFuelEntry(db, { fuelType: "Furnace oil", litres: Math.round(kg * D.perKg.oil), ratePerLitre: 54, productionKg: kg, machine: "Furnace", createdBy: "Store" }));
    });
    on(x.at + (x.at > -3 ? 2 : 1), () => {
      const billets = planned * p.cut, good = cur().forge!.good * p.piece;
      stage({ scrap: r1(billets - good - billets * (twist === "burn" ? 0.043 : rnd(0.018, 0.026))), why: "Furnace was kept too hot in the night shift" });
      const kg = Math.round(good);
      db.floorEntries.push({ id: "ft-" + no(), date: dateAt(x.at + 1), machine: "Trimming press", operator: OPERATORS[(x.i + 2) % 5], stage: "Trimming", targetQty: planned, goodQty: cur().forge!.good, rejectQty: 0, downtimeMins: 0, pieceRate: r2(kg / cur().forge!.good * D.perKg.wage * 0.46) });
    });
    const sendOn = x.at + 2, backOn = p.ht ? sendOn + 3 + (x.i % 2) : sendOn;
    if (p.ht) on(sendOn, () => { stage({ party: ht[0], rate: ht[2], due: day(dateAt(sendOn), 4) }); });
    if (twist === "late") continue;
    if (p.ht) on(backOn, () => { const q = cur().ht!.qty; stage({ back: q - (twist === "short" ? 6 : 0), rate: "", why: "6 pieces damaged in the furnace basket, party has agreed" }); });
    const lo = p.test.lo, hi = p.test.hi, test = (fail: boolean, crack = false) => stage({
      tested: int(8, 14), read: fail && !crack ? lo - (p.test.unit === "HRC" ? 4 : 22) : lo + int(1, 2), high: fail && !crack ? lo - 1 : hi - int(1, 2),
      crack: crack ? "Crack found" : "No crack", method: x.i % 2 ? "MPI (magnetic)" : "By eye", size: "OK", rej: fail ? 0 : Math.round(planned * rnd(0.002, 0.006)),
      // Har teesre lot mein kuch piece grinding se bach jaate hain, kuch second quality mein bikte hain.
      ...(!fail && x.i % 3 === 0 ? { rew: 4, "g_grade-b": 3, "g_grade-c": x.i % 2 } : {}), rejWhy: x.i % 2 ? "Wrong size" : "Handling dent", by: "Quality A" });
    let qcOn = backOn + 1;
    if (twist === "failed") { on(qcOn, () => test(true)); continue; }
    if (twist === "scrapped") { on(qcOn, () => test(true, true)); on(qcOn + 2, () => must(closeJob(db, no(), "Rejected", p.ht ? "Quench cracks in the whole lot" : "Cracks in the whole lot", "Manager"))); continue; }
    if (twist === "again") {
      on(qcOn, () => { test(true); must(heatTreatAgain(db, no(), "Manager")); stage({ party: ht[0], rate: ht[2], due: day(dateAt(qcOn), 4) }); });
      on(qcOn + 3, () => stage({ back: cur().ht!.qty, rate: "", why: "" }));
      qcOn += 4;
    }
    on(qcOn, () => test(false));
    if (x.i % 3 === 0) on(qcOn + 4, () => { if (reworkOpen(cur())) must(saveRework(db, no(), { good: 3, rej: 1, rejWhy: "Crack", by: "Quality A" }, "Store")); });
    on(qcOn, () => { if (x.at < -7) stage({ per: p.per, boxItemId: byCode(p.box).id, tare: p.tare }); });
    if (x.at >= -7) on(qcOn + 1, () => stage({ per: p.per, boxItemId: byCode(p.box).id, tare: p.tare }));
    on(qcOn + (x.at >= -7 ? 2 : 1), () => {
      const op = jobByNumber(db, no())!, good = op.qty2, qty = Math.min(good, x.pcs), who = BUYER[part];
      const want = qty * p.piece + Math.ceil(qty / p.per) * p.tare, input = { qty, vehicle: `PB 10 ${"DEFG"[x.i % 4]}${"QRST"[x.i % 4]} ${2100 + x.i * 137}`, kata: r1(want * rnd(0.998, 1.002)), km: KM[who], transporter: "Demo Roadways", why: "" };
      const c = stageCalc(db, op, input);
      must(c.err || undefined);
      stage(input, "Manager");
      const dsp = db.dispatches[0];
      dsp.lrNumber = `LR-${4400 + x.i * 7}`; dsp.transporterId = "03DEMOT5001A1Z5";
      ewayBill(qcOn + (x.at >= -7 ? 2 : 1));
      if ([1, 3].includes(who)) must(recordFreight(db, { transporter: "Demo Roadways", dispatchNumber: dsp.number, weightKg: r1(want), freightAmount: Math.round(want * 1.9 / 50) * 50, tdsRate: 0, paidBy: "Us", createdBy: "Manager" }));
    });
  }
  // Consumable, dabbe, scrap, opening maal ki bikri
  for (const n of [-70, -46, -20]) { let x: ReturnType<typeof buy>;
    on(n, () => { x = buy(([["GRAPHITE", 10], ["GRIND-7", 120], ["SHOT-S330", 18], ["GLOVES-H", 30]] as const).map(([c, q]) => ({ code: c, qty: some(c, q) })), 3, n, n + 4); });
    on(n + 4, () => { accept(x.po, receive(x.po, dateAt(n + 4)), dateAt(n + 4)); }); }
  for (const n of [-72, -52, -32, -13]) { let x: ReturnType<typeof buy>;
    on(n, () => { x = buy([{ code: "CRATE-M", qty: some("CRATE-M", 170) }, { code: "BOX-S", qty: some("BOX-S", 230) }], 2, n, n + 5); });
    on(n + 5, () => { accept(x.po, receive(x.po, dateAt(n + 5)), dateAt(n + 5)); }); }
  for (let n = -76; n <= -1; n += 6) on(n, () => {
    for (const [c, q] of ([["GRAPHITE", 2], ["GRIND-7", 26], ["SHOT-S330", 4], ["GLOVES-H", 6], ...(n % 4 ? [["BAND-BLADE", 1]] : [["HYD-OIL", 1]])] as [string, number][]).map(([c, q]) => [c, some(c, q)] as const)) {
      if (itemStockOf(db, byCode(c).id) <= q + 1) continue;
      const number = next("ISS");
      db.movements.unshift({ id: "m-" + number, number, date: dateAt(n), type: "Consumable Issue", itemId: byCode(c).id, qty: q, receiver: "Forge shop", department: "Production" });
      ledger(dateAt(n), byCode(c).id, number, "Consumable Issue", 0, q, "Forge shop");
    }
  });
  for (const n of [-64, -50, -37, -24, -11, -2]) on(n, () => {
    const scrap = byCode("SCRAP-MS"), qty = Math.floor(itemStockOf(db, scrap.id) * 0.9 / 10) * 10;
    must(recordScrapSale(db, { scrapItemId: scrap.id, customerId: "c7", qtyKg: qty, ratePerKg: 35.5, vehicle: "PB 23 AB 4410", transporter: "Buyer's vehicle", distanceKm: KM[6], createdBy: "Manager" }));
    ewayBill(n);
  });
  on(-58, () => { must(recordGradeSale(db, { customerId: "c2", itemId: byCode(PARTS.GB.code).id, gradeId: gradeA, qty: Math.round(PARTS.GB.opening * 0.95 / 10) * 10, rate: PARTS.GB.sale, gstRate: D.gst, orderNumber: "Phone order", vehicle: "PB 10 FT 2219", transporter: "Demo Roadways", ewayDistanceKm: KM[1], createdBy: "Manager" })); ewayBill(-58); });
  // Machine
  on(-79, () => {
    must(planService(db, { machine: HAMMER, task: "Check anvil bolts and guides", due: dateAt(-55), days: 30, by: "Manager" }));
    must(planService(db, { machine: PRESS, task: "Change lubrication oil", due: dateAt(-40), days: 90, by: "Manager" }));
    must(planService(db, { machine: SMALL, task: "Check rams, rollers and oil", due: dateAt(-3), days: 60, by: "Manager" }));
  });
  for (const [n, machine, cost] of [[-55, HAMMER, 6500], [-40, PRESS, 11800], [-29, HAMMER, 6500], [-5, HAMMER, 6800]] as const)
    on(n, () => must(doService(db, { id: servicesOf(db, machine)[0].id, party: MACHINE_SHOP, cost, by: "Store" })));
  on(-43, () => { must(stopMachine(db, { machine: PRESS, reason: "Clutch slipping", from: `${dateAt(-43)}T11:20`, by: "Store" })); });
  on(-42, () => must(startMachine(db, { machine: PRESS, to: `${dateAt(-42)}T17:40`, work: "Clutch lining changed", party: MACHINE_SHOP, cost: 34500 })));
  on(-22, () => { must(stopMachine(db, { machine: "Trimming press", reason: "Motor bearing noise", from: `${dateAt(-22)}T09:10`, by: "Store" })); must(startMachine(db, { machine: "Trimming press", to: `${dateAt(-22)}T15:30`, work: "Bearing changed", party: "" })); });
  on(-1, () => must(stopMachine(db, { machine: "Shot blast", reason: "Blast wheel broken", from: `${dateAt(-1)}T16:15`, by: "Store" })));
  on(-79, () => {
    for (const [c, name, rackLocation] of [["G-01", "Vernier caliper 300 mm", "R1"], ["G-02", `Go/no-go gauge, ${PARTS.KP.name}`, "R1"], ["G-03", "Portable hardness tester", "R2"]]) must(addTool(db, { code: c, name, rackLocation, createdBy: "Store" }));
  });
  on(-4, () => must(issueTool(db, "G-03", "Quality A", "Store")));

  const repairDies = (i: number) => {
    for (const [key, p] of Object.entries(PARTS)) {
      const dieCode = `D-${p.code}`, st = dieStatus(db, dieCode)!, out = openRepair(db, dieCode);
      const coming = plan.filter((x) => x.part === key && at(x.at) + 1 >= i).map((x) => at(x.at) + 1 - i)[0] ?? 99;
      const nextPcs = plan.find((x) => x.part === key && at(x.at) + 1 >= i)?.pcs ?? 0;
      if (out && (coming <= 1 || Date.parse(days[i]) - Date.parse(out.date) >= 7 * 86400000) && i < last)
        must(receiveDie(db, { code: dieCode, life: Math.round(p.life * 0.85 / 100) * 100, work: "Cavity re-sunk and polished", by: "Store" }));
      else if (!out && st.remainingShots < Math.max(nextPcs * 1.05, p.life * 0.08) && coming >= 3)
        must(sendDie(db, { code: dieCode, party: DIE_SHOP, due: day(days[i], 7), cost: Math.round(p.die * 0.16 / 500) * 500, by: "Store" }));
    }
  };

  const keepDrafts = days[last - 2];
  for (let i = 0; i <= last; i++) {
    const date = days[i], month = date.slice(0, 7);
    if (date < start) continue;
    setDemoDay(date);
    repairDies(i);
    for (const t of tasks.get(i) ?? []) t();
    if (date === lastOf(month) && month !== today.slice(0, 7)) {
      if (db.floorEntries.some((e) => e.date.startsWith(month))) must(pieceRateWagesDraft(db, month, "Manager"));
      // Pehla mahina beech se shuru hua ho to utne hi din ka.
      const helpers = Math.round(big(128000) * days.filter((d) => d >= start && d.startsWith(month)).length / 26 / 100) * 100;
      book("Payment", date, "Helpers, furnace men and store wages", [line(code("5004"), helpers, 0), line(code("1002"), 0, helpers)]);
      for (const [party, gstin] of HT) workBill("Job work", party, gstin, date, 2);
      for (const party of [DIE_SHOP, MACHINE_SHOP]) workBill("Repairs", party, GST_OF[party], date);
      const sum = (kind: string) => db.forgingOps.filter((o) => o.kind === kind && o.date.startsWith(month));
      const units = sum("PowerEntry").reduce((t, o) => t + o.qty, 0), litres = sum("FuelEntry").reduce((t, o) => t + o.qty, 0);
      if (units) bill("Electricity", SUPPLIERS[5][0], "", 0, date, units * 1.06 * 8.1 + big(14500), { month, units: Math.round(units * 1.06), payIn: 15 });
      if (litres) bill("Fuel", SUPPLIERS[4][0], SUPPLIERS[4][2], 18, date, litres * 1.02 * 54, { month, units: Math.round(litres * 1.02), fuel: "Furnace oil", payIn: 21 });
    }
    runAccountingAuto(db, date); runJobAccounts(db, date);
    for (const v of db.vouchers) if (v.status === "Draft" && v.date < keepDrafts) { v.status = "Posted"; v.postedBy = "Manager"; }
    if (i > 0 && days[i - 1].slice(0, 7) !== month) {
      clear(date, ["2301"], "Piece-rate wages paid"); clear(date, ["2201"], "TDS paid");
      clear(date, ["2601"], "Transport paid"); clear(date, ["2101", "2102", "2103", "1301", "1302", "1303"], "GST paid after input credit");
      book("Payment", date, "Office, phone and tea expenses", [line(code("6007"), 14600, 0), line(code("1001"), 0, 14600)]);
      book("Contra", date, "Cash taken from bank", [line(code("1001"), 20000, 0), line(code("1002"), 0, 20000)]);
    }
    if (date < keepDrafts) settle(date);
  }

  /* ---------- Aaj ki haalat: jo abhi baaki hai ---------- */
  setDemoDay(today);
  const nextKg = (steel: string) => Math.ceil(usedPerDay(steel) * 45 / 100) * 100, dear = Math.round(byCode(PARTS.CR.steel).rate * 1.04);
  const waiting = buy([{ code: PARTS.FY.steel, qty: nextKg(PARTS.FY.steel) }], 0, -4, 0);
  receive(waiting.po, today);
  const dearer = buy([{ code: PARTS.CR.steel, qty: nextKg(PARTS.CR.steel) }], 1, -1, 4);
  dearer.po.lines[0].rate = dear; // supplier ne rate badhaya: Owner Control mein dikhe
  for (const [c, qty, reason] of [["BAND-BLADE", 8, "Two blades left for the bandsaw"], ["BRG-22220", 2, "Spare for the press"]] as const)
    { const number = next("PR"); db.prs.unshift({ id: "pr-" + number, number, date: dateAt(-1), itemId: byCode(c).id, qty, requestedBy: "Store", reason, status: "Pending Approval" }); }
  const outside = (part: PartKey, qty: number, party: string, work: string, sentAt: number, due: number, back: number) => {
    const number = next("DC"), item = byCode(PARTS[part].code), date = dateAt(sentAt);
    ledger(date, item.id, number, "Delivery Challan", 0, qty, party);
    db.movements.unshift({ id: "m-" + number, number, date, type: "Delivery Challan", itemId: item.id, qty, receiver: party, reason: work });
    db.challans.unshift({ id: "dc-" + number, number, date, kind: "Returnable", purpose: "Job Work", partyName: `${party} — ${work}`, partyType: "Job Worker", partyPhone: "98140 00101",
      expectedReturnDate: day(today, due), lines: [{ itemId: item.id, qty, returnedQty: back, scrappedQty: 0, allowedLossPct: 1 }], status: back ? "Partially Returned" : "Open" });
    if (back) { const r = next("DCR"); ledger(dateAt(-2), item.id, r, "Challan Return", back, 0, `Back from ${party}`);
      db.challanReturns.unshift({ id: "dcr-" + r, number: r, date: dateAt(-2), challanId: "dc-" + number, lines: [{ itemId: item.id, acceptedQty: back, scrappedQty: 0 }], note: "Part received" }); }
  };
  const today3 = (key: PartKey, pcs: number) => Math.max(1, Math.round(pcs * PARTS[key].lot / BASE_LOT[key]));
  outside("FL", Math.round(PARTS.FL.opening * 0.6), ...D.outside[0], -26, -9, 0);
  outside("SP", Math.round(PARTS.SP.opening * 0.24) * 2, ...D.outside[1], -11, 4, Math.round(PARTS.SP.opening * 0.24));
  for (const [i, key, target, good, rej, mins, reason] of ([["FY", 900, 812, 14, 0, ""], ["KP", 1100, 930, 21, 55, "Billets not ready"], ["CR", 1200, 1165, 9, 0, ""]] as const).map(([key, ...x], i) => [i, key, ...x] as const))
    db.floorEntries.push({ id: "fe-today-" + i, date: today, machine: MACHINES[i], operator: OPERATORS[i], stage: "Forging", targetQty: today3(key, target), goodQty: today3(key, good), rejectQty: today3(key, rej), downtimeMins: mins, downtimeReason: reason || undefined, pieceRate: r2(PARTS[key].piece * D.perKg.wage) });
  // GSTR-2B: pichhle mahine ke steel bill, ek supplier ne abhi nahi dikhaya.
  const grnBills = db.vouchers.filter((v) => v.source === "GRN" && v.status === "Posted").slice(0, 9);
  db.gstr2bLines = grnBills.slice(1).map((v, i) => {
    const party = db.accounts.find((a) => a.id === v.partyAccountId)!, sum = (c: string) => v.lines.filter((l) => l.accountId === code(c)).reduce((t, l) => t + l.debit, 0);
    const tax = [sum("1301"), sum("1302"), sum("1303")], total = v.lines.find((l) => l.accountId === party.id)!.credit;
    return { id: "2b-" + i, supplierGstin: party.gstin ?? "", supplierName: party.name, invoiceNumber: db.grns.find((g) => g.id === v.sourceId)!.billNumber!, invoiceDate: v.date,
      taxableValue: r2(total - tax[0] - tax[1] - tax[2]), cgst: tax[0], sgst: tax[1], igst: tax[2], totalValue: total, importedAt: today, period: v.date.slice(0, 7) };
  });
  runAccountingAuto(db, today); runJobAccounts(db, today);

  /* ---------- Delivery ki tareekhein aur machine ka plan ---------- */
  const kp = makeOrder("KP", lotOf("KP", 1800), dateAt(-2), day(today, 30)), fl = makeOrder("FL", lotOf("FL", 2000), dateAt(-1), day(today, 25));
  makeOrder("SP", lotOf("SP", 3000), dateAt(-1), day(today, 32));
  const third = Math.round(kp.lines[0].qty / 3), newJob = (o: SalesOrder, key: PartKey, pcs: number) => {
    const row = openOrderLines(db).find((r) => r.order === o)!, p = PARTS[key];
    const j = createJob(db, { lineKey: row.key, pcs, due: jobDue(db, o, row.line, row.free), rawItemId: byCode(p.steel).id, cutKg: p.cut, pieceKg: p.piece, ...p.test, needHt: p.ht, by: "Manager" });
    must(j); return (j as { job: ForgingOp }).job.number;
  };
  must(saveDeliveries(db, kp.id, lineKey(kp.lines[0]), [{ date: day(today, 6), qty: third }, { date: day(today, 18), qty: third }, { date: day(today, 30), qty: kp.lines[0].qty - 2 * third }], "Manager"));
  newJob(kp, "KP", third); newJob(fl, "FL", fl.lines[0].qty);
  // Plan: due date ke hisaab se. King pin wala job jaan-boojh kar baaki, taaki dikhe ki plan kaise banta hai.
  for (const key of ["GB", "AX", "FL"] as const) {
    const j = db.forgingOps.find((o) => o.kind === "JobCard" && o.itemId === byCode(PARTS[key].code).id && beforeForging(o));
    if (j) must(savePlan(db, { job: j.number, machine: MACHINE_OF[key], perDay: lotOf(key, BASE_LOT[key] * 0.6), place: 99, by: "Manager" }));
  }

  /* ---------- Quotation: ek order ban kar banaya ja chuka, ek na, do jawab ke intezaar mein ---------- */
  const quote = (part: PartKey | null, qty: number, daysAgo: number, change: Partial<CostInput>, x: { buyer?: string; name?: string; drawing?: string; steel?: string; rate?: number }) => {
    const date = day(today, -daysAgo);
    setDemoDay(date);
    const itemId = part ? byCode(PARTS[part].code).id : "", d = quoteDefaults(db, itemId, x.steel ? byCode(x.steel).id : "");
    const r = saveQuote(db, { customerId: x.buyer ? "" : "c" + (BUYER[part!] + 1), buyer: x.buyer ?? "", itemId, part: x.name ?? "", drawing: x.drawing ?? "", rawItemId: d.rawItemId, qty,
      cost: { ...d.cost, ...change }, dieBy: "rate", showSteel: true, rate: x.rate ?? 0, validTill: day(date, 15), delivery: "4 weeks after order", payment: "30 days from invoice", by: "Manager" });
    must(r);
    return (r as { op: { id: string; status?: string; data: Record<string, unknown> } }).op;
  };
  const won = [...db.salesOrders].reverse().find((o) => o.lines[0].itemId === byCode(PARTS.FY.code).id && o.status === "Completed" && o.date >= day(today, -75));
  if (won) {
    const back = Math.round((Date.parse(today) - Date.parse(won.date)) / 86400000) + 4;
    const op = quote("FY", won.lines[0].qty, back, { steelRate: Math.round(byCode(PARTS.FY.steel).rate * 0.96 * 2) / 2, rejPct: 2, endPct: 1.5, ...(PARTS.FY.ht ? { htRate: 8 } : {}), profitPct: 12, officePct: 6 }, { rate: won.lines[0].rate });
    op.status = "Won"; Object.assign(op.data, { orderId: won.id, closedOn: won.date });
  }
  const refused = quote("SP", lotOf("SP", 5000), 24, { profitPct: 14 }, {});
  setDemoDay(day(today, -18)); must(quoteLost(db, refused.id, `Rate too high. They wanted ₹${r1((refused as unknown as { rate: number }).rate * 0.9)}`) ?? undefined);
  quote("CR", lotOf("CR", 2400), 6, { steelRate: byCode(PARTS.CR.steel).rate, profitPct: 11 }, {}).data.market = byCode(PARTS.CR.steel).rate; // steel iske baad mehnga hua
  const k = D.ask;
  quote(null, k.qty, 2, { cutKg: k.cut, pieceKg: k.piece, dieCost: k.die, dieLife: k.life, packing: r2(k.piece * 1.6), transport: r2(k.piece * 0.8), profitPct: 12 }, { buyer: k.buyer, name: k.name, drawing: k.drawing, steel: k.steel });
  setDemoDay(today);
  return db;
}
