"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO, type AccountGroup, type DB, type VoucherType } from "@/lib/types";
import { Badge, Field } from "@/components/ui";
import { downloadXLSX } from "@/lib/xlsx";
import {
  accName, accountBalances, accountLedger, approveAllDrafts, assetBookValue,
  balanceSheet, bankMatchSuggestions, cashFlow, dayBook, depreciationForYear,
  draftSummary, gstSplit,
  gstSummary, isInterState, monthEndChecklist, nextVoucherNumber,
  outstanding, parseBankCsv, paymentDue, profitLoss, purchaseInvoiceLines,
  r2, ratioCards, receivableDue, reversalVoucher, salesInvoiceLines,
  tdsOn, trialBalance, validateVoucher, voucherTotal,
} from "@/lib/accounting";
import { deleteDraftVoucher } from "@/lib/sales";
import { unbilledWork } from "@/lib/bills";
import { FACTORY_SOURCES, wipSummary } from "@/lib/job-accounts";
import { balanceOf } from "@/lib/accounting";
import { useFilterParam } from "@/lib/use-filter";
import BillsTab from "@/components/BillsTab";
import { BillCorrection, Gstr2b } from "@/components/GradeSections";
import { Wages } from "@/components/ForgingSections";

const TABS = ["Overview", "Bills", "Vouchers", "New Voucher", "Ledger", "Reports",
  "Outstanding", "Wages", "Bill correction", "GSTR-2B", "Chart of Accounts", "Bank Rec", "Assets & Recurring"] as const;
const VOUCHER_TYPES: VoucherType[] = ["Journal", "Payment", "Receipt", "Contra",
  "Sales Invoice", "Purchase Invoice", "Debit Note", "Credit Note"];
const money = (n: number) => inr(r2(n));

