import type {
  Account, AccountGroup, BankStatementLine, DB, Dispatch, FixedAsset,
  RecurringVoucher, Voucher, VoucherLine, VoucherType,
} from "./types.ts";
import { todayISO } from "./types.ts";
import { gstSplit, isInterState, r2, roundOffTo } from "./gst.ts";
import type { GstSplit } from "./gst.ts";
import { dispatchBill } from "./billing.ts";

/**
 * Full double-entry accounting engine (29 Dec 2026).
 * Pure functions — UI, server validation aur tests teeno yahi use karte
 * hain, taaki hisaab kabhi drift na ho. Har paisa paise-exact (2 decimal).
 * Posted voucher kabhi edit nahi hota — sudhaar reversal voucher se.
 */

export { gstSplit, isInterState, r2, roundOffTo };
export type { GstSplit };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00")) / 86400000);
const addDays = (iso: string, days: number) => {
  const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

/* ---------------- Chart of Accounts ---------------- */

type SeedAccount = [string, string, AccountGroup, string];
export const DEFAULT_ACCOUNTS: SeedAccount[] = [
  ["1001", "Cash in Hand", "Assets", "Cash & Bank"],
  ["1002", "Bank — Current Account", "Assets", "Cash & Bank"],
  ["1101", "Sundry Debtors", "Assets", "Current Assets"],
  ["1201", "Raw Material Stock", "Assets", "Stock"],
  ["1202", "Work in Progress (WIP)", "Assets", "Stock"],
  ["1203", "Finished Goods Stock", "Assets", "Stock"],
  ["1204", "Scrap & Iron Dust Stock", "Assets", "Stock"],
  ["1205", "Packing Material Stock", "Assets", "Stock"],
  ["1301", "GST Input — CGST", "Assets", "GST"],
  ["1302", "GST Input — SGST", "Assets", "GST"],
  ["1303", "GST Input — IGST", "Assets", "GST"],
  ["1401", "TDS Receivable", "Assets", "Current Assets"],
  ["1501", "Plant & Machinery", "Assets", "Fixed Assets"],
  ["1502", "Accumulated Depreciation", "Assets", "Fixed Assets"],
  ["2001", "Sundry Creditors", "Liabilities", "Current Liabilities"],
  ["2101", "GST Output — CGST", "Liabilities", "GST"],
  ["2102", "GST Output — SGST", "Liabilities", "GST"],
  ["2103", "GST Output — IGST", "Liabilities", "GST"],
  ["2201", "TDS Payable", "Liabilities", "Current Liabilities"],
  ["2301", "Salary & Wages Payable", "Liabilities", "Current Liabilities"],
  ["2401", "Job-Work Payable", "Liabilities", "Current Liabilities"],
  ["2501", "Customer Advance Received", "Liabilities", "Current Liabilities"],
  ["3001", "Owner Capital", "Capital", "Capital"],
  ["3002", "Opening Balance Equity", "Capital", "Capital"],
  ["4001", "Sales", "Income", "Direct Income"],
  ["4002", "Job-Work Income", "Income", "Direct Income"],
  ["4003", "Scrap Sales", "Income", "Other Income"],
  ["4005", "Rejection / B-Grade Sales", "Income", "Direct Income"],
  ["4004", "Discount Received", "Income", "Other Income"],
  ["5001", "Purchase — Raw Material", "Expense", "Direct Expense"],
  ["5002", "Cost of Goods Sold (COGS)", "Expense", "Direct Expense"],
  ["5003", "Job-Work Charges", "Expense", "Direct Expense"],
  ["5004", "Wages", "Expense", "Direct Expense"],
  ["5005", "Power & Fuel", "Expense", "Direct Expense"],
  ["5006", "Freight & Transport Inward", "Expense", "Direct Expense"],
  ["5007", "Burning Loss (Forging)", "Expense", "Direct Expense"],
  ["5008", "Packing Expense (Bag/Box)", "Expense", "Direct Expense"],
  ["5009", "Grade Downgrade / Rejection Loss", "Expense", "Direct Expense"],
  ["5010", "Die Expense / Re-sinking", "Expense", "Direct Expense"],
  ["5011", "Cutting Charges", "Expense", "Direct Expense"],
  ["5012", "Material Consumption / Stores Expense", "Expense", "Direct Expense"],
  ["2601", "Freight Payable", "Liabilities", "Current Liabilities"],
  ["6001", "Rent", "Expense", "Indirect Expense"],
  ["6002", "Salary — Office", "Expense", "Indirect Expense"],
  ["6003", "Transport & Delivery", "Expense", "Indirect Expense"],
  ["6004", "Discount Allowed", "Expense", "Indirect Expense"],
  ["6005", "Depreciation", "Expense", "Indirect Expense"],
  ["6006", "Repairs & Maintenance", "Expense", "Indirect Expense"],
  ["6007", "Office & Admin Expense", "Expense", "Indirect Expense"],
  ["6008", "Round Off", "Expense", "Indirect Expense"],
  ["6009", "Bank Charges & Interest", "Expense", "Indirect Expense"],
];

export function defaultAccounts(): Account[] {
  return DEFAULT_ACCOUNTS.map(([code, name, group, subGroup]) => ({
    id: "acc-" + code, code, name, group, subGroup,
    openingDebit: 0, openingCredit: 0, isSystem: true,
  }));
}
export const accByCode = (db: DB, code: string) =>
  (db.accounts ?? []).find((a) => a.code === code && !a.deleted);
export const accById = (db: DB, id?: string) =>
  (db.accounts ?? []).find((a) => a.id === id);
export const accName = (db: DB, id?: string) => accById(db, id)?.name ?? id ?? "";

/** Supplier/customer/job-worker ke liye party account — na ho to banao. */
export function ensurePartyAccount(
  db: DB, partyType: "Supplier" | "Customer" | "Job Worker",
  partyId: string, name: string, gstin = ""
): Account {
  db.accounts = db.accounts ?? [];
  const found = db.accounts.find((a) => a.partyType === partyType && a.partyId === partyId && !a.deleted);
  if (found) return found;
  const prefix = partyType === "Supplier" ? "21" : partyType === "Customer" ? "11" : "24";
  const used = new Set(db.accounts.map((a) => a.code));
  let n = 100;
  while (used.has(prefix + String(n))) n++;
  const acc: Account = {
    id: "acc-party-" + uid(), code: prefix + String(n), name,
    group: partyType === "Customer" ? "Assets" : "Liabilities",
    subGroup: partyType === "Customer" ? "Sundry Debtors"
      : partyType === "Supplier" ? "Sundry Creditors" : "Job-Work Payable",
    openingDebit: 0, openingCredit: 0, partyType, partyId,
    gstin: gstin || undefined, creditDays: 30,
  };
  db.accounts.push(acc);
  return acc;
}

/** Chart + party accounts maujood rakho (purana data migrate). */
export function ensureChart(db: DB) {
  if (!Array.isArray(db.accounts)) db.accounts = [];
  if (db.accounts.length === 0) db.accounts = defaultAccounts();
  // Naye system account purane chart mein bhi aa jayein (jaise Customer Advance).
  for (const acc of defaultAccounts())
    if (!db.accounts.some((a) => a.code === acc.code)) db.accounts.push(acc);
  for (const s of db.suppliers ?? []) if (!s.deleted) ensurePartyAccount(db, "Supplier", s.id, s.name, s.gst);
  for (const c of db.customers ?? []) if (!c.deleted) ensurePartyAccount(db, "Customer", c.id, c.name, c.gst);
  const workers = new Set<string>();
  for (const ch of db.challans ?? [])
    if (ch.partyType === "Job Worker") workers.add(ch.partyName);
  for (const w of workers) ensurePartyAccount(db, "Job Worker", "jw-" + w, w);
}

/* ---------------- GST / TDS / round-off ---------------- */

export const tdsOn = (amount: number, ratePct: number) => r2(amount * ratePct / 100);

/* ---------------- Voucher building ---------------- */

export const VOUCHER_PREFIX: Record<VoucherType, string> = {
  "Journal": "JV", "Payment": "PV", "Receipt": "RV", "Contra": "CV",
  "Sales Invoice": "SI", "Purchase Invoice": "PI",
  "Debit Note": "DN", "Credit Note": "CN",
};
export function nextVoucherNumber(db: DB, type: VoucherType): string {
  const prefix = VOUCHER_PREFIX[type];
  db.counters[prefix] = (db.counters[prefix] || 0) + 1;
  return `${prefix}-${String(db.counters[prefix]).padStart(3, "0")}`;
}
const L = (accountId: string, debit: number, credit: number, extra?: Partial<VoucherLine>): VoucherLine =>
  ({ accountId, debit: r2(debit), credit: r2(credit), ...extra });

/** Sales invoice lines: Dr Party (total), Cr Sales, Cr GST output, round-off. */
export function salesInvoiceLines(db: DB, party: Account, taxable: number,
  gstRate: number, interState: boolean): VoucherLine[] {
  const g = gstSplit(taxable, gstRate, interState);
  const { rounded, roundOff } = roundOffTo(g.total);
  const lines: VoucherLine[] = [
    L(party.id, rounded, 0),
    L(accByCode(db, "4001")!.id, 0, g.taxable, { gstRate }),
  ];
  if (g.cgst) lines.push(L(accByCode(db, "2101")!.id, 0, g.cgst, { gstRate }));
  if (g.sgst) lines.push(L(accByCode(db, "2102")!.id, 0, g.sgst, { gstRate }));
  if (g.igst) lines.push(L(accByCode(db, "2103")!.id, 0, g.igst, { gstRate }));
  if (roundOff > 0) lines.push(L(accByCode(db, "6008")!.id, 0, roundOff, { note: "Round off" }));
  if (roundOff < 0) lines.push(L(accByCode(db, "6008")!.id, -roundOff, 0, { note: "Round off" }));
  return lines;
}
/** Maal kis stock khaate mein hai: dabbe packing stock, scrap apna, baaki raw stock.
 *  Consumable bhi stock hai; uska kharcha issue karne par chadhta hai (StockIssueDaily). */
export const purchaseAccountOf = (item?: { category: string; forgingKind?: string }) =>
  item?.forgingKind === "Packing" ? "1205" : item?.forgingKind ? "1204"
    : item?.category === "Finished Good" ? "1203" : "1201";
/** Purchase invoice lines: Dr Purchase/Stock, Dr GST input, Cr Party. TDS ho to Cr TDS Payable. */
export function purchaseInvoiceLines(db: DB, party: Account, taxable: number,
  gstRate: number, interState: boolean, opts: { stock?: boolean; tdsRate?: number; account?: string } = {}): VoucherLine[] {
  const g = gstSplit(taxable, gstRate, interState);
  const tds = opts.tdsRate ? tdsOn(g.taxable, opts.tdsRate) : 0;
  const { rounded, roundOff } = roundOffTo(r2(g.total - tds));
  const lines: VoucherLine[] = [
    L(accByCode(db, opts.account ?? (opts.stock ? "1201" : "5001"))!.id, g.taxable, 0, { gstRate }),
  ];
  if (g.cgst) lines.push(L(accByCode(db, "1301")!.id, g.cgst, 0, { gstRate }));
  if (g.sgst) lines.push(L(accByCode(db, "1302")!.id, g.sgst, 0, { gstRate }));
  if (g.igst) lines.push(L(accByCode(db, "1303")!.id, g.igst, 0, { gstRate }));
  if (roundOff > 0) lines.push(L(accByCode(db, "6008")!.id, roundOff, 0, { note: "Round off" }));
  if (roundOff < 0) lines.push(L(accByCode(db, "6008")!.id, 0, -roundOff, { note: "Round off" }));
  lines.push(L(party.id, 0, rounded));
  if (tds) lines.push(L(accByCode(db, "2201")!.id, 0, tds, { note: `TDS ${opts.tdsRate}%` }));
  return lines;
}

export function validateVoucher(db: DB, v: Voucher): string | null {
  if (!v.date || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return `${v.number}: date is not valid.`;
  if (!v.lines || v.lines.length < 2) return `${v.number}: at least 2 lines are required (debit + credit).`;
  let dr = 0, cr = 0;
  for (const line of v.lines) {
    if (!accById(db, line.accountId)) return `${v.number}: account not found on a line.`;
    if (!Number.isFinite(line.debit) || !Number.isFinite(line.credit) || line.debit < 0 || line.credit < 0)
      return `${v.number}: amount is invalid.`;
    if (line.debit > 0 && line.credit > 0)
      return `${v.number}: a line cannot have both debit and credit.`;
    if (line.debit === 0 && line.credit === 0)
      return `${v.number}: remove the empty line.`;
    dr = r2(dr + line.debit); cr = r2(cr + line.credit);
  }
  if (Math.abs(dr - cr) > 0.005)
    return `${v.number}: Debit ${dr} and Credit ${cr} do not match — the voucher cannot be saved.`;
  if (dr <= 0) return `${v.number}: voucher amount is 0.`;
  return null;
}
export const voucherTotal = (v: Voucher) => r2(v.lines.reduce((s, l) => s + l.debit, 0));

/** Posted voucher ka reversal — debit/credit ulta, original Reversed mark. */
export function reversalVoucher(db: DB, original: Voucher, date = todayISO(), by = ""): Voucher {
  return {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Journal"),
    type: "Journal", date, partyAccountId: original.partyAccountId,
    narration: `Reversal of ${original.number} (${original.type}) — ${original.narration}`,
    lines: original.lines.map((l) => L(l.accountId, l.credit, l.debit, { note: `Reversal ${original.number}` })),
    status: "Posted", source: "Reversal", sourceId: original.id,
    reversalOf: original.id, createdBy: by || undefined, postedBy: by || undefined,
  };
}

/* ---------------- Balances / Ledger / Reports ---------------- */

export interface AccountBalance {
  account: Account; debit: number; credit: number;
  /** Signed: + matlab debit balance, − matlab credit balance. */
  balance: number;
}
export function accountBalances(db: DB, from?: string, to?: string): AccountBalance[] {
  const map = new Map<string, { debit: number; credit: number }>();
  for (const a of db.accounts ?? [])
    map.set(a.id, { debit: r2(a.openingDebit || 0), credit: r2(a.openingCredit || 0) });
  for (const v of db.vouchers ?? []) {
    if (v.status === "Draft") continue;
    if (from && v.date < from) continue;
    if (to && v.date > to) continue;
    for (const l of v.lines) {
      const cur = map.get(l.accountId) ?? { debit: 0, credit: 0 };
      cur.debit = r2(cur.debit + l.debit); cur.credit = r2(cur.credit + l.credit);
      map.set(l.accountId, cur);
    }
  }
  return (db.accounts ?? []).filter((a) => !a.deleted).map((account) => {
    const { debit, credit } = map.get(account.id) ?? { debit: 0, credit: 0 };
    return { account, debit, credit, balance: r2(debit - credit) };
  });
}
export const balanceOf = (db: DB, code: string) =>
  accountBalances(db).find((b) => b.account.code === code)?.balance ?? 0;

export interface LedgerRow {
  voucherId: string; number: string; type: VoucherType; date: string;
  narration: string; debit: number; credit: number; running: number;
}
export function accountLedger(db: DB, accountId: string, from?: string, to?: string) {
  const acc = accById(db, accountId);
  let opening = acc ? r2((acc.openingDebit || 0) - (acc.openingCredit || 0)) : 0;
  const rows: LedgerRow[] = [];
  const vouchers = (db.vouchers ?? [])
    .filter((v) => v.status !== "Draft")
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  for (const v of vouchers) {
    for (const l of v.lines.filter((x) => x.accountId === accountId)) {
      if (from && v.date < from) { opening = r2(opening + l.debit - l.credit); continue; }
      if (to && v.date > to) continue;
      rows.push({
        voucherId: v.id, number: v.number, type: v.type, date: v.date,
        narration: v.narration, debit: l.debit, credit: l.credit, running: 0,
      });
    }
  }
  let running = opening;
  for (const r of rows) { running = r2(running + r.debit - r.credit); r.running = running; }
  return { opening, rows, closing: running };
}

export function trialBalance(db: DB, to?: string) {
  const rows = accountBalances(db, undefined, to)
    .filter((b) => b.balance !== 0)
    .map((b) => ({
      account: b.account,
      debit: b.balance > 0 ? b.balance : 0,
      credit: b.balance < 0 ? -b.balance : 0,
    }));
  const totalDebit = r2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = r2(rows.reduce((s, r) => s + r.credit, 0));
  return { rows, totalDebit, totalCredit, tallied: Math.abs(totalDebit - totalCredit) < 0.01 };
}

export function profitLoss(db: DB, from?: string, to?: string) {
  const bals = accountBalances(db, from, to);
  // Opening balance P&L mein nahi aata — sirf period ki movement.
  const period = (b: AccountBalance) => r2(b.balance -
    ((b.account.openingDebit || 0) - (b.account.openingCredit || 0)));
  const income = bals.filter((b) => b.account.group === "Income")
    .map((b) => ({ account: b.account, amount: r2(-period(b)) })).filter((x) => x.amount !== 0);
  const expense = bals.filter((b) => b.account.group === "Expense")
    .map((b) => ({ account: b.account, amount: period(b) })).filter((x) => x.amount !== 0);
  const totalIncome = r2(income.reduce((s, x) => s + x.amount, 0));
  const totalExpense = r2(expense.reduce((s, x) => s + x.amount, 0));
  const sales = income.filter((x) => x.account.code === "4001").reduce((s, x) => s + x.amount, 0);
  const cogs = expense.filter((x) => x.account.code === "5002").reduce((s, x) => s + x.amount, 0);
  const grossProfit = r2(sales - cogs);
  return {
    income, expense, totalIncome, totalExpense,
    netProfit: r2(totalIncome - totalExpense),
    sales: r2(sales), cogs: r2(cogs), grossProfit,
    grossMarginPct: sales > 0 ? r2(grossProfit / sales * 100) : 0,
    netMarginPct: totalIncome > 0 ? r2((totalIncome - totalExpense) / totalIncome * 100) : 0,
  };
}

export function balanceSheet(db: DB, to?: string) {
  const bals = accountBalances(db, undefined, to);
  const pl = profitLoss(db, undefined, to);
  const pick = (group: AccountGroup) => bals.filter((b) => b.account.group === group);
  const assets = pick("Assets").map((b) => ({ account: b.account, amount: b.balance }))
    .filter((x) => x.amount !== 0);
  const liabilities = pick("Liabilities").map((b) => ({ account: b.account, amount: r2(-b.balance) }))
    .filter((x) => x.amount !== 0);
  const capital = pick("Capital").map((b) => ({ account: b.account, amount: r2(-b.balance) }))
    .filter((x) => x.amount !== 0);
  const totalAssets = r2(assets.reduce((s, x) => s + x.amount, 0));
  const totalLiabilities = r2(liabilities.reduce((s, x) => s + x.amount, 0));
  const totalCapital = r2(capital.reduce((s, x) => s + x.amount, 0));
  const liabSide = r2(totalLiabilities + totalCapital + pl.netProfit);
  return {
    assets, liabilities, capital, totalAssets, totalLiabilities, totalCapital,
    netProfit: pl.netProfit, liabSide,
    tallied: Math.abs(totalAssets - liabSide) < 0.01,
    difference: r2(totalAssets - liabSide),
  };
}

/** Basic cash flow: cash+bank ki movement operating/investing/financing mein baanti. */
export function cashFlow(db: DB, from?: string, to?: string) {
  const cashIds = new Set((db.accounts ?? [])
    .filter((a) => a.subGroup === "Cash & Bank").map((a) => a.id));
  let operating = 0, investing = 0, financing = 0, inflow = 0, outflow = 0;
  for (const v of db.vouchers ?? []) {
    if (v.status === "Draft") continue;
    if (from && v.date < from) continue;
    if (to && v.date > to) continue;
    const cashMove = r2(v.lines.filter((l) => cashIds.has(l.accountId))
      .reduce((s, l) => s + l.debit - l.credit, 0));
    if (cashMove === 0) continue;
    if (cashMove > 0) inflow = r2(inflow + cashMove); else outflow = r2(outflow - cashMove);
    const otherGroups = v.lines.filter((l) => !cashIds.has(l.accountId))
      .map((l) => accById(db, l.accountId)?.group);
    if (otherGroups.includes("Capital")) financing = r2(financing + cashMove);
    else if (v.lines.some((l) => accById(db, l.accountId)?.subGroup === "Fixed Assets"))
      investing = r2(investing + cashMove);
    else operating = r2(operating + cashMove);
  }
  return { operating, investing, financing, inflow, outflow, net: r2(operating + investing + financing) };
}

export function dayBook(db: DB, from?: string, to?: string) {
  return (db.vouchers ?? [])
    .filter((v) => (!from || v.date >= from) && (!to || v.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

export function gstSummary(db: DB, from?: string, to?: string) {
  const inRange = (v: Voucher) => v.status !== "Draft" &&
    (!from || v.date >= from) && (!to || v.date <= to);
  const sum = (code: string, side: "debit" | "credit") => {
    const acc = accByCode(db, code);
    if (!acc) return 0;
    return r2((db.vouchers ?? []).filter(inRange)
      .flatMap((v) => v.lines).filter((l) => l.accountId === acc.id)
      .reduce((s, l) => s + l[side], 0));
  };
  const output = {
    cgst: r2(sum("2101", "credit") - sum("2101", "debit")),
    sgst: r2(sum("2102", "credit") - sum("2102", "debit")),
    igst: r2(sum("2103", "credit") - sum("2103", "debit")),
  };
  const input = {
    cgst: r2(sum("1301", "debit") - sum("1301", "credit")),
    sgst: r2(sum("1302", "debit") - sum("1302", "credit")),
    igst: r2(sum("1303", "debit") - sum("1303", "credit")),
  };
  const totalOutput = r2(output.cgst + output.sgst + output.igst);
  const totalInput = r2(input.cgst + input.sgst + input.igst);
  return { output, input, totalOutput, totalInput, netPayable: r2(totalOutput - totalInput) };
}

/* ---------------- Outstanding ageing (FIFO allocation) ---------------- */

export interface OutstandingRow {
  account: Account; total: number;
  buckets: { "0-30": number; "31-60": number; "61-90": number; "90+": number };
  oldestDays: number; dueSoon: number; overdue: number;
}
const bucketOf = (days: number): keyof OutstandingRow["buckets"] =>
  days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";

/**
 * Party-wise outstanding: invoice vouchers ki bakaya rakam, payment/receipt
 * FIFO se sabse purane bill par pehle kat-ti hai. Ageing bill ki date se.
 */
export function outstanding(db: DB, kind: "receivable" | "payable", today = todayISO()): OutstandingRow[] {
  // Job worker ka bill bhi dena hai: wo bhi payable mein.
  const types = kind === "receivable" ? ["Customer"] : ["Supplier", "Job Worker"];
  const rows: OutstandingRow[] = [];
  for (const acc of (db.accounts ?? []).filter((a) => types.includes(a.partyType ?? "") && !a.deleted)) {
    const vouchers = (db.vouchers ?? [])
      .filter((v) => v.status !== "Draft" && v.partyAccountId === acc.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    // Bill = party line debit (receivable) / credit (payable); settlement ulta.
    const bills: { date: string; dueDate: string; amount: number }[] = [];
    let settled = 0;
    for (const v of vouchers) {
      const partyLine = v.lines.filter((l) => l.accountId === acc.id)
        .reduce((s, l) => s + (kind === "receivable" ? l.debit - l.credit : l.credit - l.debit), 0);
      if (partyLine > 0) bills.push({
        date: v.date, dueDate: v.dueDate ?? addDays(v.date, acc.creditDays ?? 30),
        amount: r2(partyLine),
      });
      else settled = r2(settled - partyLine);
    }
    const opening = kind === "receivable"
      ? r2((acc.openingDebit || 0) - (acc.openingCredit || 0))
      : r2((acc.openingCredit || 0) - (acc.openingDebit || 0));
    if (opening > 0) bills.unshift({ date: addDays(today, -45), dueDate: addDays(today, -15), amount: opening });
    // FIFO: settlement sabse purane bill se kata.
    let remaining = settled;
    const open = bills.map((b) => {
      const cut = Math.min(b.amount, Math.max(0, remaining));
      remaining = r2(remaining - cut);
      return { ...b, amount: r2(b.amount - cut) };
    }).filter((b) => b.amount > 0.005);
    const total = r2(open.reduce((s, b) => s + b.amount, 0));
    if (total <= 0) continue;
    const buckets = { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 } as OutstandingRow["buckets"];
    let overdue = 0, dueSoon = 0;
    for (const b of open) {
      buckets[bucketOf(Math.max(0, daysBetween(b.date, today)))] =
        r2(buckets[bucketOf(Math.max(0, daysBetween(b.date, today)))] + b.amount);
      if (b.dueDate < today) overdue = r2(overdue + b.amount);
      else if (daysBetween(today, b.dueDate) <= 7) dueSoon = r2(dueSoon + b.amount);
    }
    rows.push({
      account: acc, total, buckets, overdue, dueSoon,
      oldestDays: Math.max(...open.map((b) => Math.max(0, daysBetween(b.date, today)))),
    });
  }
  return rows.sort((a, b) => b.overdue - a.overdue || b.total - a.total);
}

/** Supplier payment-due — Owner Control row ke liye. */
export function paymentDue(db: DB, today = todayISO()) {
  const rows = outstanding(db, "payable", today);
  return {
    rows,
    totalPayable: r2(rows.reduce((s, r) => s + r.total, 0)),
    overdue: r2(rows.reduce((s, r) => s + r.overdue, 0)),
    dueSoon: r2(rows.reduce((s, r) => s + r.dueSoon, 0)),
    overdueCount: rows.filter((r) => r.overdue > 0).length,
  };
}
export function receivableDue(db: DB, today = todayISO()) {
  const rows = outstanding(db, "receivable", today);
  return {
    rows,
    totalReceivable: r2(rows.reduce((s, r) => s + r.total, 0)),
    overdue: r2(rows.reduce((s, r) => s + r.overdue, 0)),
    overdueCount: rows.filter((r) => r.overdue > 0).length,
  };
}

export function ratioCards(db: DB, today = todayISO()) {
  const pl = profitLoss(db);
  const bals = accountBalances(db);
  const sumGroup = (pred: (b: AccountBalance) => boolean) =>
    r2(bals.filter(pred).reduce((s, b) => s + b.balance, 0));
  const currentAssets = sumGroup((b) => b.account.group === "Assets" &&
    b.account.subGroup !== "Fixed Assets");
  const currentLiabilities = r2(-sumGroup((b) => b.account.group === "Liabilities"));
  const recv = receivableDue(db, today).totalReceivable;
  const pay = paymentDue(db, today).totalPayable;
  const purchases = r2((db.vouchers ?? [])
    .filter((v) => v.status !== "Draft" && v.type === "Purchase Invoice")
    .reduce((sum, v) => sum + voucherTotal(v), 0));
  // Jitne din ka hisaab hai utne hi din se: teen mahine ki sale ko saal ka mat maano.
  const first = (db.vouchers ?? []).reduce((d, v) => (v.status !== "Draft" && v.date < d ? v.date : d), today);
  const days = Math.max(30, daysBetween(first, today) + 1);
  return {
    grossMarginPct: pl.grossMarginPct, netMarginPct: pl.netMarginPct,
    currentRatio: currentLiabilities > 0 ? r2(currentAssets / currentLiabilities) : 0,
    debtorDays: pl.sales > 0 ? Math.round(recv / pl.sales * days) : 0,
    creditorDays: purchases > 0 ? Math.round(pay / purchases * days) : 0,
    cash: balanceOf(db, "1001"), bank: balanceOf(db, "1002"),
    receivable: recv, payable: pay,
  };
}

/* ---------------- Depreciation ---------------- */

/** Ek saal ka depreciation: WDV = book value × rate, SLM = (cost−salvage) × rate. */
export function depreciationForYear(asset: FixedAsset, yearsElapsed: number): number {
  if (asset.method === "SLM")
    return r2(Math.max(0, asset.cost - (asset.salvageValue ?? 0)) * asset.ratePct / 100);
  let book = asset.cost;
  for (let y = 0; y < yearsElapsed; y++) book = r2(book - book * asset.ratePct / 100);
  return r2(Math.min(book - (asset.salvageValue ?? 0), book * asset.ratePct / 100));
}
export function assetBookValue(asset: FixedAsset, asOf = todayISO()): number {
  const years = Math.max(0, Math.floor(daysBetween(asset.purchaseDate, asOf) / 365));
  let book = asset.cost;
  for (let y = 0; y < years; y++) book = r2(book - depreciationForYear(asset, y));
  return Math.max(asset.salvageValue ?? 0, r2(book));
}

/* ---------------- Bank reconciliation ---------------- */

export function parseBankCsv(text: string): BankStatementLine[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: BankStatementLine[] = [];
  for (const line of lines) {
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    const dateCell = cells.find((c) => /^\d{4}-\d{2}-\d{2}$/.test(c) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(c));
    if (!dateCell) continue; // header / junk row
    let iso = dateCell;
    if (!/^\d{4}-/.test(dateCell)) {
      const [d1, m1, y1] = dateCell.split(/[-/]/);
      iso = `${y1.length === 2 ? "20" + y1 : y1}-${m1.padStart(2, "0")}-${d1.padStart(2, "0")}`;
    }
    const nums = cells.filter((c) => c !== dateCell)
      .map((c) => Number(c.replace(/[₹,\s]/g, ""))).filter((n) => Number.isFinite(n));
    const narration = cells.filter((c) => c !== dateCell && Number.isNaN(Number(c.replace(/[₹,\s]/g, ""))))
      .join(" ").slice(0, 120) || "Bank entry";
    // Aakhri number balance hota hai aksar; pehle do debit/credit.
    const debit = nums.length >= 2 ? Math.abs(nums[0]) : 0;
    const credit = nums.length >= 2 ? Math.abs(nums[1]) : Math.abs(nums[0] ?? 0);
    if (debit === 0 && credit === 0) continue;
    out.push({
      id: "bank-" + uid(), date: iso, narration,
      debit: r2(debit), credit: r2(credit),
      balance: nums.length >= 3 ? nums[2] : undefined,
      importedAt: todayISO(),
    });
  }
  return out;
}
/** Amount + date (±3 din) par match suggestion. */
export function bankMatchSuggestions(db: DB, line: BankStatementLine) {
  const bankAcc = accByCode(db, "1002");
  if (!bankAcc) return [];
  const amount = line.credit > 0 ? line.credit : -line.debit;
  return (db.vouchers ?? [])
    .filter((v) => v.status !== "Draft")
    .map((v) => {
      const bankMove = r2(v.lines.filter((l) => l.accountId === bankAcc.id)
        .reduce((s, l) => s + l.debit - l.credit, 0));
      return { voucher: v, bankMove, dayDiff: Math.abs(daysBetween(line.date, v.date)) };
    })
    .filter((x) => Math.abs(x.bankMove - amount) < 0.01 && x.dayDiff <= 3)
    .sort((a, b) => a.dayDiff - b.dayDiff)
    .map((x) => x.voucher);
}

/* ---------------- Month-end checklist ---------------- */

export function monthEndChecklist(db: DB, today = todayISO()) {
  const drafts = (db.vouchers ?? []).filter((v) => v.status === "Draft");
  const cash = balanceOf(db, "1001");
  const bank = balanceOf(db, "1002");
  const gst = gstSummary(db);
  const tb = trialBalance(db);
  const bs = balanceSheet(db);
  const pay = paymentDue(db, today);
  const unmatchedBank = (db.bankStatementLines ?? []).filter((l) => !l.matchedVoucherId);
  return [
    { key: "drafts", ok: drafts.length === 0, label: `Unposted draft voucher: ${drafts.length}`,
      detail: drafts.map((d) => d.number).join(", ") || "All posted" },
    { key: "cash", ok: cash >= 0, label: `Cash balance ${cash < 0 ? "is NEGATIVE" : "is OK"}`,
      detail: `Cash ₹${cash.toLocaleString("en-IN")}` },
    { key: "bank", ok: bank >= 0, label: `Bank balance ${bank < 0 ? "is NEGATIVE / OD" : "is OK"}`,
      detail: `Bank ₹${bank.toLocaleString("en-IN")}` },
    { key: "trial", ok: tb.tallied, label: "Trial Balance tally",
      detail: `Debit ₹${tb.totalDebit.toLocaleString("en-IN")} = Credit ₹${tb.totalCredit.toLocaleString("en-IN")}` },
    { key: "bs", ok: bs.tallied, label: "Balance Sheet tally (Assets = Liabilities + Capital + Profit)",
      detail: bs.tallied ? "Tallied" : `Difference ₹${bs.difference.toLocaleString("en-IN")}` },
    { key: "gst", ok: gst.netPayable >= 0, label: "GST net payable",
      detail: `Output ₹${gst.totalOutput.toLocaleString("en-IN")} − Input ₹${gst.totalInput.toLocaleString("en-IN")} = ₹${gst.netPayable.toLocaleString("en-IN")}${gst.netPayable < 0 ? " (input is higher — check refund/adjustment)" : ""}` },
    { key: "paydue", ok: pay.overdue === 0, label: `Supplier payment overdue: ₹${pay.overdue.toLocaleString("en-IN")}`,
      detail: pay.overdueCount ? `${pay.overdueCount} supplier payment(s) overdue` : "Nothing overdue" },
    { key: "bankrec", ok: unmatchedBank.length === 0,
      label: `Bank statement unmatched lines: ${unmatchedBank.length}`,
      detail: unmatchedBank.length ? "Match in Accounts → Bank Rec" : "All matched" },
  ];
}

/* ---------------- Autonomous drafts ---------------- */

const hasDraftFor = (db: DB, source: string, sourceId: string) =>
  (db.vouchers ?? []).some((v) => v.source === source && v.sourceId === sourceId);

/** Ek dispatch ka bill inme se kisi ek source se banta hai. Purane data mein
 *  forging sale "GradeSale"/"RejectionResale" likhti thi — woh bhi gina jaata hai. */
export const DISPATCH_SALE_SOURCES = ["Dispatch", "GradeSale", "RejectionResale"];
export const saleVoucherFor = (db: DB, dispatchId: string) => (db.vouchers ?? []).find((v) =>
  v.sourceId === dispatchId && DISPATCH_SALE_SOURCES.includes(v.source ?? ""));

const scrapKind = (db: DB, itemId: string) =>
  ["Scrap", "Iron Dust"].includes(db.items.find((i) => i.id === itemId)?.forgingKind ?? "");
/** Ek piece ki lagat. Job card se bane maal ki asli lagat uske batch se, isi heat ki. */
export function unitCost(db: DB, l: Dispatch["lines"][0]): number {
  const made = l.heatNumber ? (db.forgingBatches ?? []).filter((b) => b.jobCard && b.heatNumber === l.heatNumber && b.outputItemId === l.itemId)
    .flatMap((b) => b.outputs).filter((o) => o.gradeId === l.gradeId) : [];
  const qty = made.reduce((s, o) => s + o.qty, 0), value = made.reduce((s, o) => s + o.value, 0);
  if (qty > 0 && value > 0) return value / qty;
  // Warna us grade ke maal ki ausat keemat jis par wo stock mein aaya: B ka maal A ke bhaav nahi nikalta.
  const came = l.gradeId ? (db.gradeStock ?? []).filter((e) => e.itemId === l.itemId && e.gradeId === l.gradeId && e.qtyIn > 0 && e.valueRate > 0) : [];
  const pcs = came.reduce((s, e) => s + e.qtyIn, 0);
  return (pcs > 0 ? came.reduce((s, e) => s + e.qtyIn * e.valueRate, 0) / pcs : 0)
    || db.items.find((i) => i.id === l.itemId)?.rate || 0;
}

/** Tax invoice ka Sales Invoice voucher: rate-wise lines, rejection grade alag account. */
function dispatchSaleVoucher(db: DB, dsp: Dispatch): Voucher | null {
  const customer = db.customers.find((c) => c.id === dsp.customerId);
  if (!customer) return null;
  const { invoice: inv, missingRates } = dispatchBill(db, dsp);
  if (missingRates.length || inv.total <= 0) return null; // rate ka andaaza nahi lagate
  const party = ensurePartyAccount(db, "Customer", customer.id, customer.name, customer.gst);
  const acc = (code: string) => accByCode(db, code)!.id;
  const isScrap = (itemId: string) => scrapKind(db, itemId);
  const isRejection = (gradeId?: string) => !!(db.grades ?? []).find((g) => g.id === gradeId)?.isRejection;
  const lines: VoucherLine[] = [];
  if (inv.total > inv.advance) lines.push(L(party.id, inv.total - inv.advance, 0));
  if (inv.advance > 0) lines.push(L(acc("2501"), inv.advance, 0, { note: "Advance adjusted" }));
  const groups = new Map<string, { code: string; gstRate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of inv.lines) {
    const code = isScrap(l.itemId) ? "4003" : isRejection(l.gradeId) ? "4005" : "4001";
    const g = groups.get(`${code}|${l.gstRate}`) ?? { code, gstRate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    for (const k of ["taxable", "cgst", "sgst", "igst"] as const) g[k] = r2(g[k] + l[k]);
    groups.set(`${code}|${l.gstRate}`, g);
  }
  for (const g of groups.values())
    for (const [code, amount] of [[g.code, g.taxable], ["2101", g.cgst], ["2102", g.sgst], ["2103", g.igst]] as const)
      if (amount > 0) lines.push(L(acc(code), 0, amount, { gstRate: g.gstRate }));
  if (inv.roundOff > 0) lines.push(L(acc("6008"), 0, inv.roundOff, { note: "Round off" }));
  if (inv.roundOff < 0) lines.push(L(acc("6008"), -inv.roundOff, 0, { note: "Round off" }));
  const date = dsp.invoicedDate ?? dsp.date;
  return {
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Sales Invoice"),
    type: "Sales Invoice", date, partyAccountId: party.id,
    narration: `Tax invoice ${dsp.invoiceNumber ?? "-"} (${dsp.number}) — ${customer.name}`,
    lines, status: "Draft", source: "Dispatch", sourceId: dsp.id,
    dueDate: addDays(date, party.creditDays ?? 30),
  };
}

/** Invoice wale dispatch ke voucher draft banao — jo ban chuka hai woh dobara nahi. */
export function pushDispatchVouchers(db: DB, dsp: Dispatch): Voucher[] {
  const made: Voucher[] = [];
  const push = (v: Voucher | null) => {
    if (v && !validateVoucher(db, v)) { db.vouchers.unshift(v); made.push(v); }
  };
  if (!saleVoucherFor(db, dsp.id)) push(dispatchSaleVoucher(db, dsp));
  const hasCogs = ["DispatchCOGS", "GradeSaleCOGS"].some((s) => hasDraftFor(db, s, dsp.id));
  const costOf = (scrap: boolean) => r2(dsp.lines.filter((l) => scrapKind(db, l.itemId) === scrap)
    .reduce((s, l) => s + l.qty * unitCost(db, l), 0));
  const finished = costOf(false), scrap = costOf(true), cogs = r2(finished + scrap);
  if (!hasCogs && cogs > 0) push({
    id: "vch-" + uid(), number: nextVoucherNumber(db, "Journal"),
    type: "Journal", date: dsp.invoicedDate ?? dsp.date,
    narration: `Auto COGS: ${dsp.number} — ${finished ? "finished goods" : "scrap"} cost`,
    lines: [L(accByCode(db, "5002")!.id, cogs, 0),
      ...(finished ? [L(accByCode(db, "1203")!.id, 0, finished)] : []),
      ...(scrap ? [L(accByCode(db, "1204")!.id, 0, scrap)] : [])],
    status: "Draft", source: "DispatchCOGS", sourceId: dsp.id,
  });
  return made;
}

/** Auto bane draft ke source — auto-post setting inhi par lagti hai.
 *  Manual/Seed draft kabhi apne aap post nahi hota. */
export const AUTO_DRAFT_SOURCES = new Set([
  "GRN", "Dispatch", "DispatchCOGS", "ChallanReturn", "Recurring",
  "Depreciation", "SalesOrder", "RejectionDebitNote", "StockIssueDaily",
  "ForgingBatch", "Packing", "GradeSale", "GradeSaleCOGS",
  "RejectionResale", "GradeReturn", "GradeReturnCOGS", "GradeTransfer",
  "ScrapTransfer", "DieResinking", "FuelEntry", "PowerEntry",
  "PieceRateWages", "ScrapSale", "HeatTreatment", "Maintenance", "Freight",
  "JobSteel", "JobCut", "JobTrim", "JobCancel", "JobRework",
]);
export const isAutoDraft = (v: Voucher) =>
  v.status === "Draft" && AUTO_DRAFT_SOURCES.has(v.source ?? "");

/** Draft voucher ka kul hisaab — Approve All button / alert ke liye. */
export function draftSummary(db: DB) {
  const drafts = (db.vouchers ?? []).filter((v) => v.status === "Draft");
  return {
    count: drafts.length,
    total: r2(drafts.reduce((s, v) => s + voucherTotal(v), 0)),
    autoCount: drafts.filter(isAutoDraft).length,
    oldestDate: drafts.length
      ? drafts.map((v) => v.date).sort()[0] : undefined,
  };
}

/** Saare draft ek saath post karo (Manager action). Galat voucher
 *  (debit != credit) post nahi hoga — uska number wapas milega. */
export function approveAllDrafts(db: DB, by = ""): { posted: string[]; skipped: string[] } {
  const posted: string[] = [], skipped: string[] = [];
  for (const v of db.vouchers ?? []) {
    if (v.status !== "Draft") continue;
    if (validateVoucher(db, v)) { skipped.push(v.number); continue; }
    v.status = "Posted";
    if (by) v.postedBy = by;
    posted.push(v.number);
  }
  return { posted, skipped };
}

/** Supplier jitna bhejta hai utne ka bill deta hai: accept + reject. Reject ka
 *  paisa debit note se katta hai. Yahan sirf accept ginte to woh do baar katta. */
const billedQty = (l: DB["grns"][number]["lines"][number]) => l.acceptedQty + (l.rejectedQty || 0);

/** GRN ki kul value (taxable + 18% GST, purchase draft jaisi). */
export function grnValue(db: DB, grn: DB["grns"][number]): number {
  const po = db.pos.find((p) => p.id === grn.poId);
  const taxable = r2(grn.lines.reduce((s, l) => {
    const poLine = po?.lines.find((x) => x.itemId === l.itemId);
    const rate = poLine?.rate ?? db.items.find((i) => i.id === l.itemId)?.rate ?? 0;
    return s + billedQty(l) * rate;
  }, 0));
  return roundOffTo(gstSplit(taxable, 18, false).total).rounded;
}

/** Setting ON ho to pade hue auto draft post ho jayein (forging aur job card ke bhi). */
export function autoPostSweep(db: DB): string[] {
  const posted: string[] = [];
  if (!db.accountingSettings?.autoPostDrafts) return posted;
  for (const v of db.vouchers) {
    if (!isAutoDraft(v) || validateVoucher(db, v)) continue;
    v.status = "Posted"; v.postedBy = "Auto-post"; posted.push(v.number);
  }
  return posted;
}

/**
 * Autonomous accounting drafts (idempotent — dobara chalane par duplicate
 * nahi banta). GRN → Purchase draft, Dispatch(invoiced) → Sales + COGS draft,
 * Recurring → monthly draft (job work ka kharcha bill aane par, lib/bills.ts),
 * Fixed asset → saal ka depreciation draft. Manager approve kare tab post.
 * Returns naye draft numbers.
 */
export function runAccountingAuto(db: DB, today = todayISO()): string[] {
  ensureChart(db);
  db.vouchers = db.vouchers ?? [];
  const created: string[] = [];
  const firmState = db.firms?.find((f) => f.isDefault)?.stateCode || "03";
  const itemRate = (id: string) => db.items.find((i) => i.id === id)?.rate ?? 0;
  const autoPost = !!db.accountingSettings?.autoPostDrafts;
  const push = (v: Voucher) => {
    if (validateVoucher(db, v)) return;
    // Auto-post setting ON ho to auto draft seedha post — Manager ne
    // khud ye chuna hai. Default OFF: draft approve ka intezaar karega.
    if (autoPost && AUTO_DRAFT_SOURCES.has(v.source ?? "")) {
      v.status = "Posted"; v.postedBy = "Auto-post";
    }
    db.vouchers.unshift(v); created.push(v.number);
  };

  // 1. GRN → Purchase Invoice draft (stock debit, GST input, creditor credit)
  for (const grn of db.grns ?? []) {
    if (hasDraftFor(db, "GRN", grn.id)) continue;
    const po = db.pos.find((p) => p.id === grn.poId);
    if (!po) continue;
    const supplier = db.suppliers.find((s) => s.id === po.supplierId);
    if (!supplier) continue;
    const party = ensurePartyAccount(db, "Supplier", supplier.id, supplier.name, supplier.gst);
    const byAccount = new Map<string, number>();
    for (const l of grn.lines) {
      const code = purchaseAccountOf(db.items.find((i) => i.id === l.itemId));
      const rate = po.lines.find((x) => x.itemId === l.itemId)?.rate ?? itemRate(l.itemId);
      byAccount.set(code, (byAccount.get(code) ?? 0) + billedQty(l) * rate);
    }
    const goods = [...byAccount].map(([code, v]) => [code, r2(v)] as const).filter(([, v]) => v > 0);
    const taxable = r2(goods.reduce((s, [, v]) => s + v, 0));
    if (taxable <= 0) continue;
    const gate = db.gateEntries.find((g) => g.id === grn.gateEntryId);
    const rejNote = gate?.replacementForRejectionId
      ? db.rejections.find((r) => r.id === gate.replacementForRejectionId) : undefined;
    const bill = purchaseInvoiceLines(db, party, taxable, 18,
      isInterState(supplier.gst, firmState), { stock: true });
    const lines = [...goods.map(([code, v]) => ({ ...bill[0], accountId: accByCode(db, code)!.id, debit: v })), ...bill.slice(1)];
    const total = r2(lines.reduce((s, l) => s + l.debit, 0));
    push({
      id: "vch-" + uid(), number: nextVoucherNumber(db, "Purchase Invoice"),
      type: "Purchase Invoice", date: grn.date, partyAccountId: party.id,
      narration: `Auto: ${grn.number} (${po.number}) — ${supplier.name}` +
        (grn.billReceived && grn.billNumber ? `, bill ${grn.billNumber}` : "") +
        (rejNote ? ` — replacement for rejection ${rejNote.number} (debit note alag banta hai)` : ""),
      lines,
      status: "Draft", source: "GRN", sourceId: grn.id,
      dueDate: addDays(grn.date, party.creditDays ?? 30),
      refNumber: grn.billReceived ? grn.billNumber : undefined,
      refDate: grn.billReceived ? (grn.billDate ?? grn.billReceivedDate) : undefined,
      refAmount: grn.billReceived ? grn.billAmount : undefined,
      billReceived: !!grn.billReceived,
      amountMismatch: !!(grn.billReceived && grn.billAmount !== undefined &&
        Math.abs(grn.billAmount - total) > 1),
    });
  }

  // 2. Tax invoice → Sales Invoice draft + COGS journal draft
  for (const dsp of db.dispatches ?? [])
    if (dsp.invoiced) created.push(...pushDispatchVouchers(db, dsp).map((v) => v.number));

  // 3. Recurring vouchers — mahine ka draft (rent, salary...)
  const month = today.slice(0, 7);
  for (const rec of db.recurringVouchers ?? []) {
    if (!rec.active || rec.lastGeneratedMonth === month) continue;
    if (Number(today.slice(8, 10)) < rec.dayOfMonth) continue;
    if (hasDraftFor(db, "Recurring", rec.id + ":" + month)) continue;
    push({
      id: "vch-" + uid(), number: nextVoucherNumber(db, rec.type),
      type: rec.type, date: `${month}-${String(Math.min(rec.dayOfMonth, 28)).padStart(2, "0")}`,
      partyAccountId: rec.partyAccountId,
      narration: `Auto recurring: ${rec.name} (${month}) — ${rec.narration}`,
      lines: rec.lines.map((l) => ({ ...l })),
      status: "Draft", source: "Recurring", sourceId: rec.id + ":" + month,
    });
    rec.lastGeneratedMonth = month;
  }

  // 4. Depreciation — saal poora hone par draft
  for (const asset of db.fixedAssets ?? []) {
    if (asset.deleted) continue;
    const years = Math.floor(daysBetween(asset.purchaseDate, today) / 365);
    if (years < 1) continue;
    const sourceId = asset.id + ":y" + years;
    if (hasDraftFor(db, "Depreciation", sourceId)) continue;
    const amount = depreciationForYear(asset, years - 1);
    if (amount <= 0) continue;
    push({
      id: "vch-" + uid(), number: nextVoucherNumber(db, "Journal"),
      type: "Journal", date: today,
      narration: `Auto depreciation: ${asset.name} (${asset.method} ${asset.ratePct}%, year ${years})`,
      lines: [
        L(accByCode(db, "6005")!.id, amount, 0),
        L(accByCode(db, "1502")!.id, 0, amount),
      ],
      status: "Draft", source: "Depreciation", sourceId,
    });
  }

  // 6. QC rejection → Debit Note draft (supplier creditor kam, stock +
  //    GST input ulta). Replacement aane par uski GRN se purchase draft
  //    alag banta hai — dono milkar hisaab barabar rehta hai.
  for (const rej of db.rejections ?? []) {
    if (hasDraftFor(db, "RejectionDebitNote", rej.id)) continue;
    const po = db.pos.find((p) => p.id === rej.poId);
    if (!po) continue;
    const supplier = db.suppliers.find((s) => s.id === po.supplierId);
    if (!supplier) continue;
    const party = ensurePartyAccount(db, "Supplier", supplier.id, supplier.name, supplier.gst);
    // Purana purchase voucher sirf accept maal ka tha: usme se reject dobara mat kaato.
    const grn = db.grns.find((x) => x.id === rej.grnId);
    const booked = grn && db.vouchers.find((v) => v.source === "GRN" && v.sourceId === grn.id);
    if (grn && booked && grn.lines.some((l) => l.rejectedQty > 0) && voucherTotal(booked) < grnValue(db, grn) - 1) continue;
    const byAccount = new Map<string, number>();
    for (const l of rej.lines) {
      const code = purchaseAccountOf(db.items.find((i) => i.id === l.itemId));
      const rate = po.lines.find((x) => x.itemId === l.itemId)?.rate ?? itemRate(l.itemId);
      byAccount.set(code, (byAccount.get(code) ?? 0) + l.qty * rate);
    }
    const goods = [...byAccount].map(([code, v]) => [code, r2(v)] as const).filter(([, v]) => v > 0);
    const taxable = r2(goods.reduce((s, [, v]) => s + v, 0));
    if (taxable <= 0) continue;
    const g = gstSplit(taxable, 18, isInterState(supplier.gst, firmState));
    const { rounded, roundOff } = roundOffTo(g.total);
    const lines: VoucherLine[] = [L(party.id, rounded, 0),
      ...goods.map(([code, v]) => L(accByCode(db, code)!.id, 0, v, { gstRate: 18 }))];
    if (g.cgst) lines.push(L(accByCode(db, "1301")!.id, 0, g.cgst, { gstRate: 18 }));
    if (g.sgst) lines.push(L(accByCode(db, "1302")!.id, 0, g.sgst, { gstRate: 18 }));
    if (g.igst) lines.push(L(accByCode(db, "1303")!.id, 0, g.igst, { gstRate: 18 }));
    if (roundOff > 0) lines.push(L(accByCode(db, "6008")!.id, 0, roundOff, { note: "Round off" }));
    if (roundOff < 0) lines.push(L(accByCode(db, "6008")!.id, -roundOff, 0, { note: "Round off" }));
    push({
      id: "vch-" + uid(), number: nextVoucherNumber(db, "Debit Note"),
      type: "Debit Note", date: rej.date, partyAccountId: party.id,
      narration: `Auto debit note: rejection ${rej.number} (${po.number}) — ${supplier.name}` +
        (rej.debitNoteNumber ? `, recorded debit note ${rej.debitNoteNumber}` : "") +
        ` — ${rej.lines.map((l) => `${db.items.find((i) => i.id === l.itemId)?.name ?? l.itemId} x ${l.qty} (${l.fault})`).join(", ")}`,
      lines, status: "Draft", source: "RejectionDebitNote", sourceId: rej.id,
      refNumber: rej.debitNoteNumber, refDate: rej.debitNoteDate,
      refAmount: rej.debitNoteAmount,
      amountMismatch: !!(rej.debitNoteAmount !== undefined && rej.debitNoteAmount > 0 &&
        Math.abs(rej.debitNoteAmount - rounded) > 1),
    });
  }

  // 7. Aam stock issue/return/scrap → din ka EK consolidated journal
  //    draft (roz ke chhote issue se draft ki bheed nahi). Material
  //    Issue: Dr WIP Cr Raw Material. Consumable: Dr Consumption Cr Raw.
  //    Return: ulta. Scrap: Dr Scrap Stock (25% recovery estimate) +
  //    Dr Rejection Loss (75%) Cr Raw Material.
  const issueTypes = new Set(["Material Issue", "Consumable Issue",
    "Return to Store", "Scrap / Wastage"]);
  const covered = new Set<string>();
  for (const v of db.vouchers)
    if (v.source === "StockIssueDaily")
      for (const id of v.coveredIds ?? []) covered.add(id);
  const uncovered = (db.movements ?? [])
    .filter((m) => issueTypes.has(m.type) && !covered.has(m.id));
  const byDate = new Map<string, typeof uncovered>();
  for (const m of uncovered) {
    const list = byDate.get(m.date) ?? [];
    list.push(m); byDate.set(m.date, list);
  }
  const issueLines = (moves: typeof uncovered): VoucherLine[] => {
    const agg = new Map<string, { debit: number; credit: number }>();
    const add = (code: string, debit: number, credit: number) => {
      const cur = agg.get(code) ?? { debit: 0, credit: 0 };
      cur.debit = r2(cur.debit + debit); cur.credit = r2(cur.credit + credit);
      agg.set(code, cur);
    };
    for (const m of moves) {
      const value = r2(m.qty * itemRate(m.itemId));
      if (value <= 0) continue;
      const stock = purchaseAccountOf(db.items.find((i) => i.id === m.itemId));
      if (m.type === "Material Issue") { add("1202", value, 0); add(stock, 0, value); }
      else if (m.type === "Consumable Issue") { add("5012", value, 0); add(stock, 0, value); }
      else if (m.type === "Return to Store") {
        add(stock, value, 0);
        add(m.jobId ? "1202" : "5012", 0, value);
      } else if (m.type === "Scrap / Wastage") {
        const recovery = r2(value * 0.25);
        add("1204", recovery, 0); add("5009", r2(value - recovery), 0); add(stock, 0, value);
      }
    }
    // Ek hi account ke debit/credit net kar do — saaf journal bane.
    const lines: VoucherLine[] = [];
    for (const [code, v] of agg) {
      const net = r2(v.debit - v.credit);
      if (net > 0) lines.push(L(accByCode(db, code)!.id, net, 0));
      else if (net < 0) lines.push(L(accByCode(db, code)!.id, 0, -net));
    }
    return lines;
  };
  for (const [date, moves] of [...byDate.entries()].sort()) {
    const existingDraft = db.vouchers.find((v) =>
      v.source === "StockIssueDaily" && v.status === "Draft" && v.date === date);
    if (existingDraft) {
      // Usi din ka draft pada hai — naye issue usi mein jud jayein.
      const allIds = [...(existingDraft.coveredIds ?? []), ...moves.map((m) => m.id)];
      const allMoves = (db.movements ?? []).filter((m) => allIds.includes(m.id));
      const lines = issueLines(allMoves);
      if (lines.length >= 2 && !validateVoucher(db, { ...existingDraft, lines })) {
        existingDraft.lines = lines;
        existingDraft.coveredIds = allIds;
        existingDraft.narration =
          `Auto daily stock journal ${date}: ${allMoves.map((m) => m.number).join(", ")} ` +
          `(issue = WIP/consumption, return = reverse, scrap = 25% scrap stock + 75% loss estimate)`;
        created.push(existingDraft.number);
      }
      continue;
    }
    const lines = issueLines(moves);
    if (lines.length < 2) continue;
    push({
      id: "vch-" + uid(), number: nextVoucherNumber(db, "Journal"),
      type: "Journal", date,
      narration: `Auto daily stock journal ${date}: ${moves.map((m) => m.number).join(", ")} ` +
        `(issue = WIP/consumption, return = reverse, scrap = 25% scrap stock + 75% loss estimate)`,
      lines, status: "Draft", source: "StockIssueDaily",
      sourceId: "day:" + date, coveredIds: moves.map((m) => m.id),
    });
  }

  // 8. Bill Received sync — GRN par baad mein bill mark ho to purchase
  //    draft mein bill number/date/amount jud jaye, farak par flag.
  //    Posted voucher ki lines/narration nahi badalti (sirf ref badge).
  for (const grn of db.grns ?? []) {
    if (!grn.billReceived) continue;
    const v = db.vouchers.find((x) => x.source === "GRN" && x.sourceId === grn.id);
    if (!v) continue;
    const total = voucherTotal(v);
    const mismatch = !!(grn.billAmount !== undefined &&
      Math.abs(grn.billAmount - total) > 1);
    const changed = v.refNumber !== grn.billNumber || !v.billReceived ||
      v.refAmount !== grn.billAmount || v.amountMismatch !== mismatch;
    v.refNumber = grn.billNumber;
    v.refDate = grn.billDate ?? grn.billReceivedDate;
    v.refAmount = grn.billAmount;
    v.billReceived = true;
    v.amountMismatch = mismatch;
    if (v.status === "Draft" && grn.billNumber) {
      // Purani mismatch warning hata kar taazi haalat likho — amount
      // theek karne par warning bhi hatni chahiye.
      v.narration = v.narration.replace(/ — BILL AMOUNT MISMATCH:[^,]*/, "");
      if (!v.narration.includes(`bill ${grn.billNumber}`))
        v.narration += `, bill ${grn.billNumber}`;
      if (mismatch)
        v.narration += ` — BILL AMOUNT MISMATCH: bill ${grn.billAmount} vs GRN ${total}`;
    }
    if (changed && !created.includes(v.number)) created.push(v.number);
  }

  for (const n of autoPostSweep(db)) if (!created.includes(n)) created.push(n);
  return created;
}

/* ---------------- Demo seed accounting ---------------- */

/** Teeno niche mein jeevant dummy hisaab — P&L/Balance Sheet pehle din dikhe. */
export function seedAccounting(db: DB, today = todayISO()) {
  ensureChart(db);
  db.vouchers = db.vouchers ?? [];
  if (db.vouchers.length > 0) return;
  const d = (off: number) => addDays(today, off);
  const firmState = db.firms?.find((f) => f.isDefault)?.stateCode || "03";
  const sup = (i: number) => {
    const s = db.suppliers[i % db.suppliers.length];
    return ensurePartyAccount(db, "Supplier", s.id, s.name, s.gst);
  };
  const cus = (i: number) => {
    const c = db.customers[i % db.customers.length];
    return ensurePartyAccount(db, "Customer", c.id, c.name, c.gst);
  };
  const code = (c: string) => accByCode(db, c)!.id;
  const mk = (type: VoucherType, date: string, narration: string,
    lines: VoucherLine[], party?: Account, dueOff?: number): Voucher => ({
      id: "vch-seed-" + uid(), number: nextVoucherNumber(db, type), type, date,
      partyAccountId: party?.id, narration, lines, status: "Posted",
      source: "Seed", dueDate: dueOff !== undefined ? d(dueOff) : undefined,
      createdBy: "Manager", postedBy: "Manager",
    });
  const V: Voucher[] = [];
  // Opening capital + bank/cash/stock (Opening Balance Equity se tally)
  V.push(mk("Journal", d(-90), "Opening balances (demo)", [
    L(code("1002"), 485000, 0), L(code("1001"), 42000, 0),
    L(code("1201"), 620000, 0), L(code("1203"), 310000, 0),
    L(code("1501"), 850000, 0),
    L(code("3001"), 0, 1800000), L(code("3002"), 0, 507000),
  ]));
  // Purchases (kuch paid, kuch due — ageing dikhe)
  const purchases: [number, number, number, number][] = [
    // supplierIdx, din pehle, taxable, due din offset
    [0, -72, 185000, -42], [1, -55, 142000, -25], [2, -38, 96000, -8],
    [0, -21, 128000, 9], [3, -9, 74000, 21], [1, -3, 58000, 27],
  ];
  for (const [si, off, taxable, dueOff] of purchases) {
    const party = sup(si);
    const inter = si === 3; // ek inter-state supplier — IGST dikhe
    V.push(mk("Purchase Invoice", d(off), `Purchase bill — ${party.name} (demo)`,
      purchaseInvoiceLines(db, party, taxable, 18, inter, { stock: true }), party, dueOff));
  }
  // Sales (kuch received, kuch receivable ageing mein)
  const sales: [number, number, number, number][] = [
    [0, -68, 264000, -38], [1, -47, 198000, -17], [2, -29, 156000, 1],
    [0, -14, 221000, 16], [1, -5, 94000, 25],
  ];
  for (const [ci, off, taxable, dueOff] of sales) {
    const party = cus(ci);
    V.push(mk("Sales Invoice", d(off), `Sales bill — ${party.name} (demo)`,
      salesInvoiceLines(db, party, taxable, 18, ci === 2), party, dueOff));
    const cogs = r2(taxable * 0.62);
    V.push(mk("Journal", d(off), `COGS — ${party.name} dispatch cost (demo)`, [
      L(code("5002"), cogs, 0), L(code("1203"), 0, cogs),
    ]));
  }
  // Payments to suppliers (bank se) + TDS wala ek payment
  V.push(mk("Payment", d(-40), `Payment — ${sup(0).name} (demo)`,
    [L(sup(0).id, 150000, 0), L(code("1002"), 0, 150000)], sup(0)));
  V.push(mk("Payment", d(-18), `Payment — ${sup(1).name} (demo)`,
    [L(sup(1).id, 100000, 0), L(code("1002"), 0, 100000)], sup(1)));
  // Receipts from customers
  V.push(mk("Receipt", d(-30), `Receipt — ${cus(0).name} (demo)`,
    [L(code("1002"), 200000, 0), L(cus(0).id, 0, 200000)], cus(0)));
  V.push(mk("Receipt", d(-8), `Receipt — ${cus(1).name} (demo)`,
    [L(code("1002"), 120000, 0), L(cus(1).id, 0, 120000)], cus(1)));
  // Expenses: wages, power, rent, transport, job-work
  const expenses: [string, number, number, string][] = [
    ["5004", -60, 86000, "Wages — monthly (demo)"], ["5004", -30, 92000, "Wages — monthly (demo)"],
    ["5005", -45, 38500, "Power & fuel bill (demo)"], ["5005", -15, 41200, "Power & fuel bill (demo)"],
    ["6001", -58, 35000, "Factory rent (demo)"], ["6001", -28, 35000, "Factory rent (demo)"],
    ["6003", -12, 18400, "Transport & delivery (demo)"],
    ["5003", -20, 26750, "Job-work charges — plating (demo)"],
    ["6006", -6, 9800, "Machine repair (demo)"],
    ["4003", -4, 12500, "Scrap sales (demo)"],
  ];
  for (const [accCode, off, amount, narration] of expenses) {
    const isIncome = accCode.startsWith("4");
    V.push(mk(isIncome ? "Receipt" : "Payment", d(off), narration,
      isIncome
        ? [L(code("1001"), amount, 0), L(code(accCode), 0, amount)]
        : [L(code(accCode), amount, 0), L(code("1002"), 0, amount)]));
  }
  // Contra: bank se cash nikala
  V.push(mk("Contra", d(-2), "Cash withdrawn from bank (demo)",
    [L(code("1001"), 25000, 0), L(code("1002"), 0, 25000)]));
  // Debit/Credit note demo
  const dnParty = sup(2);
  V.push(mk("Debit Note", d(-10), `Debit note — rate difference ${dnParty.name} (demo)`,
    [L(dnParty.id, 5900, 0), L(code("5001"), 0, 5000, { gstRate: 18 }),
     L(code("1301"), 0, 450), L(code("1302"), 0, 450)], dnParty));
  const cnParty = cus(2);
  V.push(mk("Credit Note", d(-7), `Credit note — quality claim ${cnParty.name} (demo)`,
    [L(code("4001"), 8000, 0, { gstRate: 18 }), L(code("2101"), 720, 0),
     L(code("2102"), 720, 0), L(cnParty.id, 0, 9440)], cnParty));

  db.vouchers = V.sort((a, b) => b.date.localeCompare(a.date));
  db.fixedAssets = [
    { id: "fa-1", name: "CNC Turning Machine (demo)", purchaseDate: d(-400), cost: 650000, method: "WDV", ratePct: 15 },
    { id: "fa-2", name: "Power Press 50T (demo)", purchaseDate: d(-760), cost: 200000, method: "SLM", ratePct: 10, salvageValue: 20000 },
  ];
  db.recurringVouchers = [
    { id: "rec-rent", name: "Factory Rent", type: "Payment", dayOfMonth: 5,
      narration: "Monthly factory rent", active: true,
      lines: [L(code("6001"), 35000, 0), L(code("1002"), 0, 35000)] },
    { id: "rec-salary", name: "Office Salary", type: "Payment", dayOfMonth: 7,
      narration: "Office staff salary", active: true,
      lines: [L(code("6002"), 48000, 0), L(code("1002"), 0, 48000)] },
  ];
  db.bankStatementLines = [
    { id: "bank-seed-1", date: d(-30), narration: "NEFT INWARD CUSTOMER PAYMENT (demo)", debit: 0, credit: 200000, importedAt: today },
    { id: "bank-seed-2", date: d(-18), narration: "RTGS SUPPLIER PAYMENT (demo)", debit: 100000, credit: 0, importedAt: today },
    { id: "bank-seed-3", date: d(-1), narration: "BANK CHARGES (demo)", debit: 590, credit: 0, importedAt: today },
  ];
  void firmState;
}
