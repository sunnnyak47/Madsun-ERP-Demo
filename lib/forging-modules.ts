import type { DB, ForgingOp, ForgingOpKind, Voucher, VoucherLine } from "./types.ts";
import { todayISO } from "./types.ts";
import {
  accByCode, ensureChart, ensurePartyAccount, gstSplit, isInterState,
  nextVoucherNumber, r2, validateVoucher,
} from "./accounting.ts";
import { ensureGrades, gradeStockOf, itemStockOf, r3 } from "./forging.ts";
import { heatBalance, heatOnlyFail, heatProblem, lotFail } from "./lot-hold.ts";

/**
 * Forging 21 Modules (29 Dec 2026 — Sunny: "poori list hi banao").
 * Report: workspace/goals/erp-software-selling/files/forging-modules-list.md
 * Har module calculation ke saath, accounting/stock se interconnected.
 * Records db.forgingOps mein kind-wise rehte hain (boss_forging_ops table).
 * Rate/cost Store Keeper ko server mask karta hai.
 */

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const nextNum = (db: DB, prefix: string) => {
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`;
};
const L = (accountId: string, debit: number, credit: number, note?: string): VoucherLine =>
  ({ accountId, debit: r2(debit), credit: r2(credit), note });
const accId = (db: DB, code: string) => accByCode(db, code)!.id;
const itemOf = (db: DB, id?: string) => db.items.find((i) => i.id === id);
const dnum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const dstr = (v: unknown) => (typeof v === "string" ? v : "");

export function ensureForgingOps(db: DB) {
  ensureGrades(db);
  if (!Array.isArray(db.forgingOps)) db.forgingOps = [];
}
export const opsOf = (db: DB, kind: ForgingOpKind) =>
  (db.forgingOps ?? []).filter((o) => o.kind === kind);
function addOp(db: DB, op: Omit<ForgingOp, "id" | "number"> & { prefix: string }): ForgingOp {
  ensureForgingOps(db);
  const { prefix, ...rest } = op;
  const rec: ForgingOp = { ...rest, id: "fop-" + uid(), number: nextNum(db, prefix) };
  db.forgingOps.unshift(rec);
  return rec;
}
function journalDraft(db: DB, date: string, narration: string,
  lines: VoucherLine[], source: string, sourceId: string): Voucher | null {
  ensureChart(db);
  const clean = lines.filter((l) => l.debit > 0 || l.credit > 0);
  if (clean.length < 2) return null;
  const dr = r2(clean.reduce((s, l) => s + l.debit, 0));
  const cr = r2(clean.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(dr - cr) > 0.01) return null;
  const voucher: Voucher = {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Journal"),
    type: "Journal", date, narration, lines: clean,
    status: "Draft", source, sourceId,
  };
  if (validateVoucher(db, voucher)) return null;
  db.vouchers = db.vouchers ?? [];
  db.vouchers.unshift(voucher);
  return voucher;
}
function ledger(db: DB, date: string, itemId: string, doc: string, type: string,
  qtyIn: number, qtyOut: number, note: string) {
  db.ledger.push({
    id: "led-" + uid(), date, itemId, docNumber: doc, type,
    qtyIn: r3(qtyIn), qtyOut: r3(qtyOut), note,
  });
}
const monthOf = (date: string) => date.slice(0, 7);

/* ============ 1. Heat / Lot Traceability ============ */

export function recordHeatLot(db: DB, input: {
  date?: string; heatNumber: string; itemId: string; supplierId?: string;
  qtyKg: number; millCertificate?: string; grnNumber?: string; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!input.heatNumber?.trim()) return { error: "Heat number is compulsory." };
  if (!itemOf(db, input.itemId)) return { error: "Item not found." };
  if (!(input.qtyKg > 0)) return { error: "Enter the heat lot weight (kg)." };
  const op = addOp(db, {
    prefix: "HEAT", kind: "HeatLot", date: input.date ?? todayISO(),
    status: "In Stock", itemId: input.itemId, supplierId: input.supplierId,
    heatNumber: input.heatNumber.trim().toUpperCase(),
    qty: 0, qty2: 0, weightKg: r3(input.qtyKg), amount: 0, rate: 0,
    data: { millCertificate: input.millCertificate ?? "", grnNumber: input.grnNumber ?? "" },
    note: `Heat ${input.heatNumber} — ${input.qtyKg} kg`,
    createdBy: input.createdBy,
  });
  return { op };
}
/** Heat ka poora safar: GRN lot → cutting → batch → dispatch/customer. */
export function heatTraceability(db: DB, heatNumber: string) {
  ensureForgingOps(db);
  const heat = heatNumber.trim().toUpperCase();
  const lots = opsOf(db, "HeatLot").filter((o) => o.heatNumber === heat);
  const receivedKg = r3(lots.reduce((s, o) => s + o.weightKg, 0));
  const cuttings = opsOf(db, "BilletCutting").filter((o) => o.heatNumber === heat);
  const batches = (db.forgingBatches ?? []).filter((b) => (b.heatNumber ?? "").toUpperCase() === heat);
  const issueKg = r3(batches.reduce((s, b) => s + b.issueKg, 0));
  const goodPieces = batches.reduce((s, b) =>
    s + b.outputs.filter((o) => !(db.grades.find((g) => g.id === o.gradeId)?.isRejection))
      .reduce((x, o) => x + o.qty, 0), 0);
  const rejectionPieces = batches.reduce((s, b) =>
    s + b.outputs.filter((o) => db.grades.find((g) => g.id === o.gradeId)?.isRejection)
      .reduce((x, o) => x + o.qty, 0), 0);
  const totalPieces = goodPieces + rejectionPieces;
  const dispatches = db.dispatches.flatMap((d) =>
    d.lines.filter((l) => (l.heatNumber ?? "").toUpperCase() === heat)
      .map((l) => ({
        dispatchNumber: d.number, date: d.date, itemId: l.itemId, qty: l.qty,
        customerId: d.customerId,
        customerName: db.customers.find((c) => c.id === d.customerId)?.name ?? "-",
      })));
  return {
    heatNumber: heat, lots, receivedKg, cuttings, batches, issueKg,
    balanceKg: r3([...new Set(lots.map((l) => l.itemId!))].reduce((s, id) => s + heatBalance(db, heat, id), 0)),
    goodPieces, rejectionPieces,
    yieldPct: issueKg > 0 ? r2(batches.reduce((s, b) =>
      s + b.outputs.reduce((x, o) => x + o.weightKg, 0), 0) / issueKg * 100) : 0,
    rejectionPct: totalPieces > 0 ? r2(rejectionPieces / totalPieces * 100) : 0,
    dispatches,
    dispatchedQty: dispatches.reduce((s, d) => s + d.qty, 0),
  };
}
/** Lot recall: is heat ka maal kin customers ko gaya — turant list. */
export const lotRecall = (db: DB, heatNumber: string) =>
  heatTraceability(db, heatNumber).dispatches;
export const heatLotSummary = (db: DB) => {
  ensureForgingOps(db);
  const heats = [...new Set(opsOf(db, "HeatLot").map((o) => o.heatNumber ?? ""))];
  return heats.map((h) => heatTraceability(db, h));
};

/* ============ 2. Die Life + Cost per Piece ============ */

export function addDie(db: DB, input: {
  code: string; name: string; itemId?: string; lifeShots: number;
  cost: number; currentShots?: number; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!input.code?.trim() || !input.name?.trim()) return { error: "Die code and name are compulsory." };
  if (!(input.lifeShots > 0)) return { error: "Enter the die life (shots)." };
  if (opsOf(db, "Die").some((o) => dstr(o.data.code).toUpperCase() === input.code.trim().toUpperCase()))
    return { error: `Die ${input.code} already exists.` };
  const op = addOp(db, {
    prefix: "DIE", kind: "Die", date: todayISO(), status: "Active",
    itemId: input.itemId, dieId: input.code.trim().toUpperCase(),
    qty: input.lifeShots, qty2: input.currentShots ?? 0, weightKg: 0,
    amount: r2(input.cost), rate: 0,
    data: { code: input.code.trim().toUpperCase(), name: input.name.trim(), resinkingCost: 0, resinkings: 0 },
    note: `Die ${input.code} — life ${input.lifeShots} shots`,
    createdBy: input.createdBy,
  });
  return { op };
}
export const dieByCode = (db: DB, code?: string) =>
  opsOf(db, "Die").find((o) => o.dieId === (code ?? "").toUpperCase());
/** Production par die shots auto badhein (batch ke piece = shots). */
export function recordDieUsage(db: DB, input: {
  date?: string; dieCode: string; shots: number; batchNumber?: string; createdBy?: string;
}): { op: ForgingOp; status: ReturnType<typeof dieStatus> } | { error: string } {
  const die = dieByCode(db, input.dieCode);
  if (!die) return { error: "Die not found — create the die master first." };
  if (!(input.shots > 0)) return { error: "Enter the shots." };
  const op = addOp(db, {
    prefix: "DSHOT", kind: "DieUsage", date: input.date ?? todayISO(),
    dieId: die.dieId, batchNumber: input.batchNumber,
    qty: input.shots, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: {}, note: `Die ${die.dieId}: ${input.shots} shots`,
    createdBy: input.createdBy,
  });
  return { op, status: dieStatus(db, die.dieId!) };
}
export function dieStatus(db: DB, dieCode: string) {
  const die = dieByCode(db, dieCode);
  if (!die) return null;
  const usedShots = die.qty2 + opsOf(db, "DieUsage")
    .filter((o) => o.dieId === die.dieId).reduce((s, o) => s + o.qty, 0);
  const lifeShots = die.qty;
  const remaining = Math.max(0, lifeShots - usedShots);
  const usedPct = lifeShots > 0 ? r2(usedShots / lifeShots * 100) : 0;
  const totalCost = r2(die.amount + dnum(die.data.resinkingCost));
  return {
    die, usedShots, lifeShots, remainingShots: remaining, usedPct,
    alert: usedPct >= 100 ? "Die life over — re-sinking required immediately"
      : usedPct >= 80 ? "Die life 80% used — plan re-sinking" : "",
    totalCost,
    costPerPiece: usedShots > 0 ? r2(totalCost / usedShots) : 0,
    plannedCostPerPiece: lifeShots > 0 ? r2(totalCost / lifeShots) : 0,
  };
}
export const dieSummary = (db: DB) =>
  opsOf(db, "Die").map((d) => dieStatus(db, d.dieId!)!).filter(Boolean);
/** Re-sinking: kharcha accounting draft mein, life reset (naya cycle). */
export function recordDieResinking(db: DB, input: {
  date?: string; dieCode: string; cost: number; newLifeShots?: number; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  const die = dieByCode(db, input.dieCode);
  if (!die) return { error: "Die not found." };
  if (!(input.cost > 0)) return { error: "Enter the re-sinking cost." };
  const date = input.date ?? todayISO();
  die.data = {
    ...die.data,
    resinkingCost: r2(dnum(die.data.resinkingCost) + input.cost),
    resinkings: dnum(die.data.resinkings) + 1,
  };
  die.qty2 = 0;
  if (input.newLifeShots && input.newLifeShots > 0) die.qty = input.newLifeShots;
  // Purane shots naye cycle mein na ginein — usage par cycle mark.
  for (const u of opsOf(db, "DieUsage").filter((o) => o.dieId === die.dieId))
    u.data = { ...u.data, beforeResinking: true };
  const op = addOp(db, {
    prefix: "DRES", kind: "DieResinking", date, dieId: die.dieId,
    qty: 0, qty2: 0, weightKg: 0, amount: r2(input.cost), rate: 0,
    data: {}, note: `Die ${die.dieId} re-sinking ₹${input.cost}`,
    createdBy: input.createdBy,
  });
  journalDraft(db, date, `Die re-sinking ${die.dieId} — ₹${input.cost}`,
    [L(accId(db, "5010"), input.cost, 0, "Die expense"),
     L(accId(db, "1002"), 0, input.cost, "Payment from bank")],
    "DieResinking", op.number);
  return { op };
}

/* ============ 3. Kg + Piece Dual Unit ============ */

export function setDualUnit(db: DB, itemId: string, input: {
  secondaryUnit: string; weightPerPieceKg: number; theoreticalWeightKg?: number;
}): { itemId: string } | { error: string } {
  const item = itemOf(db, itemId);
  if (!item) return { error: "Item not found." };
  if (!(input.weightPerPieceKg > 0)) return { error: "Enter the weight of one piece (kg)." };
  item.secondaryUnit = input.secondaryUnit.trim() || "Piece";
  item.weightPerPieceKg = r3(input.weightPerPieceKg);
  if (input.theoreticalWeightKg) item.theoreticalWeightKg = r3(input.theoreticalWeightKg);
  return { itemId };
}
/** Stock dono unit mein: kul qty + kg + theoretical vs asal farak. */
export function dualUnitStock(db: DB, itemId: string) {
  const item = itemOf(db, itemId);
  if (!item) return null;
  const stockQty = itemStockOf(db, itemId);
  const wpp = item.weightPerPieceKg ?? 0;
  const isKgItem = /kg/i.test(item.unit);
  const stockKg = isKgItem ? stockQty : r3(stockQty * wpp);
  const stockPieces = isKgItem
    ? (wpp > 0 ? Math.floor(stockQty / wpp) : 0) : stockQty;
  const theoreticalKg = r3(stockPieces * (item.theoreticalWeightKg ?? wpp));
  return {
    itemId, itemCode: item.code, itemName: item.name,
    primaryUnit: item.unit, secondaryUnit: item.secondaryUnit ?? (isKgItem ? "Piece" : "Kg"),
    weightPerPieceKg: wpp, stockQty, stockKg, stockPieces,
    theoreticalKg, weightDifferenceKg: r3(stockKg - theoreticalKg),
    ratePerKg: isKgItem ? item.rate : (wpp > 0 ? r2(item.rate / wpp) : 0),
    ratePerPiece: isKgItem ? r2(item.rate * wpp) : item.rate,
    stockValue: r2(stockQty * item.rate),
  };
}
export const dualUnitSummary = (db: DB) => db.items
  .filter((i) => !i.deleted && (i.weightPerPieceKg || i.secondaryUnit))
  .map((i) => dualUnitStock(db, i.id)!).filter(Boolean);

/* ============ 4. Burning Loss % Report ============ */

export function burningLossReport(db: DB, targetPct = 2.5) {
  const batches = db.forgingBatches ?? [];
  const row = (b: (typeof batches)[number]) => ({
    batchNumber: b.number, date: b.date, machine: b.machine ?? "-",
    operator: b.operator ?? "-", shift: b.shift ?? "-",
    issueKg: b.issueKg, burningKg: b.burningLossKg,
    burningPct: b.issueKg > 0 ? r2(b.burningLossKg / b.issueKg * 100) : 0,
    lossValue: r2(b.burningLossKg * b.rawRatePerKg),
    overTarget: b.issueKg > 0 && b.burningLossKg / b.issueKg * 100 > targetPct,
  });
  const rows = batches.map(row);
  const group = (key: "machine" | "operator" | "shift") => {
    const m = new Map<string, { issueKg: number; burningKg: number; lossValue: number }>();
    for (const r of rows) {
      const g = m.get(r[key]) ?? { issueKg: 0, burningKg: 0, lossValue: 0 };
      g.issueKg = r3(g.issueKg + r.issueKg);
      g.burningKg = r3(g.burningKg + r.burningKg);
      g.lossValue = r2(g.lossValue + r.lossValue);
      m.set(r[key], g);
    }
    return [...m.entries()].map(([name, g]) => ({
      name, ...g,
      burningPct: g.issueKg > 0 ? r2(g.burningKg / g.issueKg * 100) : 0,
      overTarget: g.issueKg > 0 && g.burningKg / g.issueKg * 100 > targetPct,
    })).sort((a, b) => b.burningPct - a.burningPct);
  };
  const totalIssue = r3(rows.reduce((s, r) => s + r.issueKg, 0));
  const totalBurning = r3(rows.reduce((s, r) => s + r.burningKg, 0));
  return {
    targetPct, rows,
    byMachine: group("machine"), byOperator: group("operator"), byShift: group("shift"),
    totalIssueKg: totalIssue, totalBurningKg: totalBurning,
    overallPct: totalIssue > 0 ? r2(totalBurning / totalIssue * 100) : 0,
    totalLossValue: r2(rows.reduce((s, r) => s + r.lossValue, 0)),
    overTargetCount: rows.filter((r) => r.overTarget).length,
  };
}

/* ============ 5. Billet Cutting Hisaab ============ */

export function billetCuttingCalc(input: {
  barLengthMm: number; cutLengthMm: number; kerfMm?: number;
  barWeightKg: number; bars?: number;
}) {
  const kerf = input.kerfMm ?? 3;
  const bars = input.bars ?? 1;
  const perBar = Math.floor((input.barLengthMm + kerf) / (input.cutLengthMm + kerf));
  const pieces = perBar * bars;
  const usedLength = perBar * input.cutLengthMm + Math.max(0, perBar - 1) * kerf;
  const remnantLengthMm = Math.max(0, input.barLengthMm - usedLength);
  const kgPerMm = input.barLengthMm > 0 ? input.barWeightKg / input.barLengthMm : 0;
  const totalBarKg = r3(input.barWeightKg * bars);
  const remnantKg = r3(remnantLengthMm * kgPerMm * bars);
  const kerfKg = r3(Math.max(0, perBar - 1) * kerf * kgPerMm * bars);
  const billetKg = r3(totalBarKg - remnantKg - kerfKg);
  return {
    piecesPerBar: perBar, pieces, remnantLengthMm,
    totalBarKg, billetKg, remnantKg, cuttingLossKg: kerfKg,
    cuttingLossPct: totalBarKg > 0 ? r2((remnantKg + kerfKg) / totalBarKg * 100) : 0,
    cutWeightPerPieceKg: pieces > 0 ? r3(billetKg / pieces) : 0,
  };
}
export function recordBilletCutting(db: DB, input: {
  date?: string; barItemId: string; billetItemId: string; scrapItemId?: string;
  heatNumber?: string; barLengthMm: number; cutLengthMm: number; kerfMm?: number;
  barWeightKg: number; bars: number; bladeCuts?: number; createdBy?: string;
}): { op: ForgingOp; calc: ReturnType<typeof billetCuttingCalc> } | { error: string } {
  const bar = itemOf(db, input.barItemId);
  const billet = itemOf(db, input.billetItemId);
  if (!bar || !billet) return { error: "Bar/billet item not found." };
  if (!(input.barLengthMm > 0) || !(input.cutLengthMm > 0) || !(input.bars > 0))
    return { error: "Enter bar length, cut length and bar qty." };
  const calc = billetCuttingCalc(input);
  if (calc.pieces <= 0) return { error: "Cut length is greater than the bar — no piece can be cut." };
  const barStockKg = /kg/i.test(bar.unit) ? itemStockOf(db, bar.id)
    : itemStockOf(db, bar.id) * (bar.weightPerPieceKg ?? 0);
  if (barStockKg < calc.totalBarKg)
    return { error: `${bar.name} stock is insufficient: ${calc.totalBarKg} kg required, ${r3(barStockKg)} kg available.` };
  if (input.heatNumber?.trim()) {
    const heatErr = heatProblem(db, input.heatNumber, bar.id, calc.totalBarKg);
    if (heatErr) return { error: heatErr };
  }
  const date = input.date ?? todayISO();
  const op = addOp(db, {
    prefix: "CUT", kind: "BilletCutting", date, itemId: billet.id,
    heatNumber: input.heatNumber?.trim().toUpperCase(),
    qty: calc.pieces, qty2: input.bars, weightKg: calc.billetKg,
    amount: 0, rate: 0,
    data: {
      barItemId: bar.id, barLengthMm: input.barLengthMm,
      cutLengthMm: input.cutLengthMm, kerfMm: input.kerfMm ?? 3,
      remnantKg: calc.remnantKg, remnantLengthMm: calc.remnantLengthMm,
      cuttingLossKg: calc.cuttingLossKg, cuttingLossPct: calc.cuttingLossPct,
      cutWeightPerPieceKg: calc.cutWeightPerPieceKg,
      bladeCuts: input.bladeCuts ?? calc.pieces,
    },
    note: `${input.bars} bars → ${calc.pieces} billets, remnant ${calc.remnantKg} kg`,
    createdBy: input.createdBy,
  });
  ledger(db, date, bar.id, op.number, "Billet Cutting", 0,
    /kg/i.test(bar.unit) ? calc.totalBarKg : input.bars,
    `${op.number} cutting — ${calc.pieces} billet${input.heatNumber ? ` heat ${input.heatNumber}` : ""}`);
  ledger(db, date, billet.id, op.number, "Billet Cutting",
    /kg/i.test(billet.unit) ? calc.billetKg : calc.pieces, 0,
    `${op.number} billet stock plus${input.heatNumber ? ` heat ${input.heatNumber}` : ""}`);
  const scrap = input.scrapItemId ? itemOf(db, input.scrapItemId) : undefined;
  const remnantTotal = r3(calc.remnantKg + calc.cuttingLossKg);
  if (scrap && remnantTotal > 0)
    ledger(db, date, scrap.id, op.number, "Billet Cutting", remnantTotal, 0,
      `${op.number} remnant + cutting loss to scrap`);
  return { op, calc };
}

/* ============ 6. Furnace Fuel per Kg + 11. Power per Batch ============ */

export function recordFuelEntry(db: DB, input: {
  date?: string; fuelType: string; litres: number; ratePerLitre: number;
  batchNumber?: string; productionKg: number; machine?: string; createdBy?: string;
}): { op: ForgingOp; fuelPerKg: number; costPerKg: number } | { error: string } {
  if (!(input.litres > 0) || !(input.productionKg > 0))
    return { error: "Enter both fuel litres and production kg." };
  const date = input.date ?? todayISO();
  const cost = r2(input.litres * input.ratePerLitre);
  const op = addOp(db, {
    prefix: "FUEL", kind: "FuelEntry", date, machine: input.machine,
    batchNumber: input.batchNumber, qty: input.litres, qty2: input.productionKg,
    weightKg: input.productionKg, amount: cost, rate: input.ratePerLitre,
    data: { fuelType: input.fuelType },
    note: `${input.fuelType} ${input.litres} litre — ${input.productionKg} kg production`,
    createdBy: input.createdBy,
  });
  journalDraft(db, date, `Furnace fuel ${op.number} — ${input.fuelType} ₹${cost}`,
    [L(accId(db, "5005"), cost, 0, "Power & Fuel"),
     L(accId(db, "1002"), 0, cost, "Bank")], "FuelEntry", op.number);
  return {
    op,
    fuelPerKg: r3(input.litres / input.productionKg),
    costPerKg: r2(cost / input.productionKg),
  };
}
export function fuelReport(db: DB, limitPerKg = 0.25) {
  const rows = opsOf(db, "FuelEntry").map((o) => ({
    number: o.number, date: o.date, fuelType: dstr(o.data.fuelType),
    litres: o.qty, productionKg: o.qty2, cost: o.amount,
    fuelPerKg: o.qty2 > 0 ? r3(o.qty / o.qty2) : 0,
    costPerKg: o.qty2 > 0 ? r2(o.amount / o.qty2) : 0,
    batchNumber: o.batchNumber ?? "-",
    overLimit: o.qty2 > 0 && o.qty / o.qty2 > limitPerKg,
  }));
  const litres = rows.reduce((s, r) => s + r.litres, 0);
  const kg = rows.reduce((s, r) => s + r.productionKg, 0);
  const cost = r2(rows.reduce((s, r) => s + r.cost, 0));
  return {
    rows, limitPerKg, totalLitres: r3(litres), totalKg: r3(kg), totalCost: cost,
    fuelPerKg: kg > 0 ? r3(litres / kg) : 0,
    costPerKg: kg > 0 ? r2(cost / kg) : 0,
    overLimitCount: rows.filter((r) => r.overLimit).length,
  };
}
export function recordPowerEntry(db: DB, input: {
  date?: string; meterStart: number; meterEnd: number; ratePerUnit: number;
  batchNumber?: string; productionKg: number; pieces?: number;
  machine?: string; createdBy?: string;
}): { op: ForgingOp; units: number; unitPerKg: number } | { error: string } {
  const units = r3(input.meterEnd - input.meterStart);
  if (!(units > 0)) return { error: "Enter a valid meter reading — end must be greater than start." };
  if (!(input.productionKg > 0)) return { error: "Enter production kg." };
  const date = input.date ?? todayISO();
  const cost = r2(units * input.ratePerUnit);
  const op = addOp(db, {
    prefix: "PWR", kind: "PowerEntry", date, machine: input.machine,
    batchNumber: input.batchNumber, qty: units, qty2: input.productionKg,
    weightKg: input.productionKg, amount: cost, rate: input.ratePerUnit,
    data: { meterStart: input.meterStart, meterEnd: input.meterEnd, pieces: input.pieces ?? 0 },
    note: `Power ${units} unit — ${input.productionKg} kg`,
    createdBy: input.createdBy,
  });
  journalDraft(db, date, `Power ${op.number} — ${units} unit ₹${cost}`,
    [L(accId(db, "5005"), cost, 0, "Power & Fuel"),
     L(accId(db, "1002"), 0, cost, "Bank")], "PowerEntry", op.number);
  return { op, units, unitPerKg: r3(units / input.productionKg) };
}
export function powerReport(db: DB) {
  const rows = opsOf(db, "PowerEntry").map((o) => ({
    number: o.number, date: o.date, units: o.qty, productionKg: o.qty2,
    cost: o.amount, batchNumber: o.batchNumber ?? "-",
    unitPerKg: o.qty2 > 0 ? r3(o.qty / o.qty2) : 0,
    costPerPiece: dnum(o.data.pieces) > 0 ? r2(o.amount / dnum(o.data.pieces)) : 0,
  }));
  const units = rows.reduce((s, r) => s + r.units, 0);
  const kg = rows.reduce((s, r) => s + r.productionKg, 0);
  return {
    rows, totalUnits: r3(units), totalKg: r3(kg),
    totalCost: r2(rows.reduce((s, r) => s + r.cost, 0)),
    unitPerKg: kg > 0 ? r3(units / kg) : 0,
  };
}

/* ============ 7. Piece-Rate Mahine ka Hisaab ============ */

export function pieceRateMonthly(db: DB, month: string) {
  const entries = (db.floorEntries ?? []).filter((e) => monthOf(e.date) === month);
  const m = new Map<string, {
    operator: string; goodQty: number; rejectQty: number;
    amount: number; advance: number; days: Set<string>;
  }>();
  for (const e of entries) {
    const g = m.get(e.operator) ?? {
      operator: e.operator, goodQty: 0, rejectQty: 0, amount: 0, advance: 0, days: new Set(),
    };
    g.goodQty += e.goodQty; g.rejectQty += e.rejectQty;
    g.amount = r2(g.amount + e.goodQty * (e.pieceRate || 0)); // sirf QC pass par
    g.advance = r2(g.advance + (e.advance || 0));
    g.days.add(e.date);
    m.set(e.operator, g);
  }
  const rows = [...m.values()].map((g) => ({
    operator: g.operator, goodQty: g.goodQty, rejectQty: g.rejectQty,
    amount: g.amount, advance: g.advance,
    payable: r2(g.amount - g.advance), days: g.days.size,
  })).sort((a, b) => b.payable - a.payable);
  return {
    month, rows,
    totalPayable: r2(rows.reduce((s, r) => s + r.payable, 0)),
    totalAmount: r2(rows.reduce((s, r) => s + r.amount, 0)),
  };
}
/** Mahine ka wages draft — Manager approve kare, phir payment. */
export function pieceRateWagesDraft(db: DB, month: string, createdBy?: string) {
  const report = pieceRateMonthly(db, month);
  if (report.totalAmount <= 0) return { error: `No piece-rate entry for ${month}.` };
  const existing = opsOf(db, "PieceRatePayment").find((o) => dstr(o.data.month) === month);
  if (existing) return { error: `A wages draft for ${month} already exists (${existing.number}).` };
  const date = todayISO();
  const op = addOp(db, {
    prefix: "WAGE", kind: "PieceRatePayment", date, status: "Draft",
    qty: report.rows.reduce((s, r) => s + r.goodQty, 0), qty2: 0, weightKg: 0,
    amount: report.totalPayable, rate: 0,
    data: { month, rows: report.rows },
    note: `Piece-rate wages ${month} — payable ₹${report.totalPayable}`,
    createdBy,
  });
  journalDraft(db, date, `Piece-rate wages ${month} — total ₹${report.totalAmount}, ₹${report.totalPayable} after advance deduction`,
    [L(accId(db, "5004"), report.totalAmount, 0, "Wages"),
     L(accId(db, "2301"), 0, report.totalPayable, "Wages payable"),
     ...(report.totalAmount > report.totalPayable
       ? [L(accId(db, "1001"), 0, r2(report.totalAmount - report.totalPayable), "Advance adjust")]
       : [])],
    "PieceRateWages", op.number);
  return { op, report };
}

/* ============ 8. Scrap Sale Hisaab ============ */

export function recordScrapSale(db: DB, input: {
  date?: string; scrapItemId: string; customerId: string; qtyKg: number;
  ratePerKg: number; gstRate?: number; vehicle?: string; createdBy?: string;
}): { op: ForgingOp; invoice?: Voucher } | { error: string } {
  const scrap = itemOf(db, input.scrapItemId);
  const customer = db.customers.find((c) => c.id === input.customerId);
  if (!scrap) return { error: "Scrap item not found." };
  if (!customer) return { error: "Customer/party not found." };
  if (!(input.qtyKg > 0)) return { error: "Enter scrap qty (kg)." };
  const available = itemStockOf(db, scrap.id);
  if (available < input.qtyKg)
    return { error: `Scrap stock is insufficient: ${input.qtyKg} kg required, ${available} kg available.` };
  const date = input.date ?? todayISO();
  const op = addOp(db, {
    prefix: "SSALE", kind: "ScrapSale", date, itemId: scrap.id,
    customerId: customer.id, qty: input.qtyKg, qty2: 0, weightKg: input.qtyKg,
    amount: r2(input.qtyKg * input.ratePerKg), rate: input.ratePerKg,
    data: { vehicle: input.vehicle ?? "" },
    note: `Scrap sale ${input.qtyKg} kg @ ₹${input.ratePerKg} — ${customer.name}`,
    createdBy: input.createdBy,
  });
  ledger(db, date, scrap.id, op.number, "Scrap Sale", 0, input.qtyKg,
    `${op.number} scrap bika — ${customer.name}`);
  ensureChart(db);
  const party = ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst);
  const firmState = db.firms?.find((f) => f.isDefault)?.stateCode || "03";
  const g = gstSplit(op.amount, input.gstRate ?? scrap.gstRate ?? 18,
    isInterState(customer.gst, firmState));
  const lines: VoucherLine[] = [
    L(party.id, Math.round(g.total), 0, `Scrap sale ${op.number}`),
    L(accId(db, "4003"), 0, g.taxable, "Scrap Sales"),
  ];
  if (g.cgst) lines.push(L(accId(db, "2101"), 0, g.cgst));
  if (g.sgst) lines.push(L(accId(db, "2102"), 0, g.sgst));
  if (g.igst) lines.push(L(accId(db, "2103"), 0, g.igst));
  const roundOff = r2(Math.round(g.total) - g.total);
  if (roundOff > 0) lines.push(L(accId(db, "6008"), 0, roundOff, "Round off"));
  if (roundOff < 0) lines.push(L(accId(db, "6008"), -roundOff, 0, "Round off"));
  const invoice: Voucher = {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Sales Invoice"),
    type: "Sales Invoice", date, partyAccountId: party.id,
    narration: `${op.number} scrap sale ${input.qtyKg} kg — ${customer.name}`,
    lines, status: "Draft", source: "ScrapSale", sourceId: op.id,
  };
  if (!validateVoucher(db, invoice)) db.vouchers.unshift(invoice);
  return { op, invoice };
}
/** Scrap bana vs bika vs stock — farak bada ho to chori flag. */
export function scrapSaleReport(db: DB) {
  const sales = opsOf(db, "ScrapSale");
  const soldKg = r3(sales.reduce((s, o) => s + o.qty, 0));
  const income = r2(sales.reduce((s, o) => s + o.amount, 0));
  const generatedKg = r3((db.forgingBatches ?? []).reduce((s, b) => s + b.scrapKg + b.dustKg, 0)
    + opsOf(db, "BilletCutting").reduce((s, o) =>
      s + dnum(o.data.remnantKg) + dnum(o.data.cuttingLossKg), 0));
  const scrapItems = db.items.filter((i) => i.forgingKind === "Scrap" || i.forgingKind === "Iron Dust");
  const stockKg = r3(scrapItems.reduce((s, i) => s + itemStockOf(db, i.id), 0));
  const unexplainedKg = r3(generatedKg - soldKg);
  return {
    sales, soldKg, income, generatedKg, stockKg,
    scrapPctOfProduction: (db.forgingBatches ?? []).length
      ? r2(generatedKg / Math.max(1, (db.forgingBatches ?? [])
        .reduce((s, b) => s + b.issueKg, 0)) * 100) : 0,
    // Bana hua scrap ya to bika ya stock mein — stock se zyada farak flag.
    theftFlag: unexplainedKg > stockKg + 50
      ? `Scrap account has a difference of ${r3(unexplainedKg - stockKg)} kg — please check`
      : "",
  };
}

/* ============ 10. Hammer/Press Downtime ============ */

export function downtimeReport(db: DB) {
  const m = new Map<string, {
    machine: string; target: number; good: number; reject: number;
    downtimeMins: number; reasons: Map<string, number>; entries: number;
  }>();
  for (const e of db.floorEntries ?? []) {
    const g = m.get(e.machine) ?? {
      machine: e.machine, target: 0, good: 0, reject: 0,
      downtimeMins: 0, reasons: new Map(), entries: 0,
    };
    g.target += e.targetQty; g.good += e.goodQty; g.reject += e.rejectQty;
    g.downtimeMins += e.downtimeMins; g.entries++;
    if (e.downtimeReason)
      g.reasons.set(e.downtimeReason, (g.reasons.get(e.downtimeReason) ?? 0) + e.downtimeMins);
    m.set(e.machine, g);
  }
  return [...m.values()].map((g) => ({
    machine: g.machine, targetQty: g.target, goodQty: g.good, rejectQty: g.reject,
    achievementPct: g.target > 0 ? r2(g.good / g.target * 100) : 0,
    downtimeMins: g.downtimeMins,
    downtimeHours: r2(g.downtimeMins / 60),
    topReason: [...g.reasons.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "-",
    entries: g.entries,
  })).sort((a, b) => b.downtimeMins - a.downtimeMins);
}

/* ============ 12. Job-Work Heat Treatment + ITC-04 ============ */

export function recordHeatTreatment(db: DB, input: {
  date?: string; partyName: string; itemId: string; qty: number; weightKg: number;
  process: string; ratePerKg: number; expectedReturnDate: string;
  heatNumber?: string; jobCard?: string; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!input.partyName?.trim()) return { error: "Enter the heat treatment party name." };
  if (!itemOf(db, input.itemId)) return { error: "Item not found." };
  if (!(input.qty > 0) || !(input.weightKg > 0)) return { error: "Enter both qty and weight." };
  const date = input.date ?? todayISO();
  const charges = r2(input.weightKg * input.ratePerKg);
  if (!input.jobCard) {
    const outside = opsOf(db, "HeatTreatment").filter((o) => o.itemId === input.itemId && !o.batchNumber)
      .reduce((s, o) => s + o.qty - dnum(o.data.returnedQty), 0);
    const free = r3(itemStockOf(db, input.itemId) - outside);
    if (input.qty > free) return { error: `Only ${Math.max(0, free)} pieces are in the factory, ${input.qty} cannot be sent.` };
  }
  const op = addOp(db, {
    prefix: "HT", kind: "HeatTreatment", date, status: "Sent",
    itemId: input.itemId, heatNumber: input.heatNumber?.trim().toUpperCase(), batchNumber: input.jobCard,
    qty: input.qty, qty2: 0, weightKg: input.weightKg,
    amount: charges, rate: input.ratePerKg,
    data: {
      partyName: input.partyName.trim(), process: input.process,
      expectedReturnDate: input.expectedReturnDate, returnedQty: 0,
      returnedWeightKg: 0, rejectedQty: 0,
    },
    note: `${input.process} — ${input.qty} pc / ${input.weightKg} kg to ${input.partyName}`,
    createdBy: input.createdBy,
  });
  heatTreatmentDraft(db, op);
  return { op };
}
const heatTreatmentDraft = (db: DB, op: ForgingOp) => {
  ensureChart(db);
  return journalDraft(db, op.date, `Heat treatment charges accrual ${op.number} — ${dstr(op.data.partyName)}`,
    [L(accId(db, "5003"), op.amount, 0, "Job-work charges"),
     L(accId(db, "2401"), 0, op.amount, "Job-work payable")],
    "HeatTreatment", op.number);
};
/** Store Keeper ke bheje maal par usi party ka pichhla rate server lagata hai. */
export function priceMaskedHeatTreatment(prev: DB, next: DB) {
  const known = new Set((prev.forgingOps ?? []).map((o) => o.id));
  for (const op of opsOf(next, "HeatTreatment")) {
    if (known.has(op.id) || op.rate) continue;
    const last = opsOf(prev, "HeatTreatment").find((o) => o.rate > 0 &&
      dstr(o.data.partyName).toLowerCase() === dstr(op.data.partyName).toLowerCase());
    if (last) setHeatTreatmentRate(next, op, last.rate);
  }
}
/** Store Keeper rate nahi jaanta: maal wapas aate waqt Manager rate bhar de. */
export function setHeatTreatmentRate(db: DB, op: ForgingOp, ratePerKg: number) {
  op.rate = ratePerKg; op.amount = r2(op.weightKg * ratePerKg);
  heatTreatmentDraft(db, op);
}
export function returnHeatTreatment(db: DB, input: {
  opId: string; returnedQty: number; returnedWeightKg: number; rejectedQty?: number;
}): { op: ForgingOp } | { error: string } {
  const op = opsOf(db, "HeatTreatment").find((o) => o.id === input.opId);
  if (!op) return { error: "Heat treatment challan not found." };
  const already = dnum(op.data.returnedQty);
  if (already + input.returnedQty > op.qty)
    return { error: `${op.qty} was sent, so ${already + input.returnedQty} cannot be returned.` };
  op.data = {
    ...op.data,
    returnedQty: already + input.returnedQty,
    returnedWeightKg: r3(dnum(op.data.returnedWeightKg) + input.returnedWeightKg),
    rejectedQty: dnum(op.data.rejectedQty) + (input.rejectedQty ?? 0),
  };
  op.status = already + input.returnedQty >= op.qty ? "Closed" : "Partially Returned";
  op.qty2 = already + input.returnedQty;
  return { op };
}
/** ITC-04 data: job-work bheja/wapas, party-wise, period ke hisaab se. */
export function itc04Report(db: DB, period?: string) {
  const rows = opsOf(db, "HeatTreatment")
    .filter((o) => !period || monthOf(o.date) === period)
    .map((o) => ({
      challan: o.number, date: o.date, party: dstr(o.data.partyName),
      process: dstr(o.data.process), itemId: o.itemId,
      itemName: itemOf(db, o.itemId)?.name ?? "-",
      sentQty: o.qty, sentWeightKg: o.weightKg,
      returnedQty: dnum(o.data.returnedQty),
      pendingQty: o.qty - dnum(o.data.returnedQty),
      expectedReturnDate: dstr(o.data.expectedReturnDate),
      overdueDays: o.status !== "Closed" && dstr(o.data.expectedReturnDate)
        ? Math.max(0, Math.floor((Date.parse(todayISO()) -
          Date.parse(dstr(o.data.expectedReturnDate))) / 86400000)) : 0,
      charges: o.amount,
    }));
  // Aam job-work challan bhi ITC-04 mein aata hai.
  const challanRows = db.challans
    .filter((c) => c.purpose === "Job Work" && (!period || monthOf(c.date) === period))
    .map((c) => ({
      challan: c.number, date: c.date, party: c.partyName, process: "Job Work",
      itemId: c.lines[0]?.itemId, itemName: itemOf(db, c.lines[0]?.itemId)?.name ?? "-",
      sentQty: c.lines.reduce((s, l) => s + l.qty, 0), sentWeightKg: 0,
      returnedQty: c.lines.reduce((s, l) => s + l.returnedQty, 0),
      pendingQty: c.lines.reduce((s, l) => s + l.qty - l.returnedQty - l.scrappedQty, 0),
      expectedReturnDate: c.expectedReturnDate, overdueDays: 0,
      charges: c.machiningBillAmount ?? 0,
    }));
  const all = [...rows, ...challanRows];
  return {
    period: period ?? "All periods", rows: all,
    totalPendingQty: all.reduce((s, r) => s + r.pendingQty, 0),
    totalCharges: r2(all.reduce((s, r) => s + r.charges, 0)),
  };
}

/* ============ 13. Hardness / QC Certificate ============ */

export function recordHardnessTest(db: DB, input: {
  date?: string; itemId: string; batchNumber?: string; heatNumber?: string;
  reading: number; unit: "HRC" | "BHN"; minLimit: number; maxLimit: number;
  mpiResult?: "Pass" | "Fail" | "Not Done"; testedBy?: string; createdBy?: string;
}): { op: ForgingOp; pass: boolean } | { error: string } {
  if (!itemOf(db, input.itemId)) return { error: "Item not found." };
  if (!(input.reading > 0) || !(input.maxLimit > input.minLimit))
    return { error: "Enter a valid hardness reading and limits." };
  const pass = input.reading >= input.minLimit && input.reading <= input.maxLimit
    && input.mpiResult !== "Fail";
  const op = addOp(db, {
    prefix: "QC", kind: "HardnessTest", date: input.date ?? todayISO(),
    status: pass ? "Pass" : "Fail", itemId: input.itemId,
    batchNumber: input.batchNumber, heatNumber: input.heatNumber?.trim().toUpperCase(),
    qty: input.reading, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: {
      unit: input.unit, minLimit: input.minLimit, maxLimit: input.maxLimit,
      mpiResult: input.mpiResult ?? "Not Done", testedBy: input.testedBy ?? "",
    },
    note: `Hardness ${input.reading} ${input.unit} (limit ${input.minLimit}-${input.maxLimit}) — ${pass ? "PASS" : "FAIL"}`,
    createdBy: input.createdBy,
  });
  return { op, pass };
}
export function hardnessReport(db: DB) {
  const tests = opsOf(db, "HardnessTest");
  const pass = tests.filter((t) => t.status === "Pass").length;
  return {
    tests, total: tests.length, pass, fail: tests.length - pass,
    passPct: tests.length ? r2(pass / tests.length * 100) : 0,
  };
}
/** Fail lot dispatch block: batch/heat ka aakhri test fail ho to roko. */
export function dispatchHardnessBlock(db: DB, batchNumber?: string, heatNumber?: string) {
  const failed = lotFail(db, batchNumber) ?? heatOnlyFail(db, heatNumber);
  return failed
    ? `Hardness FAIL (${failed.number}: ${failed.note}) — this lot cannot be dispatched, clear quality first.`
    : "";
}
export function hardnessCertificate(db: DB, opId: string) {
  const t = opsOf(db, "HardnessTest").find((o) => o.id === opId);
  if (!t) return null;
  const item = itemOf(db, t.itemId);
  return {
    certificateNumber: t.number, date: t.date,
    itemCode: item?.code ?? "-", itemName: item?.name ?? "-",
    batchNumber: t.batchNumber ?? "-", heatNumber: t.heatNumber ?? "-",
    reading: t.qty, unit: dstr(t.data.unit),
    limit: `${dnum(t.data.minLimit)} - ${dnum(t.data.maxLimit)} ${dstr(t.data.unit)}`,
    mpiResult: dstr(t.data.mpiResult), result: t.status,
    testedBy: dstr(t.data.testedBy),
  };
}

/* ============ 14. Customer-wise Grade Rate ============ */

export function setCustomerGradeRate(db: DB, input: {
  customerId: string; itemId: string; gradeId: string; rate: number; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!db.customers.some((c) => c.id === input.customerId)) return { error: "Customer not found." };
  if (!itemOf(db, input.itemId)) return { error: "Item not found." };
  if (!(input.rate > 0)) return { error: "Enter the rate." };
  const existing = opsOf(db, "CustomerGradeRate").find((o) =>
    o.customerId === input.customerId && o.itemId === input.itemId && o.gradeId === input.gradeId);
  if (existing) {
    existing.data = { ...existing.data, previousRate: existing.rate, changedAt: todayISO() };
    existing.rate = r2(input.rate);
    existing.amount = r2(input.rate);
    return { op: existing };
  }
  const op = addOp(db, {
    prefix: "CRATE", kind: "CustomerGradeRate", date: todayISO(),
    customerId: input.customerId, itemId: input.itemId, gradeId: input.gradeId,
    qty: 0, qty2: 0, weightKg: 0, amount: r2(input.rate), rate: r2(input.rate),
    data: {}, note: "Customer grade rate", createdBy: input.createdBy,
  });
  return { op };
}
export function customerGradeRate(db: DB, customerId: string, itemId: string, gradeId: string) {
  const op = opsOf(db, "CustomerGradeRate").find((o) =>
    o.customerId === customerId && o.itemId === itemId && o.gradeId === gradeId);
  if (op) return op.rate;
  const grade = (db.grades ?? []).find((g) => g.id === gradeId);
  return grade?.saleRate ?? 0;
}

/* ============ 15. Maintenance Schedule ============ */

export function addMaintenance(db: DB, input: {
  machine: string; task: string; dueDate: string; dueShots?: number;
  estimatedCost?: number; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!input.machine?.trim() || !input.task?.trim() || !input.dueDate)
    return { error: "Machine, task and due date are compulsory." };
  const op = addOp(db, {
    prefix: "MAINT", kind: "Maintenance", date: todayISO(), status: "Due",
    machine: input.machine.trim(), qty: input.dueShots ?? 0, qty2: 0, weightKg: 0,
    amount: r2(input.estimatedCost ?? 0), rate: 0,
    data: { task: input.task.trim(), dueDate: input.dueDate },
    note: `${input.machine} — ${input.task}, due ${input.dueDate}`,
    createdBy: input.createdBy,
  });
  return { op };
}
export function completeMaintenance(db: DB, input: {
  opId: string; cost: number; downtimeHours?: number; nextDueDate?: string;
}): { op: ForgingOp } | { error: string } {
  const op = opsOf(db, "Maintenance").find((o) => o.id === input.opId);
  if (!op) return { error: "Maintenance record not found." };
  if (op.status === "Done") return { error: "This maintenance is already done." };
  op.status = "Done";
  op.amount = r2(input.cost);
  op.data = {
    ...op.data, completedAt: todayISO(),
    downtimeHours: input.downtimeHours ?? 0,
  };
  if (input.cost > 0) journalDraft(db, todayISO(),
    `Maintenance ${op.number} — ${op.machine} ${dstr(op.data.task)}`,
    [L(accId(db, "6006"), input.cost, 0, "Repairs & Maintenance"),
     L(accId(db, "1002"), 0, input.cost, "Bank")], "Maintenance", op.number);
  if (input.nextDueDate)
    addMaintenance(db, {
      machine: op.machine ?? "", task: dstr(op.data.task),
      dueDate: input.nextDueDate, dueShots: op.qty,
    });
  return { op };
}
export function maintenanceAlerts(db: DB, today = todayISO()) {
  return opsOf(db, "Maintenance")
    .filter((o) => o.status !== "Done")
    .map((o) => ({
      op: o, dueDate: dstr(o.data.dueDate),
      daysLeft: Math.floor((Date.parse(dstr(o.data.dueDate)) - Date.parse(today)) / 86400000),
    }))
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ============ 16. Weighbridge Slip ============ */

export function recordWeighbridge(db: DB, input: {
  date?: string; vehicle: string; grossKg: number; tareKg: number;
  invoiceWeightKg: number; partyName?: string; docNumber?: string;
  tolerancePct?: number; createdBy?: string;
}): { op: ForgingOp; netKg: number; differenceKg: number; flag: string } | { error: string } {
  if (!input.vehicle?.trim()) return { error: "Enter the vehicle number." };
  if (!(input.grossKg > input.tareKg)) return { error: "Gross weight must be greater than tare weight." };
  const netKg = r3(input.grossKg - input.tareKg);
  const differenceKg = r3(netKg - input.invoiceWeightKg);
  const diffPct = input.invoiceWeightKg > 0
    ? r2(Math.abs(differenceKg) / input.invoiceWeightKg * 100) : 0;
  const flag = diffPct > (input.tolerancePct ?? 0.5)
    ? `Weight difference ${differenceKg} kg (${diffPct}%) — does not match the bill, check the debit/credit note`
    : "";
  const op = addOp(db, {
    prefix: "WB", kind: "Weighbridge", date: input.date ?? todayISO(),
    status: flag ? "Mismatch" : "Matched",
    qty: input.grossKg, qty2: input.tareKg, weightKg: netKg,
    amount: 0, rate: 0,
    data: {
      vehicle: input.vehicle.trim().toUpperCase(), partyName: input.partyName ?? "",
      invoiceWeightKg: input.invoiceWeightKg, differenceKg, diffPct,
      docNumber: input.docNumber ?? "",
    },
    note: `${input.vehicle} net ${netKg} kg, bill ${input.invoiceWeightKg} kg, difference ${differenceKg} kg`,
    createdBy: input.createdBy,
  });
  return { op, netKg, differenceKg, flag };
}

/* ============ 17. Transporter / Freight Hisaab ============ */

export function recordFreight(db: DB, input: {
  date?: string; transporter: string; dispatchNumber?: string;
  weightKg: number; freightAmount: number; tdsRate?: number;
  paidBy: "Us" | "Customer"; createdBy?: string;
}): { op: ForgingOp; tds: number; payable: number; perKg: number } | { error: string } {
  if (!input.transporter?.trim()) return { error: "Enter the transporter name." };
  if (!(input.freightAmount > 0)) return { error: "Enter the freight amount." };
  const date = input.date ?? todayISO();
  const tds = r2(input.freightAmount * (input.tdsRate ?? 0) / 100);
  const payable = r2(input.freightAmount - tds);
  const op = addOp(db, {
    prefix: "FRT", kind: "Freight", date, status: "Payable",
    batchNumber: input.dispatchNumber, qty: 0, qty2: 0,
    weightKg: input.weightKg, amount: r2(input.freightAmount), rate: 0,
    data: {
      transporter: input.transporter.trim(), tdsRate: input.tdsRate ?? 0,
      tds, payable, paidBy: input.paidBy,
    },
    note: `Freight ${input.transporter} ₹${input.freightAmount} (${input.paidBy === "Us" ? "paid by us" : "paid by customer"})`,
    createdBy: input.createdBy,
  });
  if (input.paidBy === "Us") journalDraft(db, date,
    `Freight ${op.number} — ${input.transporter}`,
    [L(accId(db, "6003"), input.freightAmount, 0, "Transport & Delivery"),
     ...(tds > 0 ? [L(accId(db, "2201"), 0, tds, "TDS payable")] : []),
     L(accId(db, "2601"), 0, payable, "Freight payable")],
    "Freight", op.number);
  return {
    op, tds, payable,
    perKg: input.weightKg > 0 ? r2(input.freightAmount / input.weightKg) : 0,
  };
}
export function freightReport(db: DB) {
  const rows = opsOf(db, "Freight");
  const byTransporter = new Map<string, { amount: number; payable: number; trips: number }>();
  for (const o of rows) {
    const name = dstr(o.data.transporter);
    const g = byTransporter.get(name) ?? { amount: 0, payable: 0, trips: 0 };
    g.amount = r2(g.amount + o.amount);
    g.payable = r2(g.payable + (o.status === "Payable" ? dnum(o.data.payable) : 0));
    g.trips++;
    byTransporter.set(name, g);
  }
  return {
    rows,
    totalFreight: r2(rows.reduce((s, o) => s + o.amount, 0)),
    totalPayable: r2(rows.filter((o) => o.status === "Payable")
      .reduce((s, o) => s + dnum(o.data.payable), 0)),
    byTransporter: [...byTransporter.entries()].map(([transporter, g]) => ({ transporter, ...g })),
  };
}

/* ============ 18. Tool Room ============ */

export function addTool(db: DB, input: {
  code: string; name: string; rackLocation: string; lifeCount?: number;
  calibrationDue?: string; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!input.code?.trim() || !input.name?.trim()) return { error: "Enter the tool code and name." };
  if (opsOf(db, "Tool").some((o) => dstr(o.data.code).toUpperCase() === input.code.trim().toUpperCase()))
    return { error: `Tool ${input.code} already exists.` };
  const op = addOp(db, {
    prefix: "TOOL", kind: "Tool", date: todayISO(), status: "In Store",
    qty: input.lifeCount ?? 0, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: {
      code: input.code.trim().toUpperCase(), name: input.name.trim(),
      rackLocation: input.rackLocation, calibrationDue: input.calibrationDue ?? "",
      issuedTo: "",
    },
    note: `Tool ${input.code} — ${input.rackLocation}`,
    createdBy: input.createdBy,
  });
  return { op };
}
export function issueTool(db: DB, toolCode: string, issuedTo: string, createdBy?: string) {
  const tool = opsOf(db, "Tool").find((o) =>
    dstr(o.data.code) === toolCode.trim().toUpperCase());
  if (!tool) return { error: "Tool not found." };
  if (tool.status === "Issued")
    return { error: `Tool is already with ${dstr(tool.data.issuedTo)}.` };
  if (!issuedTo?.trim()) return { error: "Enter the name of the person it is issued to." };
  tool.status = "Issued";
  tool.data = { ...tool.data, issuedTo: issuedTo.trim(), issuedAt: todayISO() };
  const op = addOp(db, {
    prefix: "TISS", kind: "ToolIssue", date: todayISO(), status: "Issued",
    qty: 0, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: { toolCode: dstr(tool.data.code), issuedTo: issuedTo.trim() },
    note: `Tool ${toolCode} → ${issuedTo}`, createdBy,
  });
  return { op, tool };
}
export function returnTool(db: DB, toolCode: string) {
  const tool = opsOf(db, "Tool").find((o) =>
    dstr(o.data.code) === toolCode.trim().toUpperCase());
  if (!tool) return { error: "Tool not found." };
  if (tool.status !== "Issued") return { error: "Tool is not issued." };
  tool.status = "In Store";
  tool.qty2 += 1; // use count — life hisaab
  tool.data = { ...tool.data, issuedTo: "", returnedAt: todayISO() };
  return { tool };
}
export function toolRoomReport(db: DB, today = todayISO()) {
  const tools = opsOf(db, "Tool");
  return {
    tools,
    issued: tools.filter((t) => t.status === "Issued"),
    calibrationDue: tools.filter((t) => dstr(t.data.calibrationDue) &&
      dstr(t.data.calibrationDue) <= today),
  };
}

/* ============ 19. Energy Audit ============ */

export function energyAudit(db: DB) {
  const months = new Map<string, { fuelCost: number; powerCost: number; kg: number }>();
  const add = (date: string, fuel: number, power: number, kg: number) => {
    const m = monthOf(date);
    const g = months.get(m) ?? { fuelCost: 0, powerCost: 0, kg: 0 };
    g.fuelCost = r2(g.fuelCost + fuel);
    g.powerCost = r2(g.powerCost + power);
    g.kg = r3(g.kg + kg);
    months.set(m, g);
  };
  for (const o of opsOf(db, "FuelEntry")) add(o.date, o.amount, 0, o.qty2);
  for (const o of opsOf(db, "PowerEntry")) add(o.date, 0, o.amount, 0);
  const rows = [...months.entries()].sort().map(([month, g], i, arr) => {
    const total = r2(g.fuelCost + g.powerCost);
    const perKg = g.kg > 0 ? r2(total / g.kg) : 0;
    const prev = i > 0 ? arr[i - 1][1] : null;
    const prevPerKg = prev && prev.kg > 0
      ? r2((prev.fuelCost + prev.powerCost) / prev.kg) : 0;
    return {
      month, ...g, totalEnergyCost: total, energyCostPerKg: perKg,
      changePct: prevPerKg > 0 ? r2((perKg - prevPerKg) / prevPerKg * 100) : 0,
    };
  });
  const batchCosts = new Map<string, number>();
  for (const o of [...opsOf(db, "FuelEntry"), ...opsOf(db, "PowerEntry")])
    if (o.batchNumber)
      batchCosts.set(o.batchNumber, r2((batchCosts.get(o.batchNumber) ?? 0) + o.amount));
  const costliestBatch = [...batchCosts.entries()].sort((a, b) => b[1] - a[1])[0];
  return { rows, costliestBatch: costliestBatch
    ? { batchNumber: costliestBatch[0], energyCost: costliestBatch[1] } : null };
}

/* ============ 20. Export Packing ============ */

export function exportPackingCalc(input: {
  pieces: number; piecesPerBox: number; boxesPerPallet: number;
  netWeightPerPieceKg: number; boxTareKg: number; palletTareKg: number;
}) {
  const boxes = Math.ceil(input.pieces / input.piecesPerBox);
  const pallets = Math.ceil(boxes / input.boxesPerPallet);
  const netKg = r3(input.pieces * input.netWeightPerPieceKg);
  const tareKg = r3(boxes * input.boxTareKg + pallets * input.palletTareKg);
  return { boxes, pallets, netKg, tareKg, grossKg: r3(netKg + tareKg) };
}
export function recordExportPacking(db: DB, input: {
  date?: string; itemId: string; customerId?: string; pieces: number;
  piecesPerBox: number; boxesPerPallet: number; netWeightPerPieceKg: number;
  boxTareKg: number; palletTareKg: number; fumigation?: boolean; createdBy?: string;
}): { op: ForgingOp; calc: ReturnType<typeof exportPackingCalc> } | { error: string } {
  if (!itemOf(db, input.itemId)) return { error: "Item not found." };
  if (!(input.pieces > 0) || !(input.piecesPerBox > 0) || !(input.boxesPerPallet > 0))
    return { error: "Enter piece, box and pallet figures." };
  const calc = exportPackingCalc(input);
  const op = addOp(db, {
    prefix: "EXP", kind: "ExportPacking", date: input.date ?? todayISO(),
    itemId: input.itemId, customerId: input.customerId,
    qty: input.pieces, qty2: calc.boxes, weightKg: calc.grossKg,
    amount: 0, rate: 0,
    data: { ...calc, piecesPerBox: input.piecesPerBox,
      boxesPerPallet: input.boxesPerPallet, fumigation: !!input.fumigation },
    note: `Export packing ${input.pieces} pc — ${calc.boxes} box, ${calc.pallets} pallet, gross ${calc.grossKg} kg`,
    createdBy: input.createdBy,
  });
  return { op, calc };
}
export const packingList = (db: DB, opId: string) => {
  const o = opsOf(db, "ExportPacking").find((x) => x.id === opId);
  if (!o) return null;
  const item = itemOf(db, o.itemId);
  return {
    number: o.number, date: o.date, itemCode: item?.code ?? "-",
    itemName: item?.name ?? "-", pieces: o.qty,
    boxes: dnum(o.data.boxes), pallets: dnum(o.data.pallets),
    netKg: dnum(o.data.netKg), tareKg: dnum(o.data.tareKg),
    grossKg: dnum(o.data.grossKg), fumigation: o.data.fumigation === true,
  };
};

/* ============ 21. PPAP Documents ============ */

export const PPAP_DOC_TYPES = [
  "Design Record", "Process Flow", "PFMEA", "Control Plan", "MSA",
  "Dimensional Report", "Material Certificate", "Hardness Certificate",
  "PSW (Part Submission Warrant)",
] as const;
export function addPpapDoc(db: DB, input: {
  itemId: string; customerId?: string; docType: string;
  status: "Pending" | "Ready" | "Submitted" | "Approved";
  expiryDate?: string; fileNote?: string; createdBy?: string;
}): { op: ForgingOp } | { error: string } {
  if (!itemOf(db, input.itemId)) return { error: "Item/part not found." };
  if (!input.docType?.trim()) return { error: "Enter the document type." };
  const existing = opsOf(db, "PpapDoc").find((o) =>
    o.itemId === input.itemId && o.customerId === input.customerId &&
    dstr(o.data.docType) === input.docType);
  if (existing) {
    existing.status = input.status;
    existing.data = { ...existing.data, expiryDate: input.expiryDate ?? dstr(existing.data.expiryDate),
      fileNote: input.fileNote ?? dstr(existing.data.fileNote) };
    return { op: existing };
  }
  const op = addOp(db, {
    prefix: "PPAP", kind: "PpapDoc", date: todayISO(), status: input.status,
    itemId: input.itemId, customerId: input.customerId,
    qty: 0, qty2: 0, weightKg: 0, amount: 0, rate: 0,
    data: { docType: input.docType, expiryDate: input.expiryDate ?? "",
      fileNote: input.fileNote ?? "" },
    note: `PPAP ${input.docType} — ${input.status}`, createdBy: input.createdBy,
  });
  return { op };
}
export function ppapChecklist(db: DB, itemId: string, customerId?: string, today = todayISO()) {
  const docs = opsOf(db, "PpapDoc").filter((o) =>
    o.itemId === itemId && (!customerId || o.customerId === customerId));
  const rows = PPAP_DOC_TYPES.map((docType) => {
    const doc = docs.find((d) => dstr(d.data.docType) === docType);
    const expiry = doc ? dstr(doc.data.expiryDate) : "";
    return {
      docType, status: doc?.status ?? "Pending",
      expiryDate: expiry, expired: !!expiry && expiry < today,
      fileNote: doc ? dstr(doc.data.fileNote) : "",
    };
  });
  const ready = rows.filter((r) => ["Ready", "Submitted", "Approved"].includes(r.status)).length;
  return {
    rows, ready, total: rows.length,
    completePct: r2(ready / rows.length * 100),
    expiredCount: rows.filter((r) => r.expired).length,
  };
}

/* ============ 9. Asal Piece Cost (sab ko jodne wala) ============ */

/**
 * Ek piece ki asal lagat: loha + burning + fuel + power + die +
 * mazdoori + packing − scrap/dust value, achhe (A grade) piece par.
 * Customer grade rate se margin laal/hara.
 */
export function pieceCost(db: DB, batchNumber: string, customerId?: string) {
  ensureForgingOps(db);
  const batch = (db.forgingBatches ?? []).find((b) => b.number === batchNumber);
  if (!batch) return null;
  const goodGradeIds = new Set((db.grades ?? []).filter((g) => !g.isRejection).map((g) => g.id));
  const goodPieces = batch.outputs.filter((o) => goodGradeIds.has(o.gradeId))
    .reduce((s, o) => s + o.qty, 0);
  const totalPieces = batch.outputs.reduce((s, o) => s + o.qty, 0);
  const pieces = goodPieces > 0 ? goodPieces : totalPieces;
  const rawCost = r2(batch.issueKg * batch.rawRatePerKg);
  const scrapValue = r2(batch.scrapKg * batch.scrapRatePerKg +
    batch.dustKg * batch.dustRatePerKg);
  const fuelCost = r2(opsOf(db, "FuelEntry")
    .filter((o) => o.batchNumber === batchNumber)
    .reduce((s, o) => s + o.amount, 0));
  const powerCost = r2(opsOf(db, "PowerEntry")
    .filter((o) => o.batchNumber === batchNumber)
    .reduce((s, o) => s + o.amount, 0));
  const die = batch.dieId ? dieStatus(db, batch.dieId) : null;
  const dieCost = die ? r2(die.plannedCostPerPiece * totalPieces) : 0;
  const wages = r2((db.floorEntries ?? [])
    .filter((e) => e.date === batch.date &&
      (!batch.machine || e.machine === batch.machine))
    .reduce((s, e) => s + e.goodQty * (e.pieceRate || 0), 0));
  const packingCost = batch.packingCost;
  // Raw cost mein burning loss pehle se hai (issue kg pura gaya) —
  // alag se nahi jodte, warna double count. Burning ₹ alag dikhate hain.
  const burningValue = r2(batch.burningLossKg * batch.rawRatePerKg);
  const totalCost = r2(rawCost + fuelCost + powerCost + dieCost + wages +
    packingCost - scrapValue);
  const costPerPiece = pieces > 0 ? r2(totalCost / pieces) : 0;
  const aGrade = (db.grades ?? []).find((g) => !g.isRejection);
  const saleRate = customerId && aGrade
    ? customerGradeRate(db, customerId, batch.outputItemId, aGrade.id)
    : (aGrade?.saleRate ?? 0);
  const marginPerPiece = r2(saleRate - costPerPiece);
  return {
    batchNumber, date: batch.date, itemId: batch.outputItemId,
    itemName: itemOf(db, batch.outputItemId)?.name ?? "-",
    goodPieces, totalPieces, issueKg: batch.issueKg,
    rawCost, burningValue, fuelCost, powerCost, dieCost, wages,
    packingCost, scrapValue, totalCost, costPerPiece,
    saleRate, marginPerPiece,
    marginPct: saleRate > 0 ? r2(marginPerPiece / saleRate * 100) : 0,
    profitable: marginPerPiece >= 0,
  };
}
export const pieceCostSummary = (db: DB, customerId?: string) =>
  (db.forgingBatches ?? []).map((b) => pieceCost(db, b.number, customerId)!)
    .filter(Boolean);

/* ============ Demo seed — 21 modules jeevant ============ */

export function seedForgingModules(db: DB) {
  ensureForgingOps(db);
  if (db.forgingOps.length > 0) return;
  const batch = (db.forgingBatches ?? [])[0];
  const raw = batch ? itemOf(db, batch.rawItemId)
    : db.items.find((i) => i.category === "Raw Material" && /kg/i.test(i.unit));
  const output = batch ? itemOf(db, batch.outputItemId)
    : db.items.find((i) => i.category === "Semi-Finished");
  if (!raw || !output) return;
  const today = todayISO();
  const customer = db.customers[0];
  const scrap = db.items.find((i) => i.forgingKind === "Scrap");
  // Dual unit setup
  if (!output.secondaryUnit) output.secondaryUnit = "Kg";
  if (!output.theoreticalWeightKg && output.weightPerPieceKg)
    output.theoreticalWeightKg = r3(output.weightPerPieceKg * 0.98);
  if (!raw.secondaryUnit) raw.secondaryUnit = "Piece";
  // 1 Heat lot + batch/dispatch link
  // Heat lot ka maal stock mein aaya (demo opening) — cutting/batch isi se.
  ledger(db, today, raw.id, "OPEN-HEAT", "Opening Stock", 500, 0,
    "Heat H-2481 demo lot stock");
  recordHeatLot(db, {
    heatNumber: "H-2481", itemId: raw.id, qtyKg: 5000,
    millCertificate: "MC-2481 (demo)", grnNumber: db.grns[0]?.number,
  });
  recordHeatLot(db, { heatNumber: "H-2482", itemId: raw.id, qtyKg: 3200 });
  if (batch) {
    batch.heatNumber = "H-2481";
    batch.shift = "Day";
    batch.furnace = "Furnace-1";
  }
  if (db.dispatches[0]?.lines[0]) db.dispatches[0].lines[0].heatNumber = "H-2481";
  if (db.grns[0]?.lines[0]) {
    db.grns[0].lines[0].heatNumber = "H-2481";
    db.grns[0].lines[0].millCertificate = "MC-2481 (demo)";
  }
  // 2 Die + usage
  addDie(db, {
    code: "DIE-01", name: `${output.name} Die`, itemId: output.id,
    lifeShots: 5000, cost: 85000, currentShots: 3900,
  });
  addDie(db, {
    code: "DIE-02", name: "Trimming Die", itemId: output.id,
    lifeShots: 8000, cost: 42000, currentShots: 2100,
  });
  if (batch) {
    batch.dieId = "DIE-01";
    recordDieUsage(db, {
      dieCode: "DIE-01",
      shots: batch.outputs.reduce((s, o) => s + o.qty, 0),
      batchNumber: batch.number,
    });
  }
  // 5 Billet cutting (stock ho tabhi — seed raw stock bada rakhta hai)
  const billet = db.items.find((i) => i.category === "Semi-Finished" && i.id !== output.id) ?? output;
  try {
    recordBilletCutting(db, {
      barItemId: raw.id, billetItemId: billet.id, scrapItemId: scrap?.id,
      heatNumber: "H-2481", barLengthMm: 6000, cutLengthMm: 145, kerfMm: 3,
      barWeightKg: 118, bars: 2,
    });
  } catch { /* seed mein stock kam ho to chup */ }
  // 6 Fuel + 11 Power (batch se jude — piece cost mein aayenge)
  recordFuelEntry(db, {
    fuelType: "PNG Gas", litres: 96, ratePerLitre: 52,
    batchNumber: batch?.number, productionKg: batch?.issueKg ?? 700,
    machine: batch?.machine,
  });
  recordPowerEntry(db, {
    meterStart: 12400, meterEnd: 12586, ratePerUnit: 8.5,
    batchNumber: batch?.number, productionKg: batch?.issueKg ?? 700,
    pieces: batch?.outputs.reduce((s, o) => s + o.qty, 0) ?? 230,
    machine: batch?.machine,
  });
  // 8 Scrap sale
  if (scrap && customer && itemStockOf(db, scrap.id) > 120)
    recordScrapSale(db, {
      scrapItemId: scrap.id, customerId: customer.id, qtyKg: 120, ratePerKg: 34,
    });
  // 12 Heat treatment
  const ht = recordHeatTreatment(db, {
    partyName: "Demo Heat Treatment (Job Worker)", itemId: output.id,
    qty: 180, weightKg: 504, process: "Hardening + Tempering",
    ratePerKg: 14, expectedReturnDate: today, heatNumber: "H-2481",
  });
  if (!("error" in ht))
    returnHeatTreatment(db, { opId: ht.op.id, returnedQty: 150, returnedWeightKg: 420, rejectedQty: 4 });
  // 13 Hardness
  recordHardnessTest(db, {
    itemId: output.id, batchNumber: batch?.number, heatNumber: "H-2481",
    reading: 38, unit: "HRC", minLimit: 35, maxLimit: 42,
    mpiResult: "Pass", testedBy: "QC Demo",
  });
  recordHardnessTest(db, {
    itemId: output.id, heatNumber: "H-2482",
    reading: 31, unit: "HRC", minLimit: 35, maxLimit: 42,
    mpiResult: "Pass", testedBy: "QC Demo",
  });
  // 14 Customer grade rate
  const aGrade = (db.grades ?? []).find((g) => !g.isRejection);
  if (customer && aGrade)
    setCustomerGradeRate(db, {
      customerId: customer.id, itemId: output.id, gradeId: aGrade.id,
      rate: aGrade.saleRate || 700,
    });
  // 15 Maintenance
  addMaintenance(db, {
    machine: db.machines?.[0] ?? "Hammer-1", task: "Hammer oil + guide check",
    dueDate: today, estimatedCost: 4500,
  });
  addMaintenance(db, {
    machine: "Furnace-1", task: "Burner cleaning",
    dueDate: new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10),
    estimatedCost: 3000,
  });
  // 16 Weighbridge
  recordWeighbridge(db, {
    vehicle: "PB10-DEMO-1234", grossKg: 8420, tareKg: 3120,
    invoiceWeightKg: 5280, partyName: customer?.name,
    docNumber: db.dispatches[0]?.number,
  });
  // 17 Freight
  recordFreight(db, {
    transporter: "Demo Transport Co.", dispatchNumber: db.dispatches[0]?.number,
    weightKg: 5300, freightAmount: 9500, tdsRate: 1, paidBy: "Us",
  });
  // 18 Tool room
  addTool(db, { code: "GAUGE-01", name: "Vernier Caliper 300mm", rackLocation: "Rack A-1", calibrationDue: today });
  addTool(db, { code: "PUNCH-01", name: "Punch Set", rackLocation: "Rack B-2", lifeCount: 10000 });
  issueTool(db, "PUNCH-01", db.operators?.[0] ?? "Operator");
  // 20 Export packing
  recordExportPacking(db, {
    itemId: output.id, customerId: customer?.id, pieces: 1200,
    piecesPerBox: 50, boxesPerPallet: 12,
    netWeightPerPieceKg: output.weightPerPieceKg ?? 2.8,
    boxTareKg: 1.2, palletTareKg: 18, fumigation: true,
  });
  // 21 PPAP
  for (const docType of PPAP_DOC_TYPES.slice(0, 5))
    addPpapDoc(db, {
      itemId: output.id, customerId: customer?.id, docType, status: "Ready",
    });
  addPpapDoc(db, {
    itemId: output.id, customerId: customer?.id,
    docType: "Material Certificate", status: "Approved",
    expiryDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
  });
}