export default function AccountsPage() {
  const { db, role, act } = useStore();
  const [param, setTab] = useFilterParam("tab");
  const tab = TABS.find((t) => t === param) ?? "Overview";
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const today = todayISO();
  const isManager = role === "manager";

  const ratios = useMemo(() => ratioCards(db, today), [db, today]);
  const drafts = (db.vouchers ?? []).filter((v) => v.status === "Draft");
  const unbilled = useMemo(() => (role === "manager" ? unbilledWork(db).length : 0), [db, role]);
  const wip = useMemo(() => wipSummary(db), [db]);
  const checklist = useMemo(() => monthEndChecklist(db, today), [db, today]);

  if (role === "store_keeper") return (
    <><h1>Accounts</h1><div className="alert alert-info">
      Accounting is for Manager and Purchase roles. Accounts are not visible to the Store Keeper.
    </div></>
  );

  const run = (fn: (draft: typeof db) => string | void, ok: string) => {
    const e = act(fn, "Please wait… saving accounts");
    if (e) { setErr(e); setMsg(null); } else { setErr(null); setMsg(ok); }
    return !e;
  };

  return (
    <>
      <h1>Accounts — Full Accounting</h1>
      <p className="sub">Double-entry accounting: vouchers, ledger, Trial Balance, P&amp;L,
        Balance Sheet, GST, outstanding ageing. Posted vouchers cannot be edited —
        corrections are made through reversals. DEMO data.</p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}
      {drafts.length > 0 && (
        <div className="alert alert-info">
          <strong>{drafts.length} draft vouchers ({money(draftSummary(db).total)}) are awaiting approval.</strong>{" "}
          Accounts will update only after approval — ledger, payable, receivable and P&amp;L
          do not include drafts yet.
          {isManager && <>{" "}
            <button type="button" className="btn btn-sm" onClick={() => {
              const s = draftSummary(db);
              if (!window.confirm(
                `Approve all ${s.count} draft vouchers totalling ${money(s.total)}?\n` +
                "They will post to the ledger, payable/receivable and P&L immediately."))
                return;
              const invalid = drafts.filter((v) => validateVoucher(db, v)).map((v) => v.number);
              run((draft: typeof db) => { approveAllDrafts(draft, "Manager"); },
                invalid.length
                  ? `${drafts.length - invalid.length} drafts posted. Skipped (debit/credit mismatch): ${invalid.join(", ")}`
                  : `All ${drafts.length} draft vouchers approved and posted — accounts are now updated.`);
            }}>Approve All Drafts</button>
          </>}
        </div>
      )}
      {isManager && (
        <div className="card" style={{ margin: "12px 0" }}>
          <label className="flex" style={{ cursor: "pointer", gap: 10 }}>
            <input type="checkbox"
              checked={!!db.accountingSettings?.autoPostDrafts}
              onChange={(e) => {
                const on = e.target.checked;
                if (on && !window.confirm(
                  "Turn ON auto-post? New auto drafts (GRN, dispatch, forging, stock issue, debit note) " +
                  "will post immediately without approval, and existing auto drafts will post now."))
                  return;
                run((draft: typeof db) => {
                  draft.accountingSettings = { autoPostDrafts: on };
                }, on
                  ? "Auto-post is ON — auto drafts will now post immediately."
                  : "Auto-post is OFF — drafts will wait for Manager approval.");
              }} />
            <span><strong>Auto-post drafts</strong> — when ON, auto-created drafts
              (GRN, dispatch, forging, stock issue, debit note) post immediately.
              When OFF (default), the Manager approves each draft first.</span>
          </label>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0" }}>
        {TABS.filter((t) => isManager || ["Overview", "Vouchers", "Outstanding"].includes(t))
          .map((t) => (
            <button key={t} type="button" className={`btn btn-sm ${tab === t ? "" : "btn-ghost"}`}
              onClick={() => { setTab(t); setErr(null); setMsg(null); }}>{t}{t === "Vouchers" && drafts.length ? ` (${drafts.length} draft)` : ""}{t === "Bills" && unbilled ? ` (${unbilled})` : ""}</button>
          ))}
      </div>

      {tab === "Overview" && (
        <>
          <div className="grid grid-4">
            <div className="card"><div className="stat-label">Cash</div>
              <div className="stat-num">{money(ratios.cash)}</div></div>
            <div className="card"><div className="stat-label">Bank</div>
              <div className="stat-num">{money(ratios.bank)}</div></div>
            <div className="card"><div className="stat-label">Receivable</div>
              <div className="stat-num">{money(ratios.receivable)}</div>
              <div className="muted">Overdue {money(receivableDue(db, today).overdue)}</div></div>
            <div className="card"><div className="stat-label">Payable</div>
              <div className="stat-num">{money(ratios.payable)}</div>
              <div className="muted">Overdue {money(paymentDue(db, today).overdue)}</div></div>
          </div>
          {isManager && <>
            <div className="grid grid-4 mt">
              {([["Raw material", "1201"], ["In production", "1202"], ["Finished goods", "1203"], ["Scrap", "1204"]] as const).map(([label, code]) =>
                <div className="card" key={code}><div className="stat-label">{label}</div>
                  <div className="stat-num">{money(balanceOf(db, code))}</div>
                  {code === "1202" && wip.jobs > 0 && <div className="muted">{wip.jobs} running {wip.jobs === 1 ? "job holds" : "jobs hold"} {money(wip.value)}, drafts included</div>}
                  {balanceOf(db, code) < 0 && <div className="stock-low">Below zero. Enter the opening stock with a journal: debit this account, credit Opening Balance Equity.</div>}</div>)}
            </div>
            <div className="grid grid-4 mt">
              <div className="card"><div className="stat-label">Gross Margin</div>
                <div className="stat-num">{ratios.grossMarginPct}%</div></div>
              <div className="card"><div className="stat-label">Net Margin</div>
                <div className="stat-num">{ratios.netMarginPct}%</div></div>
              <div className="card"><div className="stat-label">Current Ratio</div>
                <div className="stat-num">{ratios.currentRatio}</div></div>
              <div className="card"><div className="stat-label">Debtor / Creditor Days</div>
                <div className="stat-num">{ratios.debtorDays} / {ratios.creditorDays}</div></div>
            </div>
            <section className="card mt">
              <h2>Month-End Checklist (autonomous)</h2>
              <div className="table-wrap"><table><tbody>
                {checklist.map((c) => (
                  <tr key={c.key}><td>{c.ok ? <Badge tone="green">OK</Badge> : <Badge tone="amber">Check</Badge>}</td>
                    <td><strong>{c.label}</strong><div className="muted">{c.detail}</div></td></tr>
                ))}
              </tbody></table></div>
            </section>
          </>}
        </>
      )}

      {tab === "Bills" && isManager && <BillsTab run={run} />}
      {tab === "Vouchers" && <VouchersTab db={db} isManager={isManager} run={run} />}
      {tab === "New Voucher" && isManager &&
        <NewVoucherTab db={db} run={run} done={() => setTab("Vouchers")} />}
      {tab === "Ledger" && isManager && <LedgerTab db={db} />}
      {tab === "Reports" && isManager && <ReportsTab db={db} />}
      {tab === "Outstanding" && <OutstandingTab db={db} isManager={isManager} today={today} />}
      {tab === "Wages" && isManager && <Wages />}
      {tab === "Bill correction" && isManager && <BillCorrection />}
      {tab === "GSTR-2B" && isManager && <Gstr2b />}
      {tab === "Chart of Accounts" && isManager && <ChartTab db={db} run={run} />}
      {tab === "Bank Rec" && isManager && <BankRecTab db={db} run={run} />}
      {tab === "Assets & Recurring" && isManager && <AssetsTab db={db} run={run} today={today} />}
    </>
  );
}

type RunFn = (fn: (draft: DB) => string | void, ok: string) => boolean;

function VouchersTab({ db, isManager, run }: { db: ReturnType<typeof useStore>["db"]; isManager: boolean; run: RunFn }) {
  const [filter, setFilter] = useState("All");
  const [chequeFor, setChequeFor] = useState("");
  const [chq, setChq] = useState({ chequeNumber: "", chequeDate: "", bankName: "", payeeName: "" });
  const factory = (db.vouchers ?? []).filter((v) => v.status === "Draft" && FACTORY_SOURCES.has(v.source ?? ""));
  const vouchers = (db.vouchers ?? [])
    .filter((v) => filter === "All" || v.status === filter || v.type === filter)
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  return (
    <section className="card">
      <h2>Vouchers {isManager && <span className="muted">(approving a draft posts it)</span>}</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {["All", "Draft", "Posted", "Reversed", ...VOUCHER_TYPES].map((f) => (
          <button key={f} type="button" className={`btn btn-sm ${filter === f ? "" : "btn-ghost"}`}
            onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>
      {isManager && factory.length > 1 && <div className="alert alert-info">
        {factory.length} drafts were made by job cards, production, packing and dispatch.{" "}
        <button type="button" className="btn btn-sm" onClick={() => run((draft) => {
          const ids = new Set(factory.map((v) => v.id));
          for (const x of draft.vouchers) if (ids.has(x.id) && x.status === "Draft") {
            const problem = validateVoucher(draft, x);
            if (problem) return problem;
            x.status = "Posted";
          }
        }, `${factory.length} factory entries posted.`)}>Approve all {factory.length}</button></div>}
      <div className="table-wrap"><table>
        <thead><tr><th>Number</th><th>Date</th><th>Type</th><th>Party / Narration</th>
          <th>Amount</th><th>Status</th><th>Print</th>{isManager && <th>Action</th>}</tr></thead>
        <tbody>{vouchers.map((v) => (
          <tr key={v.id}>
            <td><strong>{v.number}</strong>{v.source && v.source !== "Seed" &&
              <div className="muted">Auto: {v.source}</div>}</td>
            <td>{fmtDate(v.date)}{v.dueDate && <div className="muted">Due {fmtDate(v.dueDate)}</div>}</td>
            <td>{v.type}</td>
            <td>{v.partyAccountId && <strong>{accName(db, v.partyAccountId)}</strong>}
              <div className="muted">{v.narration}</div>
              <div className="muted">{v.lines.map((l) =>
                `${accName(db, l.accountId)} ${l.debit ? "Dr " + money(l.debit) : "Cr " + money(l.credit)}`).join(" · ")}</div></td>
            <td>{money(voucherTotal(v))}</td>
            <td><Badge tone={v.status === "Posted" ? "green" : v.status === "Draft" ? "amber" : "red"}>{v.status}</Badge>
              {v.billReceived && <div style={{ marginTop: 4 }}>
                <Badge tone="green">Bill Received{v.refNumber ? ` ${v.refNumber}` : ""}</Badge>
                {v.refDate && <div className="muted">Bill date {fmtDate(v.refDate)}</div>}
                {v.refAmount !== undefined && <div className="muted">Bill amount {money(v.refAmount)}</div>}
              </div>}
              {v.amountMismatch && <div style={{ marginTop: 4 }}>
                <Badge tone="red">Amount Mismatch</Badge>
                <div className="muted">Bill amount does not match the GRN/voucher amount — please check.</div>
              </div>}</td>
            <td>
              <Link className="btn btn-sm btn-ghost" href={`/print/voucher/${v.id}`}>Voucher Print</Link>
              {v.type === "Payment" && <>
                {" "}<Link className="btn btn-sm btn-ghost" href={`/print/cheque/${v.id}`}>Cheque Print</Link>
                {isManager && <>{" "}<button type="button" className="btn btn-sm btn-ghost"
                  onClick={() => { setChequeFor(chequeFor === v.id ? "" : v.id);
                    setChq({ chequeNumber: v.chequeNumber ?? "", chequeDate: v.chequeDate ?? v.date,
                      bankName: v.bankName ?? "", payeeName: v.payeeName ?? "" }); }}>
                  Cheque detail</button></>}
                {v.chequeNumber && <div className="muted">Cheque {v.chequeNumber}
                  {v.bankName ? ` · ${v.bankName}` : ""}</div>}
              </>}
            </td>
            {isManager && <td>
              {v.status === "Draft" && <>
                <button type="button" className="btn btn-sm" onClick={() => run((draft: typeof db) => {
                  const x = draft.vouchers.find((y) => y.id === v.id);
                  if (!x) return "Voucher not found.";
                  const problem = validateVoucher(draft, x);
                  if (problem) return problem;
                  x.status = "Posted";
                }, `${v.number} posted.`)}>Approve / Post</button>{" "}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => run((draft: typeof db) =>
                  deleteDraftVoucher(draft, v.id) ?? undefined,
                  v.source === "Dispatch" ? `${v.number} deleted — a fresh draft is made from the tax invoice.` : `${v.number} draft deleted.`)}>Delete draft</button>
              </>}
              {v.status === "Posted" && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => run((draft: typeof db) => {
                  const x = draft.vouchers.find((y) => y.id === v.id);
                  if (!x) return "Voucher not found.";
                  const rev = reversalVoucher(draft, x);
                  draft.vouchers.unshift(rev);
                  x.status = "Reversed"; x.reversedBy = rev.id;
                }, `Reversal created for ${v.number}.`)}>Reverse</button>
              )}
            </td>}
          </tr>
        ))}</tbody>
      </table></div>
      {chequeFor && isManager && (
        <div className="card mt">
          <h3>Cheque detail — payment voucher</h3>
          <div className="form-grid mt">
            <Field label="Cheque number"><input value={chq.chequeNumber}
              onChange={(e) => setChq({ ...chq, chequeNumber: e.target.value })} /></Field>
            <Field label="Cheque date"><input type="date" value={chq.chequeDate}
              onChange={(e) => setChq({ ...chq, chequeDate: e.target.value })} /></Field>
            <Field label="Bank name"><input value={chq.bankName}
              onChange={(e) => setChq({ ...chq, bankName: e.target.value })} /></Field>
            <Field label="Payee name (on cheque)"><input value={chq.payeeName}
              onChange={(e) => setChq({ ...chq, payeeName: e.target.value })} /></Field>
          </div>
          <button type="button" className="btn btn-sm mt" onClick={() => run((draft: typeof db) => {
            const x = draft.vouchers.find((y) => y.id === chequeFor);
            if (!x) return "Voucher not found.";
            if (!chq.chequeNumber.trim()) return "Enter the cheque number.";
            x.chequeNumber = chq.chequeNumber.trim();
            x.chequeDate = chq.chequeDate || x.date;
            x.bankName = chq.bankName.trim() || undefined;
            x.payeeName = chq.payeeName.trim() || undefined;
          }, "Cheque details saved — print using Cheque Print.")}>
            Save cheque details</button>
        </div>)}
      {vouchers.length === 0 && <p className="muted">No vouchers match this filter.</p>}
    </section>
  );
}

function NewVoucherTab({ db, run, done }: { db: ReturnType<typeof useStore>["db"]; run: RunFn; done: () => void }) {
  const [type, setType] = useState<VoucherType>("Payment");
  const [date, setDate] = useState(todayISO());
  const [partyId, setPartyId] = useState("");
  const [narration, setNarration] = useState("");
  const [amount, setAmount] = useState("");
  const [gstRate, setGstRate] = useState("18");
  const [tdsRate, setTdsRate] = useState("0");
  const [accountId, setAccountId] = useState("");
  const [bankCash, setBankCash] = useState("1002");
  const [lines, setLines] = useState<{ accountId: string; debit: string; credit: string }[]>([
    { accountId: "", debit: "", credit: "" }, { accountId: "", debit: "", credit: "" },
  ]);
  const accounts = (db.accounts ?? []).filter((a) => !a.deleted);
  const parties = accounts.filter((a) => a.partyType);
  const amt = Number(amount) || 0;
  const party = accounts.find((a) => a.id === partyId);
  const inter = party ? isInterState(party.gstin, db.firms[0]?.stateCode || "03") : false;
  const gst = gstSplit(amt, Number(gstRate) || 0, inter);
  const isInvoice = type === "Sales Invoice" || type === "Purchase Invoice";
  const journalDr = r2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const journalCr = r2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));

  const submit = (post: boolean) => {
    run((draft: typeof db) => {
      const dParty = draft.accounts.find((a) => a.id === partyId);
      let vLines;
      if (type === "Sales Invoice") {
        if (!dParty) return "Select the customer party.";
        if (amt <= 0) return "Enter the taxable amount.";
        vLines = salesInvoiceLines(draft, dParty, amt, Number(gstRate) || 0, inter);
      } else if (type === "Purchase Invoice") {
        if (!dParty) return "Select the supplier party.";
        if (amt <= 0) return "Enter the taxable amount.";
        vLines = purchaseInvoiceLines(draft, dParty, amt, Number(gstRate) || 0, inter,
          { tdsRate: Number(tdsRate) || 0 });
      } else if (type === "Journal" || type === "Debit Note" || type === "Credit Note") {
        vLines = lines.filter((l) => l.accountId && (Number(l.debit) || Number(l.credit)))
          .map((l) => ({ accountId: l.accountId, debit: r2(Number(l.debit) || 0), credit: r2(Number(l.credit) || 0) }));
        if (vLines.length < 2) return "Add at least 2 lines.";
      } else {
        // Payment / Receipt / Contra — party ya expense account + cash/bank
        const otherId = partyId || accountId;
        if (!otherId) return "Select a party or an account.";
        if (amt <= 0) return "Enter the amount.";
        const cashAcc = draft.accounts.find((a) => a.code === bankCash);
        if (!cashAcc) return "Cash/Bank account not found.";
        const tds = Number(tdsRate) ? tdsOn(amt, Number(tdsRate)) : 0;
        if (type === "Payment") {
          vLines = [{ accountId: otherId, debit: r2(amt), credit: 0 },
            { accountId: cashAcc.id, debit: 0, credit: r2(amt - tds) }];
          if (tds) {
            const tdsAcc = draft.accounts.find((a) => a.code === "2201");
            if (tdsAcc) vLines.push({ accountId: tdsAcc.id, debit: 0, credit: tds });
          }
        } else if (type === "Receipt") {
          vLines = [{ accountId: cashAcc.id, debit: r2(amt - tds), credit: 0 },
            { accountId: otherId, debit: 0, credit: r2(amt) }];
          if (tds) {
            const tdsAcc = draft.accounts.find((a) => a.code === "1401");
            if (tdsAcc) vLines.push({ accountId: tdsAcc.id, debit: tds, credit: 0 });
          }
        } else { // Contra
          if (!accountId) return "Select the other cash/bank account.";
          vLines = [{ accountId, debit: r2(amt), credit: 0 },
            { accountId: cashAcc.id, debit: 0, credit: r2(amt) }];
        }
      }
      const voucher = {
        id: "vch-" + Math.random().toString(36).slice(2, 10),
        number: nextVoucherNumber(draft, type), type, date,
        partyAccountId: partyId || undefined,
        narration: narration.trim() || `${type} entry`,
        lines: vLines, status: post ? "Posted" as const : "Draft" as const,
        source: "Manual",
        tdsRate: Number(tdsRate) || undefined,
        tdsAmount: Number(tdsRate) ? tdsOn(amt, Number(tdsRate)) : undefined,
        dueDate: isInvoice ? new Date(new Date(date).getTime() + 30 * 86400000)
          .toISOString().slice(0, 10) : undefined,
      };
      const problem = validateVoucher(draft, voucher);
      if (problem) return problem;
      draft.vouchers.unshift(voucher);
    }, post ? "Voucher posted." : "Draft saved — approve it from the Vouchers tab.");
    done();
  };

  return (
    <section className="card">
      <h2>New Voucher</h2>
      <div className="form-grid">
        <Field label="Voucher type"><select value={type} onChange={(e) => setType(e.target.value as VoucherType)}>
          {VOUCHER_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Party (supplier/customer/job-worker)">
          <select value={partyId} onChange={(e) => setPartyId(e.target.value)}>
            <option value="">— no party —</option>
            {parties.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.partyType})</option>)}
          </select></Field>
        <Field label="Narration"><input value={narration} onChange={(e) => setNarration(e.target.value)}
          placeholder="Purpose of this entry" /></Field>
      </div>
      {(type === "Journal" || type === "Debit Note" || type === "Credit Note") ? (
        <>
          {lines.map((l, i) => (
            <div className="form-grid" key={i}>
              <Field label={`Line ${i + 1} account`}>
                <select value={l.accountId} onChange={(e) => {
                  const next = [...lines]; next[i] = { ...next[i], accountId: e.target.value }; setLines(next);
                }}><option value="">— select account —</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                </select></Field>
              <Field label="Debit ₹"><input inputMode="decimal" value={l.debit} onChange={(e) => {
                const next = [...lines]; next[i] = { ...next[i], debit: e.target.value }; setLines(next);
              }} /></Field>
              <Field label="Credit ₹"><input inputMode="decimal" value={l.credit} onChange={(e) => {
                const next = [...lines]; next[i] = { ...next[i], credit: e.target.value }; setLines(next);
              }} /></Field>
            </div>
          ))}
          <p className={journalDr === journalCr && journalDr > 0 ? "alert alert-ok" : "alert alert-info"}>
            Debit {money(journalDr)} · Credit {money(journalCr)}
            {journalDr !== journalCr && " — not equal; saving will be blocked"}
          </p>
          <button type="button" className="btn btn-sm btn-ghost"
            onClick={() => setLines([...lines, { accountId: "", debit: "", credit: "" }])}>+ Add line</button>
        </>
      ) : (
        <div className="form-grid">
          <Field label={isInvoice ? "Taxable amount ₹ (GST added separately)" : "Amount ₹"}>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          {isInvoice && <Field label="GST rate %">
            <select value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
              {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
            </select></Field>}
          <Field label="TDS rate % (0 = none)">
            <select value={tdsRate} onChange={(e) => setTdsRate(e.target.value)}>
              {[0, 1, 2, 5, 10].map((r) => <option key={r} value={r}>{r}%</option>)}
            </select></Field>
          {!isInvoice && <Field label="Cash / Bank">
            <select value={bankCash} onChange={(e) => setBankCash(e.target.value)}>
              <option value="1002">Bank — Current Account</option>
              <option value="1001">Cash in Hand</option>
            </select></Field>}
          {!isInvoice && <Field label={type === "Contra" ? "Other account (received into)" : "Expense/Income account (if no party)"}>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">— select account —</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select></Field>}
        </div>
      )}
      {isInvoice && amt > 0 && (
        <p className="alert alert-info">
          Taxable {money(gst.taxable)} + {inter
            ? `IGST ${money(gst.igst)} (inter-state)`
            : `CGST ${money(gst.cgst)} + SGST ${money(gst.sgst)}`}
          {" "}= Bill total {money(Math.round(gst.total))} (round-off auto)
          {Number(tdsRate) > 0 && ` · TDS of ${money(tdsOn(amt, Number(tdsRate)))} will be deducted`}
        </p>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" className="btn" onClick={() => submit(true)}>Post</button>
        <button type="button" className="btn btn-ghost" onClick={() => submit(false)}>Save draft</button>
      </div>
    </section>
  );
}

function LedgerTab({ db }: { db: ReturnType<typeof useStore>["db"] }) {
  const accounts = (db.accounts ?? []).filter((a) => !a.deleted);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const ledger = accountId ? accountLedger(db, accountId, from || undefined, to || undefined)
    : { opening: 0, rows: [], closing: 0 };
  const balLabel = (n: number) => `${money(Math.abs(n))} ${n >= 0 ? "Dr" : "Cr"}`;
  return (
    <section className="card">
      <h2>Ledger — account-wise, running balance</h2>
      <div className="form-grid">
        <Field label="Account"><select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
        </select></Field>
        <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <p>Opening: <strong>{balLabel(ledger.opening)}</strong> · Closing: <strong>{balLabel(ledger.closing)}</strong>{" "}
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => downloadXLSX(
          "ledger.xlsx", "Ledger",
          [["Date", "Voucher", "Type", "Narration", "Debit", "Credit", "Balance"],
           ...ledger.rows.map((r) => [r.date, r.number, r.type, r.narration, r.debit, r.credit, r.running])])}>
          Excel export</button></p>
      <div className="table-wrap"><table>
        <thead><tr><th>Date</th><th>Voucher</th><th>Narration</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead>
        <tbody>{ledger.rows.map((r, i) => (
          <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.number}<div className="muted">{r.type}</div></td>
            <td>{r.narration}</td><td>{r.debit ? money(r.debit) : ""}</td>
            <td>{r.credit ? money(r.credit) : ""}</td><td><strong>{balLabel(r.running)}</strong></td></tr>
        ))}</tbody>
      </table></div>
      {ledger.rows.length === 0 && <p className="muted">No entries in this account.</p>}
    </section>
  );
}

