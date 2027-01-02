import type {
  BillCorrection, DB, Dispatch, ForgingBatch, Grade, GradeStockEntry,
  Gstr2bLine, PackingRule, SalesReturn, Voucher, VoucherLine,
} from "./types.ts";
import { todayISO } from "./types.ts";
import {
  accByCode, accById, ensureChart, ensurePartyAccount, gstSplit,
  isInterState, nextVoucherNumber, r2, saleVoucherFor, validateVoucher,
} from "./accounting.ts";
import { agreedRate, dispatchBill } from "./billing.ts";
import { stampFirm } from "./firms.ts";
import { heatProblem, holdProblem } from "./lot-hold.ts";
import { dieProblem, machineProblem } from "./shop-floor.ts";
import { createDispatchInvoice } from "./sales.ts";

/**
 * Forging Pack (29 Dec 2026) — client ke confirmed points:
 * 1. Production ek entry: 700 kg issue, piece bane, scrap + iron dust
 *    byproduct apne aap stock mein, accounting journal draft auto.
 * 2. Batch output A/B/C/D/E grade mein categorize, har grade alag
 *    stock + alag rate, stock/dispatch/sale/accounting sab interconnected.
 * 3. Grade configurable (client apne end se set kare). B bika to B se,
 *    A bika to A se. Na bike to scrap transfer accounting ke saath.
 * 4. BOM auto: raw apne aap kam, scrap apne aap plus, packing apne aap kam.
 * 5. Packing rule configurable (100 piece = 1 bori example), bori kharcha
 *    accounting expense mein, counting dispatch par.
 * 6. Rejection quality-wise A/B/C, resale, sales return, scrap alag rate.
 *    Repair module nahi hai — grade-wise hi hota hai.
 * 7. Bill correction: A ki jagah B ka bill kat gaya to record adjust,
 *    audit mein purana + naya, reason compulsory, Manager-only.
 * 8. Cheque print + saare voucher print, item/account code ke saath.
 * 9. GSTR-2B file import + purchase bill match + mismatch report.
 *    Portal se auto-download GST API/GSP se hoga (custom) — sach likha hai.
 *
 * Grade stock item ledger ka partition hai: item stock kul rehta hai,
 * grade stock usi kul ko grade-wise baant-ta hai. Double count nahi.
 */

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const nextNum = (db: DB, prefix: string) => {
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`;
};
const L = (accountId: string, debit: number, credit: number, note?: string): VoucherLine =>
  ({ accountId, debit: r2(debit), credit: r2(credit), note });

/* ---------------- Grades (configurable) ---------------- */

export const DEFAULT_GRADES: Grade[] = [
  { id: "grade-a", code: "A", name: "A — First Quality", valueRate: 0, saleRate: 0 },
  { id: "grade-b", code: "B", name: "B — Rejected / Second", valueRate: 0, saleRate: 0, isRejection: true },
  { id: "grade-c", code: "C", name: "C — Third / Rejection", valueRate: 0, saleRate: 0, isRejection: true },
];
export function ensureGrades(db: DB) {
  if (!Array.isArray(db.grades)) db.grades = [];
  if (db.grades.length === 0) db.grades = DEFAULT_GRADES.map((g) => ({ ...g }));
  if (!Array.isArray(db.gradeStock)) db.gradeStock = [];
  if (!Array.isArray(db.forgingBatches)) db.forgingBatches = [];
  if (!Array.isArray(db.packingRules)) db.packingRules = [];
  if (!Array.isArray(db.billCorrections)) db.billCorrections = [];
  if (!Array.isArray(db.gstr2bLines)) db.gstr2bLines = [];
  if (!Array.isArray(db.forgingOps)) db.forgingOps = [];
}
export const gradeById = (db: DB, id?: string) =>
  (db.grades ?? []).find((g) => g.id === id && !g.deleted);
export const gradeLabel = (db: DB, id?: string) => gradeById(db, id)?.name ?? id ?? "-";

/** Nayi grade category client apne end se banaye (D, E, jitni chahiye). */
export function addGrade(db: DB, code: string, name: string,
  valueRate = 0, saleRate = 0, isRejection = false): { grade: Grade } | { error: string } {
  ensureGrades(db);
  const c = code.trim().toUpperCase();
  if (!c || !name.trim()) return { error: "Grade code and name are compulsory." };
  if (db.grades.some((g) => !g.deleted && g.code.toUpperCase() === c))
    return { error: `Grade ${c} already exists.` };
  if (valueRate < 0 || saleRate < 0) return { error: "Grade rate cannot be negative." };
  const grade: Grade = {
    id: "grade-" + uid(), code: c, name: name.trim(),
    valueRate: r2(valueRate), saleRate: r2(saleRate), isRejection,
  };
  db.grades.push(grade);
  return { grade };
}

/* ---------------- Grade stock hisaab ---------------- */

/** Value = bache piece x andar aaye maal ki ausat laagat. Bikri ka rate stock ki value nahi ghatata. */
export function gradeStockOf(db: DB, itemId: string, gradeId: string) {
  let qty = 0, weightKg = 0, inQty = 0, inValue = 0;
  for (const e of db.gradeStock ?? []) {
    if (e.itemId !== itemId || e.gradeId !== gradeId) continue;
    qty = r3(qty + e.qtyIn - e.qtyOut);
    weightKg = r3(weightKg + e.weightInKg - e.weightOutKg);
    inQty += e.qtyIn; inValue += e.qtyIn * e.valueRate;
  }
  return { qty, weightKg, value: inQty > 0 ? r2(qty * inValue / inQty) : 0 };
}
export function gradeStockSummary(db: DB) {
  ensureGrades(db);
  const rows: {
    itemId: string; itemCode: string; itemName: string; unit: string;
    gradeId: string; gradeCode: string; gradeName: string;
    qty: number; weightKg: number; value: number; isRejection: boolean;
  }[] = [];
  const keys = new Set((db.gradeStock ?? []).map((e) => e.itemId + "|" + e.gradeId));
  for (const key of keys) {
    const [itemId, gradeId] = key.split("|");
    const item = db.items.find((i) => i.id === itemId);
    const grade = gradeById(db, gradeId);
    if (!item || !grade) continue;
    const s = gradeStockOf(db, itemId, gradeId);
    if (s.qty === 0 && s.weightKg === 0) continue;
    rows.push({
      itemId, itemCode: item.code, itemName: item.name, unit: item.unit,
      gradeId, gradeCode: grade.code, gradeName: grade.name,
      qty: s.qty, weightKg: s.weightKg, value: s.value,
      isRejection: !!grade.isRejection,
    });
  }
  return rows.sort((a, b) =>
    a.itemName.localeCompare(b.itemName) || a.gradeCode.localeCompare(b.gradeCode));
}
export const itemStockOf = (db: DB, itemId: string) =>
  r3(db.ledger.filter((e) => e.itemId === itemId)
    .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0));

function pushGradeEntry(db: DB, e: Omit<GradeStockEntry, "id">) {
  db.gradeStock.push({ ...e, id: "gst-" + uid() });
}
function pushLedger(db: DB, date: string, itemId: string, docNumber: string,
  type: string, qtyIn: number, qtyOut: number, note: string, gradeId?: string) {
  db.ledger.push({
    id: "led-" + uid(), date, itemId, docNumber, type,
    qtyIn: r3(qtyIn), qtyOut: r3(qtyOut), note, gradeId,
  });
}
export function pushJournalDraft(db: DB, date: string, narration: string,
  lines: VoucherLine[], source: string, sourceId: string): Voucher | null {
  const clean = lines.filter((l) => l.debit > 0 || l.credit > 0);
  if (clean.length < 2) return null;
  const dr = r2(clean.reduce((s, l) => s + l.debit, 0));
  const cr = r2(clean.reduce((s, l) => s + l.credit, 0));
  if (Math.abs(dr - cr) > 0.01) return null; // hisaab na baithe to draft nahi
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
const accId = (db: DB, code: string) => accByCode(db, code)!.id;

/* ---------------- Packing rule (bori counting) ---------------- */

export function packingRuleFor(db: DB, itemId: string): PackingRule | undefined {
  return (db.packingRules ?? []).find((r) => r.active && r.itemId === itemId);
}
export const bagsForQty = (rule: Pick<PackingRule, "piecesPerPack">, qty: number) =>
  qty > 0 ? Math.ceil(qty / rule.piecesPerPack) : 0;

/**
 * Packing apply: bori stock kam, kharcha accounting expense draft mein.
 * Rule na ho to kuch nahi hota (packing optional hai).
 */
export function applyPacking(db: DB, itemId: string, qty: number,
  docNumber: string, date = todayISO(),
  own?: { packingItemId: string; piecesPerPack: number }):
  { bags: number; cost: number; packingItemId?: string } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const set = packingRuleFor(db, itemId);
  // Job card par chuna hua dabba; rate usi dabbe ka rule ya item master se.
  const rule = own ? { ...own, ratePerPack: set?.packingItemId === own.packingItemId ? set.ratePerPack : 0 } : set;
  if (!rule || qty <= 0) return { bags: 0, cost: 0 };
  const bags = bagsForQty(rule, qty);
  const packingItem = db.items.find((i) => i.id === rule.packingItemId);
  if (!packingItem) return { error: "Bag/box item for the packing rule not found — check the rule." };
  const available = itemStockOf(db, packingItem.id);
  if (available < bags)
    return { error: `Bag stock is insufficient: ${bags} bags required (${rule.piecesPerPack} pieces = 1 bag), ${available} ${packingItem.unit} in stock. Purchase/GRN bags first.` };
  const cost = r2(bags * (rule.ratePerPack || packingItem.rate || 0));
  pushLedger(db, date, packingItem.id, docNumber, "Packing Issue", 0, bags,
    `${docNumber} packing — ${bags} bags for ${qty} pieces (${rule.piecesPerPack}/bag)`);
  if (cost > 0) pushJournalDraft(db, date,
    `Packing expense ${docNumber} — ${bags} bags × ₹${rule.ratePerPack || packingItem.rate}`,
    [L(accId(db, "5008"), cost, 0, "Bag expense"),
     L(accId(db, "1205"), 0, cost, "Packing stock reduced")],
    "Packing", docNumber);
  return { bags, cost, packingItemId: packingItem.id };
}

/* ---------------- BOM auto hisaab ---------------- */

export interface BomForgingCalc {
  consumption: { itemId: string; itemName: string; qty: number; unit: string }[];
  byproducts: { itemId: string; itemName: string; qty: number; unit: string }[];
  packing: { itemId: string; itemName: string; qty: number; unit: string }[];
}
/** BOM se auto: raw kitna kam hoga, scrap kitna plus, bori kitni lagegi. */
export function bomForgingCalc(db: DB, outputItemId: string, pieces: number): BomForgingCalc {
  const bom = db.boms.find((b) => b.itemId === outputItemId);
  const out: BomForgingCalc = { consumption: [], byproducts: [], packing: [] };
  if (!bom || pieces <= 0) return out;
  for (const line of bom.lines) {
    const item = db.items.find((i) => i.id === line.itemId);
    if (!item) continue;
    const row = {
      itemId: item.id, itemName: item.name,
      qty: r3(line.qtyPerUnit * pieces), unit: item.unit,
    };
    if (line.kind === "Byproduct") out.byproducts.push(row);
    else if (line.kind === "Packing") out.packing.push(row);
    else out.consumption.push(row);
  }
  // Packing rule BOM mein na ho to rule se bhi hisaab dikhao.
  if (out.packing.length === 0) {
    const rule = packingRuleFor(db, outputItemId);
    const packingItem = rule && db.items.find((i) => i.id === rule.packingItemId);
    if (rule && packingItem) out.packing.push({
      itemId: packingItem.id, itemName: packingItem.name,
      qty: bagsForQty(rule, pieces), unit: packingItem.unit,
    });
  }
  return out;
}

/* ---------------- 1+2. Production ek entry + Batch grade ---------------- */

export interface ForgingBatchInput {
  date?: string;
  rawItemId: string; issueKg: number; rawRatePerKg?: number;
  outputItemId: string;
  outputs: { gradeId: string; qty: number; weightKg?: number; valueRate?: number }[];
  scrapItemId?: string; scrapKg?: number; scrapRatePerKg?: number;
  dustItemId?: string; dustKg?: number; dustRatePerKg?: number;
  burningLossKg?: number;
  /** Weight farak is % se zyada ho to warning/block (confirmVariance se aage). */
  tolerancePct?: number; confirmVariance?: boolean;
  applyPackingRule?: boolean;
  machine?: string; operator?: string; createdBy?: string;
  heatNumber?: string; dieId?: string; shift?: string; furnace?: string;
  /** Job Card number: loha, scrap aur die shots stage par chadh chuke hain. */
  jobCard?: string;
}

export function weightBalance(input: ForgingBatchInput, pieceWeightKg = 0) {
  const outputKg = r3(input.outputs.reduce((s, o) =>
    s + (o.weightKg ?? o.qty * pieceWeightKg), 0));
  const scrapKg = input.scrapKg ?? 0;
  const dustKg = input.dustKg ?? 0;
  const burningKg = input.burningLossKg ??
    Math.max(0, r3(input.issueKg - outputKg - scrapKg - dustKg));
  const accounted = r3(outputKg + scrapKg + dustKg + burningKg);
  const varianceKg = r3(input.issueKg - accounted);
  const variancePct = input.issueKg > 0
    ? r2(Math.abs(varianceKg) / input.issueKg * 100) : 0;
  return { outputKg, scrapKg, dustKg, burningKg, accounted, varianceKg, variancePct };
}

/** Batch ki lagat grade mein baanto: raw − scrap/dust − burning. Packing alag
 *  expense hai (yahan nahi, warna double). Baant grade valueRate ke wazan se. */
type BatchCost = Pick<ForgingBatch, "issueKg" | "rawRatePerKg" | "scrapKg" | "scrapRatePerKg" |
  "dustKg" | "dustRatePerKg" | "burningLossKg" | "packingCost">;
const poolOf = (b: BatchCost) => Math.max(0, r2(r2(b.issueKg * b.rawRatePerKg) -
  r2(b.scrapKg * b.scrapRatePerKg) - r2(b.dustKg * b.dustRatePerKg) - r2(b.burningLossKg * b.rawRatePerKg)));
function costOutputs(db: DB, cost: BatchCost, outputs: Omit<ForgingBatch["outputs"][number], "value">[]) {
  const pool = poolOf(cost);
  const weights = outputs.map((o) => {
    const rate = o.valueRate || gradeById(db, o.gradeId)?.valueRate || 0;
    return rate > 0 ? o.qty * rate : o.qty;
  });
  const sum = weights.reduce((s, w) => s + w, 0) || 1;
  let allocated = 0;
  return outputs.map((o, i) => {
    const value = i === outputs.length - 1 ? r2(pool - allocated) : r2(pool * weights[i] / sum);
    allocated = r2(allocated + value);
    return { ...o, valueRate: r2(value / o.qty), value };
  });
}
function batchJournal(db: DB, b: ForgingBatch): Voucher | undefined {
  if (b.jobCard) return undefined; // job card ka hisaab WIP se: lib/job-accounts.ts
  const raw = db.items.find((i) => i.id === b.rawItemId), out = db.items.find((i) => i.id === b.outputItemId);
  const pieces = b.outputs.reduce((s, o) => s + o.qty, 0);
  return pushJournalDraft(db, b.date,
    `Forging batch ${b.number}: ${b.issueKg} kg ${raw?.name} → ${pieces} pc ${out?.name}` +
    ` (scrap ${b.scrapKg} kg, dust ${b.dustKg} kg, burning ${b.burningLossKg} kg)`,
    [
      L(accId(db, "1203"), poolOf(b), 0, "Finished goods grade-wise"),
      L(accId(db, "1204"), r2(r2(b.scrapKg * b.scrapRatePerKg) + r2(b.dustKg * b.dustRatePerKg)), 0, "Scrap + iron dust stock"),
      L(accId(db, "5007"), r2(b.burningLossKg * b.rawRatePerKg), 0, "Burning loss"),
      L(accId(db, "5008"), b.packingCost, 0, "Bag expense"),
      L(accId(db, "1201"), 0, r2(b.issueKg * b.rawRatePerKg), "Raw material reduced"),
      L(accId(db, "1205"), 0, b.packingCost, "Packing stock reduced"),
    ], "ForgingBatch", b.number) ?? undefined;
}
/** Store Keeper ko rate nahi dikhte, isliye uske naye batch ki lagat 0 aati
 *  hai. Server asli rate lagakar lagat aur journal draft khud banata hai. */
/** Job ko steel jis bhaav par diya gaya tha, batch ki lagat usi par. */
function jobSteelRate(db: DB, card: string, rawItemId: string): number | undefined {
  const v = (db.vouchers ?? []).find((x) => x.source === "JobSteel" && x.sourceId === card && x.status !== "Reversed");
  const kg = db.ledger.find((e) => e.docNumber === card && e.itemId === rawItemId && e.qtyOut > 0)?.qtyOut;
  return v && kg ? v.lines.reduce((s, l) => s + l.debit, 0) / kg : undefined;
}
export function priceMaskedBatches(prev: DB, next: DB) {
  const known = new Set((prev.forgingBatches ?? []).map((b) => b.id));
  const rate = (id?: string) => next.items.find((i) => i.id === id)?.rate ?? 0;
  for (const b of next.forgingBatches ?? []) {
    if (known.has(b.id) || b.rawRatePerKg > 0 || !(rate(b.rawItemId) > 0)) continue;
    ensureChart(next);
    b.rawRatePerKg = (b.jobCard && jobSteelRate(next, b.jobCard, b.rawItemId)) || rate(b.rawItemId); b.scrapRatePerKg = rate(b.scrapItemId);
    b.dustRatePerKg = rate(b.dustItemId);
    const rule = b.packingQty ? packingRuleFor(next, b.outputItemId) : undefined;
    b.packingCost = r2(b.packingQty * (rule?.ratePerPack || rate(b.packingItemId)));
    b.outputs = costOutputs(next, b, b.outputs.map(({ value: _v, ...o }) => ({ ...o, valueRate: 0 })));
    for (const e of next.gradeStock ?? []) if (e.docNumber === b.number)
      e.valueRate = b.outputs.find((o) => o.gradeId === e.gradeId)?.valueRate ?? e.valueRate;
    b.journalVoucherId = batchJournal(next, b)?.id;
  }
  // Job card par Store Keeper ki packing ka kharcha bhi isi tarah.
  const seen = new Set(prev.ledger.map((e) => e.id));
  for (const e of next.ledger) {
    const card = (next.forgingOps ?? []).find((o) => o.kind === "JobCard" && o.number === e.docNumber);
    if (seen.has(e.id) || e.type !== "Packing Issue" || !card ||
      (next.vouchers ?? []).some((v) => v.source === "Packing" && v.sourceId === e.docNumber)) continue;
    ensureChart(next);
    const rule = packingRuleFor(next, card.itemId!);
    const cost = r2(e.qtyOut * ((rule?.packingItemId === e.itemId && rule.ratePerPack) || rate(e.itemId)));
    pushJournalDraft(next, e.date, `Packing expense ${e.docNumber}`,
      [L(accId(next, "5008"), cost, 0, "Bag expense"), L(accId(next, "1205"), 0, cost, "Packing stock reduced")],
      "Packing", e.docNumber);
  }
}

/**
 * Ek production entry — sab kuch ek saath:
 * raw stock kam, grade-wise finished stock plus, scrap/dust stock plus,
 * packing bori kam, accounting journal draft (Manager approve kare).
 */
export function postForgingBatch(db: DB, input: ForgingBatchInput):
  { batch: ForgingBatch; journal?: Voucher } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  const raw = db.items.find((i) => i.id === input.rawItemId);
  const outputItem = db.items.find((i) => i.id === input.outputItemId);
  if (!raw) return { error: "Raw material item not found." };
  if (!outputItem) return { error: "Output item not found." };
  if (!(input.issueKg > 0)) return { error: "Enter the issue weight (kg) — e.g. 700 kg." };
  const outputs = input.outputs.filter((o) => o.qty > 0);
  if (!outputs.length) return { error: "Enter piece qty in at least one grade (A/B/C)." };
  for (const o of outputs)
    if (!gradeById(db, o.gradeId)) return { error: "Grade not found — create the grade category first." };
  if (!input.jobCard) {
    const rawAvailable = itemStockOf(db, raw.id);
    if (rawAvailable < input.issueKg)
      return { error: `${raw.name} stock is insufficient: ${input.issueKg} kg required, stock is ${rawAvailable} ${raw.unit}.` };
    const heatErr = heatProblem(db, input.heatNumber, raw.id, input.issueKg);
    if (heatErr) return { error: heatErr };
    const floor = (input.dieId?.trim() && dieProblem(db, input.dieId.trim(), outputItem.id)) || machineProblem(db, input.machine);
    if (floor) return { error: floor };
  }

  const pieceWeight = outputItem.weightPerPieceKg ?? 0;
  const bal = weightBalance(input, pieceWeight);
  if (bal.outputKg <= 0)
    return { error: "Output weight could not be calculated — enter the weight of one piece (kg) in the item master or fill in the weight for each grade." };
  const gone = r2(bal.burningKg / input.issueKg * 100);
  if (input.burningLossKg === undefined && gone > 3 && !input.confirmVariance)
    return { error: `WARNING — ${bal.burningKg} kg (${gone}%) is not accounted for. Weigh the scrap and dust again, or enter the burning loss yourself.` };
  const tolerance = input.tolerancePct ?? 2;
  if (bal.variancePct > tolerance && !input.confirmVariance)
    return { error: `WARNING — weight balance does not match: issue ${input.issueKg} kg, pieces ${bal.outputKg} + scrap ${bal.scrapKg} + dust ${bal.dustKg} + burning ${bal.burningKg} = ${bal.accounted} kg. Difference ${bal.varianceKg} kg (${bal.variancePct}%). If this is correct, confirm and save again.` };
  if (bal.varianceKg < -0.001 && !input.confirmVariance)
    return { error: `Output is more than the issue (${bal.accounted} kg > ${input.issueKg} kg) — check the weights, confirm if correct.` };

  const scrapItem = input.scrapItemId
    ? db.items.find((i) => i.id === input.scrapItemId) : undefined;
  const dustItem = input.dustItemId
    ? db.items.find((i) => i.id === input.dustItemId) : undefined;
  if (bal.scrapKg > 0 && !scrapItem)
    return { error: "Scrap kg is entered, so select a scrap item too — scrap will go into stock." };
  if (bal.dustKg > 0 && !dustItem)
    return { error: "Iron dust kg is entered, so select a dust item too — dust will go into stock." };

  const totalPieces = outputs.reduce((s, o) => s + o.qty, 0);
  // Packing pehle check karo — bori na ho to poori entry rukegi.
  const rule = input.applyPackingRule === false ? undefined : packingRuleFor(db, outputItem.id);
  const bags = rule ? bagsForQty(rule, totalPieces) : 0;
  const packingItem = rule ? db.items.find((i) => i.id === rule.packingItemId) : undefined;
  if (rule && !packingItem) return { error: "Bag item for the packing rule not found." };
  if (rule && packingItem && itemStockOf(db, packingItem.id) < bags)
    return { error: `Bag stock is insufficient: ${bags} bags required (${rule.piecesPerPack} pieces = 1 bag), stock is ${itemStockOf(db, packingItem.id)}.` };

  const rawRate = input.rawRatePerKg ?? ((input.jobCard && jobSteelRate(db, input.jobCard, raw.id)) || raw.rate || 0);
  const scrapRate = input.scrapRatePerKg ?? scrapItem?.rate ?? 0;
  const dustRate = input.dustRatePerKg ?? dustItem?.rate ?? 0;
  const packingCost = rule && packingItem
    ? r2(bags * (rule.ratePerPack || packingItem.rate || 0)) : 0;
  const cost = {
    issueKg: input.issueKg, rawRatePerKg: rawRate, scrapKg: bal.scrapKg, scrapRatePerKg: scrapRate,
    dustKg: bal.dustKg, dustRatePerKg: dustRate, burningLossKg: bal.burningKg, packingCost,
  };
  const batchOutputs = costOutputs(db, cost, outputs.map((o) => ({
    gradeId: o.gradeId, qty: o.qty, weightKg: r3(o.weightKg ?? o.qty * pieceWeight),
    valueRate: o.valueRate ?? 0,
  })));

  const number = nextNum(db, "FB");
  // Stock movements — raw kam, finished plus (kul), grade partition,
  // scrap/dust plus, bori kam.
  if (!input.jobCard) pushLedger(db, date, raw.id, number, "Forging Production", 0, input.issueKg,
    `${number} raw issue ${input.issueKg} kg → ${outputItem.name}`);
  pushLedger(db, date, outputItem.id, number, "Forging Production", totalPieces, 0,
    `${number} production ${totalPieces} piece (${batchOutputs.map((o) =>
      `${gradeById(db, o.gradeId)?.code} ${o.qty}`).join(", ")})`);
  for (const o of batchOutputs) pushGradeEntry(db, {
    date, itemId: outputItem.id, gradeId: o.gradeId, docNumber: number,
    type: "Forging Production", qtyIn: o.qty, qtyOut: 0,
    weightInKg: o.weightKg, weightOutKg: 0, valueRate: o.valueRate,
    note: `${number} batch production — ${gradeById(db, o.gradeId)?.name}`,
    createdBy: input.createdBy,
  });
  if (scrapItem && bal.scrapKg > 0 && !input.jobCard)
    pushLedger(db, date, scrapItem.id, number, "Forging Production", bal.scrapKg, 0,
      `${number} scrap byproduct ${bal.scrapKg} kg into stock`);
  if (dustItem && bal.dustKg > 0)
    pushLedger(db, date, dustItem.id, number, "Forging Production", bal.dustKg, 0,
      `${number} iron dust byproduct ${bal.dustKg} kg into stock`);
  if (rule && packingItem && bags > 0)
    pushLedger(db, date, packingItem.id, number, "Packing Issue", 0, bags,
      `${number} packing — ${bags} bags for ${totalPieces} pieces (${rule.piecesPerPack}/bag)`);

  const batch: ForgingBatch = {
    id: "fb-" + uid(), number, date,
    rawItemId: raw.id, issueKg: input.issueKg, rawRatePerKg: rawRate,
    outputItemId: outputItem.id, outputs: batchOutputs,
    scrapItemId: scrapItem?.id, scrapKg: bal.scrapKg, scrapRatePerKg: scrapRate,
    dustItemId: dustItem?.id, dustKg: bal.dustKg, dustRatePerKg: dustRate,
    burningLossKg: bal.burningKg, varianceKg: bal.varianceKg, variancePct: bal.variancePct,
    packingItemId: packingItem?.id, packingQty: bags, packingCost,
    machine: input.machine, operator: input.operator,
    heatNumber: input.heatNumber?.trim().toUpperCase(),
    dieId: input.dieId?.trim().toUpperCase(), shift: input.shift,
    furnace: input.furnace,
    jobCard: input.jobCard, createdBy: input.createdBy,
  };
  // Accounting journal draft — sab interconnected, Manager approve kare.
  const journal = batchJournal(db, batch);
  batch.journalVoucherId = journal?.id;
  db.forgingBatches.unshift(batch);
  // Die shots auto: batch ke kul piece = die shots (die life module).
  if (batch.dieId && !batch.jobCard) {
    db.forgingOps = db.forgingOps ?? [];
    db.counters["DSHOT"] = (db.counters["DSHOT"] || 0) + 1;
    db.forgingOps.unshift({
      id: "fop-" + uid(), kind: "DieUsage",
      number: `DSHOT-${String(db.counters["DSHOT"]).padStart(3, "0")}`,
      date, dieId: batch.dieId, batchNumber: number,
      heatNumber: batch.heatNumber, qty: totalPieces, qty2: 0, weightKg: 0,
      amount: 0, rate: 0, data: {},
      note: `Die ${batch.dieId}: ${totalPieces} shots (${number})`,
      createdBy: input.createdBy,
    });
  }
  return { batch, journal };
}

/* ---------------- 3+6. Grade sale / rejection resale / return / scrap ---------------- */

export interface GradeSaleInput {
  date?: string; customerId: string; itemId: string; gradeId: string;
  qty: number; rate?: number; gstRate?: number;
  orderNumber?: string; transporter?: string; vehicle?: string; lrNumber?: string;
  salesOrderId?: string; createdBy?: string;
  /** Job Card se bikri: packing pehle hi ho chuki, heat bill tak saath jata hai. */
  packed?: { boxes: number; packingItemId?: string }; heatNumber?: string; weightKg?: number;
  firmId?: string; ewayDistanceKm?: number;
}
/**
 * Grade sale / rejection resale: dispatch + item stock kam + usi grade
 * stock kam + packing bori + sales invoice draft + COGS draft.
 * B bika to B se katega, A bika to A se — hisaab as-it-is baitha rahega.
 */
export function recordGradeSale(db: DB, input: GradeSaleInput):
  { dispatch: Dispatch; invoice?: Voucher; bags: number } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  const customer = db.customers.find((c) => c.id === input.customerId);
  const item = db.items.find((i) => i.id === input.itemId);
  const grade = gradeById(db, input.gradeId);
  if (!customer) return { error: "Customer not found." };
  if (!item) return { error: "Item not found." };
  if (!grade) return { error: "Grade not found." };
  if (!(input.qty > 0)) return { error: "Enter the sale qty." };
  const gradeStock = gradeStockOf(db, item.id, grade.id);
  if (gradeStock.qty < input.qty)
    return { error: `${grade.name} stock is insufficient: ${input.qty} required, grade stock is ${gradeStock.qty} ${item.unit}.` };
  if (itemStockOf(db, item.id) < input.qty)
    return { error: `${item.name} total stock is insufficient.` };
  const hold = holdProblem(db, item.id, grade.id, gradeStock.qty - input.qty);
  if (hold) return { error: hold };
  const rate = input.rate ?? agreedRate(db, customer.id, item.id, grade.id);
  if (!(rate > 0)) return { error: `Enter the sale rate — ${grade.name} has no sale rate set.` };
  const gstRate = input.gstRate ?? item.gstRate ?? 18;
  const weightKg = input.weightKg ?? r3(input.qty * (item.weightPerPieceKg ?? 0));

  const number = nextNum(db, "DSP");
  const packing = input.packed
    ? { bags: input.packed.boxes, cost: 0, packingItemId: input.packed.packingItemId }
    : applyPacking(db, item.id, input.qty, number, date);
  if ("error" in packing) return packing;

  pushLedger(db, date, item.id, number, grade.isRejection ? "Rejection Resale" : "Dispatch",
    0, input.qty, `${customer.name} · ${grade.name} sale`, grade.id);
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: grade.id, docNumber: number,
    type: grade.isRejection ? "Rejection Resale" : "Grade Sale",
    qtyIn: 0, qtyOut: input.qty, weightInKg: 0, weightOutKg: weightKg,
    valueRate: grade.valueRate || rate,
    note: `${number} ${grade.name} sold to ${customer.name}`,
    createdBy: input.createdBy,
  });
  const dispatch: Dispatch = {
    id: "dsp-" + uid(), number, date, customerId: customer.id,
    orderNumber: input.orderNumber?.trim() || number,
    lines: [{
      itemId: item.id, qty: input.qty, serials: [], rate: r2(rate), gstRate,
      gradeId: grade.id, packingQty: packing.bags,
      packingItemId: packing.packingItemId, weightKg, heatNumber: input.heatNumber,
    }],
    transporter: input.transporter?.trim() || "-",
    lrNumber: input.lrNumber?.trim() || "-",
    vehicle: input.vehicle?.trim() || "-",
    invoiced: false, salesOrderId: input.salesOrderId,
    ewayDistanceKm: input.ewayDistanceKm,
    createdBy: input.createdBy,
  };
  stampFirm(db, dispatch, input.firmId);
  db.dispatches.unshift(dispatch);

  // Tax invoice usi ek raaste se — number, GST, voucher draft sab wahin.
  const billed = createDispatchInvoice(db, dispatch.id, { date });
  if ("error" in billed) return billed;
  const invoice = billed.voucher;
  return { dispatch, invoice, bags: packing.bags };
}

/** Rejection/grade maal wapas aaya: stock plus + credit note draft. */
export function recordGradeReturn(db: DB, input: {
  date?: string; customerId: string; itemId: string; gradeId: string;
  qty: number; rate?: number; gstRate?: number; reason: string;
  dispatchId?: string; createdBy?: string;
}): { salesReturn: SalesReturn; creditNote?: Voucher } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  const customer = db.customers.find((c) => c.id === input.customerId);
  const item = db.items.find((i) => i.id === input.itemId);
  const grade = gradeById(db, input.gradeId);
  if (!customer || !item || !grade) return { error: "Customer/item/grade not found." };
  if (!(input.qty > 0)) return { error: "Enter the return qty." };
  if (!input.reason?.trim()) return { error: "Return reason is compulsory." };
  const rate = input.rate ?? (grade.saleRate > 0 ? grade.saleRate : item.rate * 1.4);
  const gstRate = input.gstRate ?? item.gstRate ?? 18;
  const weightKg = r3(input.qty * (item.weightPerPieceKg ?? 0));
  const number = nextNum(db, "SRET");
  pushLedger(db, date, item.id, number, "Sales Return", input.qty, 0,
    `${grade.name} returned from ${customer.name} — ${input.reason}`, grade.id);
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: grade.id, docNumber: number,
    type: "Sales Return", qtyIn: input.qty, qtyOut: 0,
    weightInKg: weightKg, weightOutKg: 0,
    valueRate: grade.valueRate || rate,
    note: `${number} ${grade.name} returned — ${input.reason}`,
    createdBy: input.createdBy,
  });
  const salesReturn: SalesReturn = {
    id: "sret-" + uid(), number, date, customerId: customer.id, itemId: item.id,
    dispatchId: input.dispatchId, qty: input.qty, reason: input.reason,
    status: "To Stock", gradeId: grade.id, rate: r2(rate), weightKg,
    createdBy: input.createdBy,
  };
  db.salesReturns.unshift(salesReturn);
  const party = ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst);
  const firmState = db.firms?.find((f) => f.isDefault)?.stateCode || "03";
  const g = gstSplit(input.qty * rate, gstRate, isInterState(customer.gst, firmState));
  const salesAcc = grade.isRejection ? "4005" : "4001";
  const lines: VoucherLine[] = [
    L(accId(db, salesAcc), g.taxable, 0, `${grade.name} return ${number}`),
  ];
  if (g.cgst) lines.push(L(accId(db, "2101"), g.cgst, 0));
  if (g.sgst) lines.push(L(accId(db, "2102"), g.sgst, 0));
  if (g.igst) lines.push(L(accId(db, "2103"), g.igst, 0));
  lines.push(L(party.id, 0, Math.round(g.total), "Credit to customer"));
  const roundOff = r2(g.total - Math.round(g.total));
  if (roundOff > 0) lines.push(L(accId(db, "6008"), 0, roundOff, "Round off"));
  if (roundOff < 0) lines.push(L(accId(db, "6008"), -roundOff, 0, "Round off"));
  const creditNote: Voucher = {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Credit Note"),
    type: "Credit Note", date, partyAccountId: party.id,
    narration: `${number} ${grade.name} return — ${item.name} × ${input.qty} — ${customer.name}`,
    lines, status: "Draft", source: "GradeReturn", sourceId: salesReturn.id,
  };
  if (!validateVoucher(db, creditNote)) db.vouchers.unshift(creditNote);
  const cogsBack = r2(input.qty * (grade.valueRate || item.rate || 0));
  if (cogsBack > 0) pushJournalDraft(db, date,
    `Stock wapas ${number} — ${grade.name} cost reversal`,
    [L(accId(db, "1203"), cogsBack, 0), L(accId(db, "5002"), 0, cogsBack)],
    "GradeReturnCOGS", salesReturn.id);
  return { salesReturn, creditNote };
}

/** Quality rejection: A se B/C grade mein transfer, downgrade loss draft. */
export function transferGradeQuality(db: DB, input: {
  date?: string; itemId: string; fromGradeId: string; toGradeId: string;
  qty: number; reason: string; createdBy?: string;
}): { docNumber: string; loss: number } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  const item = db.items.find((i) => i.id === input.itemId);
  const from = gradeById(db, input.fromGradeId);
  const to = gradeById(db, input.toGradeId);
  if (!item || !from || !to) return { error: "Item/grade not found." };
  if (from.id === to.id) return { error: "Transfer within the same grade is not allowed." };
  if (!(input.qty > 0)) return { error: "Enter the qty." };
  if (!input.reason?.trim()) return { error: "Rejection/quality reason is compulsory." };
  const stock = gradeStockOf(db, item.id, from.id);
  if (stock.qty < input.qty)
    return { error: `${from.name} stock is insufficient: ${input.qty} required, ${stock.qty} available.` };
  const weightKg = r3(input.qty * (item.weightPerPieceKg ?? 0));
  const docNumber = nextNum(db, "QTR");
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: from.id, docNumber, type: "Grade Transfer",
    qtyIn: 0, qtyOut: input.qty, weightInKg: 0, weightOutKg: weightKg,
    valueRate: from.valueRate || item.rate,
    note: `${docNumber} ${from.name} → ${to.name}: ${input.reason}`,
    createdBy: input.createdBy,
  });
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: to.id, docNumber, type: "Grade Transfer",
    qtyIn: input.qty, qtyOut: 0, weightInKg: weightKg, weightOutKg: 0,
    valueRate: to.valueRate || item.rate,
    note: `${docNumber} ${from.name} → ${to.name}: ${input.reason}`,
    createdBy: input.createdBy,
  });
  const fromValue = r2(input.qty * (from.valueRate || item.rate || 0));
  const toValue = r2(input.qty * (to.valueRate || item.rate || 0));
  const loss = r2(fromValue - toValue);
  if (loss > 0) pushJournalDraft(db, date,
    `Grade downgrade ${docNumber}: ${item.name} ${from.code} → ${to.code} × ${input.qty} — ${input.reason}`,
    [L(accId(db, "5009"), loss, 0, "Rejection loss"),
     L(accId(db, "1203"), 0, loss, "Finished stock value reduced")],
    "GradeTransfer", docNumber);
  return { docNumber, loss: Math.max(0, loss) };
}

/** Jo bilkul nahi bik raha wo scrap mein — grade se scrap, alag rate. */
export function transferGradeToScrap(db: DB, input: {
  date?: string; itemId: string; gradeId: string; qty: number;
  scrapItemId: string; scrapRatePerKg?: number; reason: string; createdBy?: string;
}): { docNumber: string; scrapKg: number; scrapValue: number } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  const item = db.items.find((i) => i.id === input.itemId);
  const grade = gradeById(db, input.gradeId);
  const scrapItem = db.items.find((i) => i.id === input.scrapItemId);
  if (!item || !grade || !scrapItem) return { error: "Item/grade/scrap item not found." };
  if (!(input.qty > 0)) return { error: "Enter the qty." };
  if (!input.reason?.trim()) return { error: "Reason for sending to scrap is compulsory." };
  const stock = gradeStockOf(db, item.id, grade.id);
  if (stock.qty < input.qty)
    return { error: `${grade.name} stock is insufficient: ${input.qty} required, ${stock.qty} available.` };
  const scrapKg = r3(input.qty * (item.weightPerPieceKg ?? 0));
  if (scrapKg <= 0)
    return { error: "Enter the weight of one piece (kg) in the item master — scrap is calculated from kg." };
  const scrapRate = input.scrapRatePerKg ?? scrapItem.rate ?? 0;
  const scrapValue = r2(scrapKg * scrapRate);
  const gradeValue = r2(input.qty * (grade.valueRate || item.rate || 0));
  const docNumber = nextNum(db, "SCR");
  pushLedger(db, date, item.id, docNumber, "Scrap Transfer", 0, input.qty,
    `${grade.name} moved to scrap — ${input.reason}`, grade.id);
  pushLedger(db, date, scrapItem.id, docNumber, "Scrap Transfer", scrapKg, 0,
    `${item.name} ${grade.code} grade to scrap ${scrapKg} kg`);
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: grade.id, docNumber, type: "Scrap Transfer",
    qtyIn: 0, qtyOut: input.qty, weightInKg: 0, weightOutKg: scrapKg,
    valueRate: grade.valueRate || item.rate,
    note: `${docNumber} scrap transfer — ${input.reason}`,
    createdBy: input.createdBy,
  });
  const loss = r2(gradeValue - scrapValue);
  pushJournalDraft(db, date,
    `Scrap transfer ${docNumber}: ${item.name} ${grade.name} × ${input.qty} → ${scrapKg} kg scrap @ ₹${scrapRate}/kg`,
    [
      L(accId(db, "1204"), scrapValue, 0, "Scrap stock"),
      ...(loss > 0 ? [L(accId(db, "5009"), loss, 0, "Below grade value — loss")] : []),
      ...(loss < 0 ? [] : []),
      L(accId(db, "1203"), 0, loss < 0 ? scrapValue : gradeValue, "Finished stock reduced"),
      ...(loss < 0 ? [L(accId(db, "4003"), 0, -loss, "Scrap value higher")] : []),
    ], "ScrapTransfer", docNumber);
  return { docNumber, scrapKg, scrapValue };
}

/* ---------------- 7. Bill correction (A ki jagah B) ---------------- */

/**
 * Bill client ko chala gaya, accept bhi ho gaya, lekin galti se A ki
 * jagah B ka bill kat gaya. Record adjust: dispatch line grade badlo,
 * grade stock ulta-seedha theek karo, rate farak ka journal draft,
 * audit record mein purana + naya + reason + kisne. Manager-only
 * (server bhi check karta hai).
 */
export function correctBillGrade(db: DB, input: {
  date?: string; dispatchId: string; itemId: string;
  fromGradeId: string; toGradeId: string; qty: number;
  reason: string; correctedBy: string;
}): { correction: BillCorrection } | { error: string } {
  ensureGrades(db); ensureChart(db);
  const date = input.date ?? todayISO();
  if (!input.reason?.trim()) return { error: "Bill correction reason is compulsory." };
  if (!input.correctedBy?.trim()) return { error: "Name of the person making the correction is required (Manager)." };
  const dispatch = db.dispatches.find((d) => d.id === input.dispatchId);
  const item = db.items.find((i) => i.id === input.itemId);
  const from = gradeById(db, input.fromGradeId);
  const to = gradeById(db, input.toGradeId);
  if (!dispatch || !item || !from || !to) return { error: "Dispatch/item/grade not found." };
  if (from.id === to.id) return { error: "Old and new grades are the same." };
  const line = dispatch.lines.find((l) =>
    l.itemId === item.id && (l.gradeId === from.id || (!l.gradeId && from.code === "A")));
  if (!line) return { error: `No ${item.name} ${from.name} line found on ${dispatch.number}.` };
  if (!(input.qty > 0) || input.qty > line.qty)
    return { error: `Correction qty cannot exceed the bill qty ${line.qty}.` };
  // Asli maal `to` grade ka gaya tha — us grade mein utna stock hona
  // chahiye tha; ab correction par wahi katega.
  const toStock = gradeStockOf(db, item.id, to.id);
  if (toStock.qty < input.qty)
    return { error: `${to.name} stock is ${toStock.qty}, correction is for ${input.qty} — check the grade stock first.` };

  // Bill mein jo rate laga tha wahi purana rate hai.
  const billedLine = dispatch.invoice?.lines.find((l) =>
    l.itemId === item.id && (l.gradeId ?? "") === (line.gradeId ?? ""));
  const oldRate = line.rate ?? billedLine?.rate ?? from.saleRate ?? item.rate;
  const newRate = to.saleRate > 0 ? to.saleRate : oldRate;
  const valueDifference = r2(input.qty * (newRate - oldRate));
  const number = nextNum(db, "BCOR");
  const weightKg = r3(input.qty * (item.weightPerPieceKg ?? 0));

  // Dispatch line: poori line ho to grade badlo, aadhi ho to line todo.
  if (input.qty === line.qty) {
    line.gradeId = to.id; line.rate = r2(newRate);
  } else {
    line.qty = r3(line.qty - input.qty);
    dispatch.lines.push({
      itemId: item.id, qty: input.qty, serials: [], rate: r2(newRate),
      gstRate: line.gstRate, gradeId: to.id, weightKg,
    });
  }
  // Grade stock theek karo: galat grade (from) wapas plus, sahi (to) kam.
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: from.id, docNumber: number,
    type: "Bill Correction", qtyIn: input.qty, qtyOut: 0,
    weightInKg: weightKg, weightOutKg: 0, valueRate: from.valueRate || oldRate,
    note: `${number} bill correction ${dispatch.number}: ${from.code} was deducted by mistake, restored — ${input.reason}`,
    createdBy: input.correctedBy,
  });
  pushGradeEntry(db, {
    date, itemId: item.id, gradeId: to.id, docNumber: number,
    type: "Bill Correction", qtyIn: 0, qtyOut: input.qty,
    weightInKg: 0, weightOutKg: weightKg, valueRate: to.valueRate || newRate,
    note: `${number} bill correction ${dispatch.number}: actual goods were ${to.code} grade — ${input.reason}`,
    createdBy: input.correctedBy,
  });
  // Accounting adjustment draft: rate farak + GST farak party par. Bill bana hi
  // nahi to journal nahi — aage ka invoice khud sahi rate se banega.
  let journal: Voucher | undefined;
  if (valueDifference !== 0 && (dispatch.invoiced || saleVoucherFor(db, dispatch.id))) {
    const customer = db.customers.find((c) => c.id === dispatch.customerId);
    const party = customer
      ? ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst) : null;
    const gstRate = line.gstRate ?? item.gstRate ?? 18;
    const g = gstSplit(Math.abs(valueDifference), gstRate,
      dispatchBill(db, dispatch).invoice.interState);
    const salesAcc = to.isRejection ? "4005" : "4001";
    const lines: VoucherLine[] = [];
    if (valueDifference > 0) {
      // Sahi grade mehenga tha — party se aur lena hai.
      if (party) lines.push(L(party.id, Math.round(g.total), 0, "Bill correction farak"));
      lines.push(L(accId(db, salesAcc), 0, g.taxable, `${from.code} → ${to.code}`));
      if (g.cgst) lines.push(L(accId(db, "2101"), 0, g.cgst));
      if (g.sgst) lines.push(L(accId(db, "2102"), 0, g.sgst));
      if (g.igst) lines.push(L(accId(db, "2103"), 0, g.igst));
    } else {
      lines.push(L(accId(db, salesAcc), g.taxable, 0, `${from.code} → ${to.code}`));
      if (g.cgst) lines.push(L(accId(db, "2101"), g.cgst, 0));
      if (g.sgst) lines.push(L(accId(db, "2102"), g.sgst, 0));
      if (g.igst) lines.push(L(accId(db, "2103"), g.igst, 0));
      if (party) lines.push(L(party.id, 0, Math.round(g.total), "Bill correction farak"));
    }
    const roundOff = r2(Math.round(g.total) - g.total);
    if (roundOff !== 0) lines.push((valueDifference > 0) === (roundOff > 0)
      ? L(accId(db, "6008"), 0, Math.abs(roundOff), "Round off")
      : L(accId(db, "6008"), Math.abs(roundOff), 0, "Round off"));
    journal = pushJournalDraft(db, date,
      `Bill correction ${number} (${dispatch.number}): ${item.name} ${from.name} → ${to.name} × ${input.qty}, rate ₹${oldRate} → ₹${newRate} — ${input.reason}`,
      lines, "BillCorrection", number) ?? undefined;
  }
  const correction: BillCorrection = {
    id: "bcor-" + uid(), number, date, dispatchId: dispatch.id,
    itemId: item.id, fromGradeId: from.id, toGradeId: to.id, qty: input.qty,
    oldRate: r2(oldRate), newRate: r2(newRate), valueDifference,
    reason: input.reason.trim(), correctedBy: input.correctedBy,
    journalVoucherId: journal?.id, createdBy: input.correctedBy,
  };
  db.billCorrections.unshift(correction);
  return { correction };
}

/* ---------------- 8. Cheque + voucher print data ---------------- */

export function voucherPrintData(db: DB, voucherId: string) {
  const v = (db.vouchers ?? []).find((x) => x.id === voucherId);
  if (!v) return null;
  return {
    number: v.number, type: v.type, date: v.date, narration: v.narration,
    party: v.partyAccountId ? accById(db, v.partyAccountId) : undefined,
    lines: v.lines.map((l) => {
      const acc = accById(db, l.accountId);
      return {
        accountCode: acc?.code ?? "-", accountName: acc?.name ?? l.accountId,
        debit: l.debit, credit: l.credit, note: l.note,
      };
    }),
    totalDebit: r2(v.lines.reduce((s, l) => s + l.debit, 0)),
    totalCredit: r2(v.lines.reduce((s, l) => s + l.credit, 0)),
    cheque: v.chequeNumber ? {
      number: v.chequeNumber, date: v.chequeDate ?? v.date,
      bankName: v.bankName ?? "", payeeName: v.payeeName ?? "",
      amount: r2(v.lines.reduce((s, l) => s + l.credit, 0)),
    } : null,
  };
}

/* ---------------- 9. GSTR-2B import + match ---------------- */

const normInv = (s: string) => s.trim().toUpperCase().replace(/[\s/-]/g, "");
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? r2(n) : 0;
};
const isoDate = (v: unknown): string => {
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s;
};

/** Portal se download ki GSTR-2B Excel/CSV rows ya JSON parse karo. */
export function parseGstr2bRows(rows: unknown[][], period?: string): Gstr2bLine[] {
  if (!rows.length) return [];
  const headerIdx = rows.findIndex((r) =>
    r.some((c) => /gstin/i.test(String(c))) &&
    r.some((c) => /invoice/i.test(String(c))));
  const header = (headerIdx >= 0 ? rows[headerIdx] : rows[0])
    .map((c) => String(c ?? "").toLowerCase());
  const col = (...names: string[]) => header.findIndex((h) =>
    names.some((n) => h.includes(n)));
  const cGstin = col("gstin", "supplier gst");
  const cName = col("trade name", "supplier name", "legal name", "name");
  const cInv = col("invoice number", "invoice no", "bill number", "document number");
  const cDate = col("invoice date", "document date", "date");
  const cTaxable = col("taxable value", "taxable");
  const cCgst = col("central tax", "cgst");
  const cSgst = col("state tax", "sgst", "ut tax");
  const cIgst = col("integrated tax", "igst");
  const cTotal = col("invoice value", "total value", "total");
  const out: Gstr2bLine[] = [];
  for (const row of rows.slice(headerIdx >= 0 ? headerIdx + 1 : 1)) {
    const gstin = String(row[cGstin] ?? "").trim().toUpperCase();
    const invoiceNumber = String(row[cInv] ?? "").trim();
    if (!gstin || !invoiceNumber) continue;
    const taxable = num(row[cTaxable]);
    const cgst = num(row[cCgst]), sgst = num(row[cSgst]), igst = num(row[cIgst]);
    out.push({
      id: "2b-" + uid(), supplierGstin: gstin,
      supplierName: String(row[cName] ?? "").trim(),
      invoiceNumber, invoiceDate: isoDate(row[cDate]),
      taxableValue: taxable, cgst, sgst, igst,
      totalValue: cTotal >= 0 && num(row[cTotal]) > 0
        ? num(row[cTotal]) : r2(taxable + cgst + sgst + igst),
      importedAt: todayISO(), period,
    });
  }
  return out;
}
export function parseGstr2bJson(text: string, period?: string): Gstr2bLine[] {
  const data = JSON.parse(text) as Record<string, unknown>;
  // GST portal 2B JSON: data.docdata.b2b[] { ctin, trdnm, inv[] {...} }
  const docdata = (data.data as Record<string, unknown>)?.docdata as Record<string, unknown> | undefined;
  const b2b = (docdata?.b2b ?? data.b2b ?? []) as Record<string, unknown>[];
  const out: Gstr2bLine[] = [];
  for (const sup of b2b) {
    const gstin = String(sup.ctin ?? "").trim().toUpperCase();
    const name = String(sup.trdnm ?? sup.lglnm ?? "").trim();
    for (const inv of (sup.inv ?? []) as Record<string, unknown>[]) {
      const taxable = num(inv.txval);
      const cgst = num(inv.camt), sgst = num(inv.samt), igst = num(inv.iamt);
      out.push({
        id: "2b-" + uid(), supplierGstin: gstin, supplierName: name,
        invoiceNumber: String(inv.inum ?? "").trim(),
        invoiceDate: isoDate(inv.idt),
        taxableValue: taxable, cgst, sgst, igst,
        totalValue: num(inv.val) || r2(taxable + cgst + sgst + igst),
        importedAt: todayISO(), period,
      });
    }
  }
  return out.filter((l) => l.supplierGstin && l.invoiceNumber);
}
export function parseGstr2bCsv(text: string, period?: string): Gstr2bLine[] {
  const rows = text.split(/\r?\n/).filter((l) => l.trim())
    .map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, "")));
  return parseGstr2bRows(rows, period);
}

/** 2B lines DB mein daalo — dobara import par duplicate nahi. */
export function importGstr2b(db: DB, lines: Gstr2bLine[]) {
  ensureGrades(db);
  let added = 0, duplicate = 0;
  for (const line of lines) {
    const exists = db.gstr2bLines.some((x) =>
      x.supplierGstin === line.supplierGstin &&
      normInv(x.invoiceNumber) === normInv(line.invoiceNumber));
    if (exists) { duplicate++; continue; }
    db.gstr2bLines.unshift(line); added++;
  }
  return { added, duplicate };
}

export interface Gstr2bMatchRow {
  supplierGstin: string; supplierName: string; invoiceNumber: string;
  invoiceDate: string; twoBTotal: number; bookTotal: number; difference: number;
  status: "Matched" | "Amount Mismatch" | "In 2B, not in books" | "In books, not in 2B";
  voucherNumber?: string;
}
/**
 * Purchase bills (book) vs GSTR-2B match: GSTIN + invoice number + amount.
 * Book bill ki pehchan: purchase voucher narration/source mein bill number
 * ya GRN billNumber. Mismatch list saaf alag.
 */
export function gstr2bMatch(db: DB): {
  rows: Gstr2bMatchRow[]; matched: number; mismatch: number;
  onlyIn2b: number; onlyInBook: number;
  inputCredit2b: number; inputCreditBook: number;
} {
  ensureGrades(db); ensureChart(db);
  interface BookBill {
    gstin: string; name: string; invoiceNumber: string; date: string;
    total: number; voucherNumber: string; inputCredit: number;
  }
  const book: BookBill[] = [];
  for (const v of db.vouchers ?? []) {
    if (v.type !== "Purchase Invoice" || v.status === "Draft") continue;
    const party = v.partyAccountId ? accById(db, v.partyAccountId) : undefined;
    const gstin = (party?.gstin ?? "").toUpperCase();
    // Bill number: GRN source se, warna narration mein "bill XXX"
    let invoiceNumber = "";
    if (v.source === "GRN" && v.sourceId) {
      const grn = db.grns.find((g) => g.id === v.sourceId);
      invoiceNumber = grn?.billNumber ?? "";
      if (!invoiceNumber && grn) {
        const gate = db.gateEntries.find((g) => g.id === grn.gateEntryId);
        invoiceNumber = gate?.supplierInvoice ?? "";
      }
    }
    const service = v.source === "ServiceBill" ? (db.forgingOps ?? []).find((o) => o.id === v.sourceId) : undefined;
    if (service) {
      if (!(Number(service.data.gstRate) > 0)) continue; // bina GST ka bill 2B mein aata hi nahi
      invoiceNumber = String(service.data.billNumber);
    }
    if (!invoiceNumber) {
      const m = v.narration.match(/bill\s+([A-Za-z0-9/-]+)/i);
      invoiceNumber = m?.[1] ?? v.number;
    }
    // TDS katne ke baad ka nahi, bill ka poora total.
    const total = r2(v.lines.filter((l) => l.accountId === v.partyAccountId || (service && l.accountId === accId(db, "2201")))
      .reduce((s, l) => s + l.credit - l.debit, 0));
    const inputCredit = r2(v.lines
      .filter((l) => ["1301", "1302", "1303"].includes(accById(db, l.accountId)?.code ?? ""))
      .reduce((s, l) => s + l.debit - l.credit, 0));
    book.push({
      gstin, name: party?.name ?? "", invoiceNumber, date: v.date,
      total: Math.abs(total), voucherNumber: v.number, inputCredit,
    });
  }
  const rows: Gstr2bMatchRow[] = [];
  const usedBook = new Set<number>();
  for (const line of db.gstr2bLines ?? []) {
    const idx = book.findIndex((b, i) => !usedBook.has(i) &&
      b.gstin === line.supplierGstin &&
      normInv(b.invoiceNumber) === normInv(line.invoiceNumber));
    if (idx < 0) {
      rows.push({
        supplierGstin: line.supplierGstin, supplierName: line.supplierName,
        invoiceNumber: line.invoiceNumber, invoiceDate: line.invoiceDate,
        twoBTotal: line.totalValue, bookTotal: 0,
        difference: line.totalValue, status: "In 2B, not in books",
      });
      continue;
    }
    usedBook.add(idx);
    const b = book[idx];
    const difference = r2(line.totalValue - b.total);
    rows.push({
      supplierGstin: line.supplierGstin,
      supplierName: line.supplierName || b.name,
      invoiceNumber: line.invoiceNumber, invoiceDate: line.invoiceDate,
      twoBTotal: line.totalValue, bookTotal: b.total, difference,
      status: Math.abs(difference) <= 1 ? "Matched" : "Amount Mismatch",
      voucherNumber: b.voucherNumber,
    });
  }
  book.forEach((b, i) => {
    if (usedBook.has(i)) return;
    rows.push({
      supplierGstin: b.gstin, supplierName: b.name,
      invoiceNumber: b.invoiceNumber, invoiceDate: b.date,
      twoBTotal: 0, bookTotal: b.total, difference: r2(-b.total),
      status: "In books, not in 2B", voucherNumber: b.voucherNumber,
    });
  });
  return {
    rows,
    matched: rows.filter((r) => r.status === "Matched").length,
    mismatch: rows.filter((r) => r.status === "Amount Mismatch").length,
    onlyIn2b: rows.filter((r) => r.status === "In 2B, not in books").length,
    onlyInBook: rows.filter((r) => r.status === "In books, not in 2B").length,
    inputCredit2b: r2((db.gstr2bLines ?? [])
      .reduce((s, l) => s + l.cgst + l.sgst + l.igst, 0)),
    inputCreditBook: r2(book.reduce((s, b) => s + b.inputCredit, 0)),
  };
}

/* ---------------- Demo seed (forging data) ---------------- */

/**
 * Seed mein forging jeevant dikhe: grades A/B/C rate ke saath, ek batch
 * (700 kg issue wala), grade stock, packing rule, 2B lines kuch match
 * kuch mismatch. Har niche mein chalta hai — raw/output item niche se.
 */
export function seedForging(db: DB) {
  ensureGrades(db); ensureChart(db);
  if ((db.forgingBatches ?? []).length > 0) return;
  const raw = db.items.find((i) => i.category === "Raw Material" && /kg/i.test(i.unit));
  const output = db.items.find((i) => i.category === "Semi-Finished")
    ?? db.items.find((i) => i.category === "Finished Good");
  if (!raw || !output) return;
  // Scrap / dust / bori item — na hon to banao (demo master).
  const ensureItem = (code: string, name: string, unit: string, rate: number,
    kind: "Scrap" | "Iron Dust" | "Packing", opening: number) => {
    let item = db.items.find((i) => i.code === code);
    if (!item) {
      item = {
        id: "item-" + code.toLowerCase(), code, name,
        category: kind === "Packing" ? "Bought-Out" : "Raw Material",
        unit, rate, reorderLevel: 0, reorderQty: 0, moq: 0,
        binLocation: "SCRAP-YARD", storeNumber: "Store 2",
        deliveryDays: 2, safetyStock: 0, avgDailyUse: 0,
        issueType: "Bulk", hsn: kind === "Packing" ? "6305" : "7204",
        gstRate: 18, forgingKind: kind,
      };
      db.items.push(item);
      if (opening > 0) pushLedger(db, todayISO(), item.id, "OPEN-FRG",
        "Opening Stock", opening, 0, "Forging demo opening stock");
    }
    return item;
  };
  const scrap = ensureItem("SCRAP-IRON", "Iron Scrap (Forging)", "Kg", 32, "Scrap", 450);
  const dust = ensureItem("IRON-DUST", "Iron Dust / Scale", "Kg", 9, "Iron Dust", 120);
  const bori = db.items.find((i) => /bag|box/i.test(i.name) && i.category === "Bought-Out")
    ?? ensureItem("BORI-HDPE", "HDPE Bori (Packing)", "Nos", 28, "Packing", 500);
  if (!output.weightPerPieceKg) output.weightPerPieceKg = 2.8;
  // Grade rates output item ke rate se: A pura, B 55%, C 35%.
  const base = output.rate || 500;
  for (const g of db.grades) {
    if (g.code === "A") { g.valueRate = r2(base * 0.72); g.saleRate = r2(base * 1.4); }
    if (g.code === "B") { g.valueRate = r2(base * 0.4); g.saleRate = r2(base * 0.78); }
    if (g.code === "C") { g.valueRate = r2(base * 0.25); g.saleRate = r2(base * 0.5); }
  }
  db.packingRules.push({
    id: "pack-rule-demo", itemId: output.id, packingItemId: bori.id,
    piecesPerPack: 100, ratePerPack: bori.rate || 28, active: true,
  });
  // BOM mein byproduct + packing line jodo taaki BOM auto dikhe.
  const bom = db.boms.find((b) => b.itemId === output.id);
  if (bom && !bom.lines.some((l) => l.kind === "Byproduct")) {
    bom.lines.push({ itemId: scrap.id, qtyPerUnit: 0.35, kind: "Byproduct" });
    bom.lines.push({ itemId: dust.id, qtyPerUnit: 0.08, kind: "Byproduct" });
    bom.lines.push({ itemId: bori.id, qtyPerUnit: 0.01, kind: "Packing" });
  }
  // Raw stock 700 kg se kam ho to opening badhao (demo batch chal sake).
  if (itemStockOf(db, raw.id) < 900)
    pushLedger(db, todayISO(), raw.id, "OPEN-FRG", "Opening Stock",
      1200, 0, "Forging demo raw opening");
  const gradeA = db.grades.find((g) => g.code === "A")!;
  const gradeB = db.grades.find((g) => g.code === "B")!;
  const gradeC = db.grades.find((g) => g.code === "C")!;
  // 700 kg issue: A 180 pc, B 35 pc, C 15 pc (2.8 kg/pc = 644 kg),
  // scrap 32 kg, dust 9 kg, burning 15 kg — balance pura.
  postForgingBatch(db, {
    rawItemId: raw.id, issueKg: 700,
    outputItemId: output.id,
    outputs: [
      { gradeId: gradeA.id, qty: 180 },
      { gradeId: gradeB.id, qty: 35 },
      { gradeId: gradeC.id, qty: 15 },
    ],
    scrapItemId: scrap.id, scrapKg: 32,
    dustItemId: dust.id, dustKg: 9,
    burningLossKg: 15,
    machine: db.machines?.[0], operator: db.operators?.[0],
    createdBy: "Manager",
  });
  // GSTR-2B demo: ek match, ek amount mismatch, ek sirf 2B mein.
  const sup = db.suppliers[0];
  const grnBill = db.grns.find((g) => g.billNumber);
  if (sup) {
    db.gstr2bLines.push(
      {
        id: "2b-seed-1", supplierGstin: sup.gst.toUpperCase(),
        supplierName: sup.name,
        invoiceNumber: grnBill?.billNumber ?? "DEMO/118",
        invoiceDate: todayISO(), taxableValue: 50000,
        cgst: 4500, sgst: 4500, igst: 0, totalValue: 59000,
        importedAt: todayISO(), period: "Demo",
      },
      {
        id: "2b-seed-2", supplierGstin: (db.suppliers[1]?.gst ?? sup.gst).toUpperCase(),
        supplierName: db.suppliers[1]?.name ?? sup.name,
        invoiceNumber: "DEMO/999", invoiceDate: todayISO(),
        taxableValue: 28000, cgst: 2520, sgst: 2520, igst: 0,
        totalValue: 33040, importedAt: todayISO(), period: "Demo",
      },
    );
  }
}