function ReportsTab({ db }: { db: ReturnType<typeof useStore>["db"] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const tb = trialBalance(db, to || undefined);
  const pl = profitLoss(db, from || undefined, to || undefined);
  const bs = balanceSheet(db, to || undefined);
  const cf = cashFlow(db, from || undefined, to || undefined);
  const gst = gstSummary(db, from || undefined, to || undefined);
  const book = dayBook(db, from || undefined, to || undefined);
  const section = (title: string, rows: { account: { code: string; name: string }; amount: number }[]) => (
    <><h3>{title}</h3><div className="table-wrap"><table><tbody>
      {rows.map((r) => <tr key={r.account.code}><td>{r.account.code} {r.account.name}</td>
        <td style={{ textAlign: "right" }}>{money(r.amount)}</td></tr>)}
    </tbody></table></div></>
  );
  return (
    <>
      <section className="card">
        <h2>Reports</h2>
        <div className="form-grid">
          <Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => downloadXLSX(
            "trial-balance.xlsx", "Trial Balance",
            [["Code", "Account", "Debit", "Credit"],
             ...tb.rows.map((r) => [r.account.code, r.account.name, r.debit, r.credit]),
             ["", "TOTAL", tb.totalDebit, tb.totalCredit]])}>Trial Balance Excel</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => downloadXLSX(
            "profit-loss.xlsx", "P&L",
            [["Account", "Amount"],
             ...pl.income.map((r) => [r.account.name, r.amount]),
             ["Total Income", pl.totalIncome],
             ...pl.expense.map((r) => [r.account.name, -r.amount]),
             ["Total Expense", pl.totalExpense], ["Net Profit", pl.netProfit]])}>P&amp;L Excel</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => downloadXLSX(
            "balance-sheet.xlsx", "Balance Sheet",
            [["Side", "Account", "Amount"],
             ...bs.assets.map((r) => ["Assets", r.account.name, r.amount]),
             ...bs.liabilities.map((r) => ["Liabilities", r.account.name, r.amount]),
             ...bs.capital.map((r) => ["Capital", r.account.name, r.amount]),
             ["Profit", "Net Profit", bs.netProfit]])}>Balance Sheet Excel</button>
          <button type="button" className="btn btn-sm btn-ghost"
            onClick={() => window.print()}>Print</button>
        </div>
      </section>
      <div className="grid grid-2 mt">
        <section className="card">
          <h2>Trial Balance {tb.tallied ? <Badge tone="green">Tallied</Badge> : <Badge tone="red">Difference</Badge>}</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead>
            <tbody>{tb.rows.map((r) => (
              <tr key={r.account.id}><td>{r.account.code} {r.account.name}</td>
                <td>{r.debit ? money(r.debit) : ""}</td><td>{r.credit ? money(r.credit) : ""}</td></tr>
            ))}<tr><td><strong>TOTAL</strong></td><td><strong>{money(tb.totalDebit)}</strong></td>
              <td><strong>{money(tb.totalCredit)}</strong></td></tr></tbody>
          </table></div>
        </section>
        <section className="card">
          <h2>Profit &amp; Loss</h2>
          {section("Income", pl.income)}
          <p>Total Income: <strong>{money(pl.totalIncome)}</strong></p>
          {section("Expense", pl.expense)}
          <p>Total Expense: <strong>{money(pl.totalExpense)}</strong></p>
          <p>Gross Profit: <strong>{money(pl.grossProfit)}</strong> ({pl.grossMarginPct}%) ·
            Net Profit: <strong>{money(pl.netProfit)}</strong> ({pl.netMarginPct}%)</p>
        </section>
      </div>
      <div className="grid grid-2 mt">
        <section className="card">
          <h2>Balance Sheet {bs.tallied ? <Badge tone="green">Tallied</Badge> : <Badge tone="red">Difference {money(bs.difference)}</Badge>}</h2>
          {section("Assets", bs.assets)}
          <p>Total Assets: <strong>{money(bs.totalAssets)}</strong></p>
          {section("Liabilities", bs.liabilities)}
          {section("Capital", bs.capital)}
          <p>Net Profit: <strong>{money(bs.netProfit)}</strong></p>
          <p>Liabilities + Capital + Profit: <strong>{money(bs.liabSide)}</strong></p>
        </section>
        <section className="card">
          <h2>GST Summary &amp; Cash Flow</h2>
          <div className="table-wrap"><table><tbody>
            <tr><td>Output CGST / SGST / IGST</td>
              <td>{money(gst.output.cgst)} / {money(gst.output.sgst)} / {money(gst.output.igst)}</td></tr>
            <tr><td>Input CGST / SGST / IGST</td>
              <td>{money(gst.input.cgst)} / {money(gst.input.sgst)} / {money(gst.input.igst)}</td></tr>
            <tr><td><strong>Net GST payable</strong></td><td><strong>{money(gst.netPayable)}</strong></td></tr>
            <tr><td>Cash flow — Operating</td><td>{money(cf.operating)}</td></tr>
            <tr><td>Cash flow — Investing</td><td>{money(cf.investing)}</td></tr>
            <tr><td>Cash flow — Financing</td><td>{money(cf.financing)}</td></tr>
            <tr><td><strong>Net cash movement</strong></td><td><strong>{money(cf.net)}</strong></td></tr>
          </tbody></table></div>
          <h3 className="mt">Day Book ({book.length} vouchers)</h3>
          <div className="table-wrap"><table><tbody>
            {book.slice(0, 30).map((v) => (
              <tr key={v.id}><td>{fmtDate(v.date)}</td><td>{v.number}</td>
                <td>{v.type}</td><td>{money(voucherTotal(v))}</td><td>{v.status}</td></tr>
            ))}
          </tbody></table></div>
        </section>
      </div>
    </>
  );
}

function OutstandingTab({ db, isManager, today }: { db: ReturnType<typeof useStore>["db"]; isManager: boolean; today: string }) {
  const table = (title: string, kind: "receivable" | "payable") => {
    const rows = outstanding(db, kind, today);
    return (
      <section className="card mt"><h2>{title}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Party</th><th>Total</th><th>0-30</th><th>31-60</th>
            <th>61-90</th><th>90+</th><th>Overdue</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.account.id}><td><strong>{r.account.name}</strong>
              <div className="muted">Oldest {r.oldestDays} days</div></td>
              <td><strong>{money(r.total)}</strong></td>
              <td>{money(r.buckets["0-30"])}</td><td>{money(r.buckets["31-60"])}</td>
              <td>{money(r.buckets["61-90"])}</td><td>{money(r.buckets["90+"])}</td>
              <td>{r.overdue ? <Badge tone="red">{money(r.overdue)}</Badge> : "—"}</td></tr>
          ))}</tbody>
        </table></div>
        {rows.length === 0 && <p className="muted">No outstanding amounts.</p>}
      </section>
    );
  };
  return (<>
    {table("Payable — owed to suppliers (ageing)", "payable")}
    {isManager && table("Receivable — due from customers (ageing)", "receivable")}
  </>);
}

function ChartTab({ db, run }: { db: ReturnType<typeof useStore>["db"]; run: RunFn }) {
  const [name, setName] = useState("");
  const [group, setGroup] = useState<AccountGroup>("Expense");
  const [subGroup, setSubGroup] = useState("");
  const [opening, setOpening] = useState("");
  const bals = accountBalances(db);
  const groups: AccountGroup[] = ["Assets", "Liabilities", "Capital", "Income", "Expense"];
  return (
    <section className="card">
      <h2>Chart of Accounts</h2>
      <div className="form-grid">
        <Field label="New account name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Group"><select value={group} onChange={(e) => setGroup(e.target.value as AccountGroup)}>
          {groups.map((g) => <option key={g}>{g}</option>)}</select></Field>
        <Field label="Sub-group"><input value={subGroup} onChange={(e) => setSubGroup(e.target.value)}
          placeholder="e.g. Indirect Expense" /></Field>
        <Field label="Opening balance ₹ (+ debit, − credit)">
          <input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
      </div>
      <button type="button" className="btn btn-sm" onClick={() => run((draft: typeof db) => {
        if (!name.trim()) return "Enter the account name.";
        const used = new Set(draft.accounts.map((a) => a.code));
        let n = 7000; while (used.has(String(n))) n++;
        const open = Number(opening) || 0;
        draft.accounts.push({
          id: "acc-" + Math.random().toString(36).slice(2, 10), code: String(n),
          name: name.trim(), group, subGroup: subGroup.trim() || group,
          openingDebit: open > 0 ? open : 0, openingCredit: open < 0 ? -open : 0,
        });
        setName(""); setOpening("");
      }, "Account created.")}>Add account</button>
      {groups.map((g) => (
        <div key={g}><h3 className="mt">{g}</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Code</th><th>Account</th><th>Sub-group</th><th>Balance</th></tr></thead>
            <tbody>{bals.filter((b) => b.account.group === g).map((b) => (
              <tr key={b.account.id}><td>{b.account.code}</td>
                <td>{b.account.name}{b.account.partyType && <span className="muted"> ({b.account.partyType})</span>}</td>
                <td>{b.account.subGroup}</td>
                <td>{money(Math.abs(b.balance))} {b.balance >= 0 ? "Dr" : "Cr"}</td></tr>
            ))}</tbody>
          </table></div></div>
      ))}
    </section>
  );
}

function BankRecTab({ db, run }: { db: ReturnType<typeof useStore>["db"]; run: RunFn }) {
  const [csv, setCsv] = useState("");
  const lines = db.bankStatementLines ?? [];
  return (
    <section className="card">
      <h2>Bank Reconciliation</h2>
      <p className="muted">Paste the bank statement CSV — format: date, narration, debit, credit, balance.
        Match suggestions appear automatically based on amount + date (±3 days).</p>
      <Field label="Statement CSV">
        <textarea rows={5} value={csv} onChange={(e) => setCsv(e.target.value)}
          placeholder={"2026-12-28,NEFT CUSTOMER PAYMENT,0,50000,535000"} /></Field>
      <button type="button" className="btn btn-sm mt" onClick={() => run((draft: typeof db) => {
        const parsed = parseBankCsv(csv);
        if (!parsed.length) return "No valid line found in the CSV. Format: date,narration,debit,credit,balance";
        draft.bankStatementLines = [...parsed, ...(draft.bankStatementLines ?? [])];
        setCsv("");
      }, "Statement imported.")}>Import</button>
      <div className="table-wrap mt"><table>
        <thead><tr><th>Date</th><th>Narration</th><th>Debit</th><th>Credit</th><th>Match</th></tr></thead>
        <tbody>{lines.map((l) => {
          const suggestions = l.matchedVoucherId ? [] : bankMatchSuggestions(db, l);
          const matched = (db.vouchers ?? []).find((v) => v.id === l.matchedVoucherId);
          return (
            <tr key={l.id}><td>{fmtDate(l.date)}</td><td>{l.narration}</td>
              <td>{l.debit ? money(l.debit) : ""}</td><td>{l.credit ? money(l.credit) : ""}</td>
              <td>{matched ? <Badge tone="green">Matched {matched.number}</Badge>
                : suggestions.length ? suggestions.map((v) => (
                  <button key={v.id} type="button" className="btn btn-sm btn-ghost" onClick={() => run((draft: typeof db) => {
                    const x = draft.bankStatementLines.find((y) => y.id === l.id);
                    if (x) x.matchedVoucherId = v.id;
                  }, `Matched with ${v.number}.`)}>Match {v.number}</button>
                )) : <span className="muted">No suggestion — create a voucher</span>}</td></tr>
          );
        })}</tbody>
      </table></div>
      {lines.length === 0 && <p className="muted">No statement lines yet.</p>}
    </section>
  );
}

function AssetsTab({ db, run, today }: { db: ReturnType<typeof useStore>["db"]; run: RunFn; today: string }) {
  const [name, setName] = useState("");
  const [cost, setCost] = useState("");
  const [method, setMethod] = useState<"WDV" | "SLM">("WDV");
  const [rate, setRate] = useState("15");
  const [recName, setRecName] = useState("");
  const [recAmount, setRecAmount] = useState("");
  const [recDay, setRecDay] = useState("5");
  return (
    <>
      <section className="card">
        <h2>Fixed Assets &amp; Depreciation (WDV / SLM auto)</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Asset</th><th>Purchased</th><th>Cost</th><th>Method</th>
            <th>Book Value Today</th><th>Next Year Depreciation</th></tr></thead>
          <tbody>{(db.fixedAssets ?? []).filter((a) => !a.deleted).map((a) => {
            const years = Math.max(0, Math.floor(
              (Date.parse(today) - Date.parse(a.purchaseDate)) / (365 * 86400000)));
            return (
              <tr key={a.id}><td><strong>{a.name}</strong></td><td>{fmtDate(a.purchaseDate)}</td>
                <td>{money(a.cost)}</td><td>{a.method} {a.ratePct}%</td>
                <td>{money(assetBookValue(a, today))}</td>
                <td>{money(depreciationForYear(a, years))}</td></tr>
            );
          })}</tbody>
        </table></div>
        <div className="form-grid mt">
          <Field label="Asset name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Cost ₹"><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
          <Field label="Method"><select value={method} onChange={(e) => setMethod(e.target.value as "WDV" | "SLM")}>
            <option>WDV</option><option>SLM</option></select></Field>
          <Field label="Rate % / year"><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => run((draft: typeof db) => {
          if (!name.trim() || !(Number(cost) > 0)) return "Enter the asset name and cost.";
          draft.fixedAssets.push({
            id: "fa-" + Math.random().toString(36).slice(2, 10), name: name.trim(),
            purchaseDate: today, cost: Number(cost), method, ratePct: Number(rate) || 0,
          });
          setName(""); setCost("");
        }, "Asset added — a depreciation draft will be created automatically at year-end.")}>Add asset</button>
      </section>
      <section className="card mt">
        <h2>Recurring Vouchers (rent, salary — auto-draft every month)</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Type</th><th>Monthly Date</th><th>Amount</th><th>Active</th></tr></thead>
          <tbody>{(db.recurringVouchers ?? []).map((r) => (
            <tr key={r.id}><td><strong>{r.name}</strong><div className="muted">{r.narration}</div></td>
              <td>{r.type}</td><td>{r.dayOfMonth}</td>
              <td>{money(r.lines.reduce((s, l) => s + l.debit, 0))}</td>
              <td>{r.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Inactive</Badge>}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="form-grid mt">
          <Field label="Name (e.g. Factory Rent)"><input value={recName} onChange={(e) => setRecName(e.target.value)} /></Field>
          <Field label="Amount ₹ / month"><input inputMode="decimal" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} /></Field>
          <Field label="Day of month"><input inputMode="numeric" value={recDay} onChange={(e) => setRecDay(e.target.value)} /></Field>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => run((draft: typeof db) => {
          if (!recName.trim() || !(Number(recAmount) > 0)) return "Enter a name and amount.";
          const rent = draft.accounts.find((a) => a.code === "6001");
          const bank = draft.accounts.find((a) => a.code === "1002");
          if (!rent || !bank) return "Rent/Bank account not found.";
          draft.recurringVouchers.push({
            id: "rec-" + Math.random().toString(36).slice(2, 10), name: recName.trim(),
            type: "Payment", dayOfMonth: Math.min(28, Math.max(1, Number(recDay) || 5)),
            narration: recName.trim(), active: true,
            lines: [{ accountId: rent.id, debit: Number(recAmount), credit: 0 },
              { accountId: bank.id, debit: 0, credit: Number(recAmount) }],
          });
          setRecName(""); setRecAmount("");
        }, "Recurring voucher created — a draft will be generated every month.")}>Add recurring voucher</button>
      </section>
    </>
  );
}
