"use client";
import Link from "next/link";
import { Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Badge, Field } from "@/components/ui";
import { isOpen, monthProfit, pctOf, profitBy, profitMonths, profitRows, type ProfitRow } from "@/lib/profit";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";

type View = "month" | "item" | "customer" | "job";
const VIEWS: [View, string][] = [["month", "Whole month"], ["item", "By item"], ["customer", "By customer"], ["job", "By job"]];
const rs = (v: number) => `${v < 0 ? "-" : ""}₹${Math.abs(Math.round(v)).toLocaleString("en-IN")}`;
/** ₹100 ki sale mein se kitne rupaye. */
const of100 = (v: number, sale: number) => (sale > 0 ? `${v < 0 ? "-" : ""}₹${n(Math.abs(pctOf(v, sale)))}` : "-");
const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

export default function ProfitPage() {
  return <Suspense fallback={null}><Profit /></Suspense>;
}
function Profit() {
  const { db, ready, role } = useStore();
  const q = useSearchParams(), router = useRouter();
  const months = useMemo(() => profitMonths(db), [db]);
  const month = months.includes(q.get("month") ?? "") ? q.get("month")! : months[0] ?? "";
  const view = (VIEWS.find(([v]) => v === q.get("view"))?.[0] ?? "month") as View;
  const only = q.get("only") ?? "", open = q.get("row") ?? "";
  const rows = useMemo(() => month && role === "manager" ? profitRows(db, month) : [], [db, month, role]);
  if (!ready) return null;
  if (role !== "manager") return <div className="card"><h1>Profit</h1><p>Only the Manager can see profit.</p></div>;
  // Sab kuch address mein: phone ka Back button bhi pichhle hisse par laata hai.
  const go = (x: Record<string, string>) => router.push(`/profit?${new URLSearchParams({ month, view, ...x })}`, { scroll: false });
  const detail = rows.find((r) => r.key === open);
  const list = only && (view === "item" || view === "customer") ? rows.filter((r) => r[view] === only) : null;
  return (
    <>
      <div className="flex"><h1 style={{ flex: 1 }}>Profit</h1>
        {months.length > 0 && <div style={{ minWidth: 190 }}><Field label="Month"><select value={month} onChange={(e) => go({ month: e.target.value })}>
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select></Field></div>}</div>
      {!months.length ? <div className="card mt"><p className="muted">Profit shows here after the first invoice.</p></div> : <>
        <div className="tabs mt" role="group" aria-label="View">{VIEWS.map(([v, label]) =>
          <button key={v} className={`tab ${view === v ? "tab-active" : ""}`} aria-pressed={view === v} onClick={() => go({ view: v })}>{label}</button>)}</div>
        <section className="card">
          {detail ? <Detail r={detail} back={() => go(only ? { only } : {})} />
            : view === "month" ? <Month month={month} lastMonth={months[months.indexOf(month) + 1]} />
            : list ? <><button className="link" onClick={() => go({})}>Back to all {view === "item" ? "items" : "customers"}</button>
              <h2 data-no-translate>{only}</h2><Jobs rows={list} pick={(row) => go({ only, row })} /></>
            : view === "job" ? <Jobs rows={rows} pick={(row) => go({ row })} />
            : <Groups rows={rows} by={view} pick={(name) => go({ only: name })} />}
          {view !== "month" && !detail && <Gap rows={rows} month={month} />}
        </section></>}
    </>
  );
}

const Money = ({ v }: { v: number }) => <td className={`num ${v < 0 ? "loss" : ""}`}>{rs(v)}</td>;

function Month({ month, lastMonth }: { month: string; lastMonth?: string }) {
  const { db } = useStore();
  const p = useMemo(() => monthProfit(db, month), [db, month]);
  const old = useMemo(() => (lastMonth ? monthProfit(db, lastMonth) : null), [db, lastMonth]);
  const was = (label: string) => old?.costs.find((c) => c.label === label)?.amount ?? old?.other.find(([l]) => l === label)?.[1] ?? 0;
  const share = (v: number) => of100(v, p.sales);
  return (
    <>
      <h2>{p.profit < 0 ? "Loss" : "Profit"} <span className={p.profit < 0 ? "loss" : ""}>{rs(Math.abs(p.profit))}</span> on sales of {rs(p.sales)}</h2>
      {p.due > 0 && <p className="job-warn">Some bills and wages of this month are not entered yet, about {rs(p.due)}. They are already taken out here. The accounts alone show {rs(p.booked)}.</p>}
      {p.waiting > 0 && <p className="muted">{p.waiting} entries of this month wait for approval and are not counted. <Link href="/accounts?tab=Vouchers">See entries</Link></p>}
      <div className="table-wrap mt"><table className="profit-table">
        <thead><tr><th>Where the money went</th><th className="num">Amount</th><th className="num">Out of ₹100 sale</th>{old && <th className="num">Month before</th>}</tr></thead>
        <tbody>
          <tr><td><strong>Sales before GST</strong></td><td className="num"><strong>{rs(p.sales)}</strong></td><td className="num">₹100</td>{old && <td className="num">{rs(old.sales)}</td>}</tr>
          {p.other.map(([label, v]) => <tr key={label}><td>{label}</td><td className="num">{rs(v)}</td><td className="num">{share(v)}</td>{old && <td className="num">{rs(was(label))}</td>}</tr>)}
          {p.costs.map((c) => <tr key={c.label}><td>{c.label}{c.due > 0 && <div className="muted">{rs(c.due)} is expected, not entered yet</div>}</td>
            <td className="num">{rs(-c.amount)}</td><td className="num">{share(c.amount)}</td>{old && <td className="num">{rs(-was(c.label))}</td>}</tr>)}
          <tr className="profit-total"><td><strong>Left with you</strong></td><td className={`num ${p.profit < 0 ? "loss" : ""}`}><strong>{rs(p.profit)}</strong></td>
            <td className="num"><strong>{share(p.profit)}</strong></td>{old && <td className={`num ${old.profit < 0 ? "loss" : ""}`}><strong>{rs(old.profit)}</strong></td>}</tr>
        </tbody></table></div>
      <p className="muted">These figures come from the accounts. Yearly machine depreciation is counted when it is entered.</p>
    </>
  );
}

function Groups({ rows, by, pick }: { rows: ProfitRow[]; by: "item" | "customer"; pick: (name: string) => void }) {
  const list = profitBy(rows, by), loss = list.filter((g) => g.profit < 0);
  return (
    <>
      <h2>{!list.length ? "No sale in this month" : loss.length ? `${loss.length} of ${list.length} ${by === "item" ? "items" : "customers"} made a loss` : `No ${by} made a loss`}</h2>
      {list.length > 0 && <div className="table-wrap mt"><table className="profit-table">
        <thead><tr><th>{by === "item" ? "Item" : "Customer"}</th><th className="num">Profit</th><th className="num">Out of ₹100 sale</th><th className="num">Sale</th><th className="num">Cost</th><th className="num">Pieces</th></tr></thead>
        <tbody>{list.map((g) => <tr key={g.name}><td><button className="link" onClick={() => pick(g.name)} data-no-translate>{g.name}</button></td>
          <Money v={g.profit} /><td className="num">{of100(g.profit, g.sale)}</td><td className="num">{rs(g.sale)}</td><td className="num">{rs(g.cost)}</td><td className="num">{n(g.pieces)}</td></tr>)}</tbody>
      </table></div>}
    </>
  );
}

function Jobs({ rows, pick }: { rows: ProfitRow[]; pick: (key: string) => void }) {
  return rows.length ? (
    <div className="table-wrap mt"><table className="profit-table">
      <thead><tr><th>Job</th><th className="num">Profit</th><th className="num">Out of ₹100 sale</th><th className="num">Sale</th><th className="num">Cost</th><th>Item</th><th>Customer</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key}><td className="nowrap"><button className="link" onClick={() => pick(r.key)}>{r.job || r.doc}</button><div className="muted">{fmtDate(r.date)}</div></td>
        <Money v={r.profit} /><td className="num">{r.kind === "scrapped" ? <Badge tone="red">Scrapped</Badge> : of100(r.profit, r.sale)}</td>
        <td className="num">{rs(r.sale)}</td><td className="num">{rs(r.cost)}</td><td data-no-translate>{r.item}</td><td data-no-translate>{r.customer}</td></tr>)}</tbody>
    </table></div>
  ) : <h2>No sale in this month</h2>;
}

function Detail({ r, back }: { r: ProfitRow; back: () => void }) {
  const each = r.pieces > 0 ? r.pieces : 0;
  return (
    <>
      <button className="link" onClick={back}>Back to the list</button>
      <h2>{r.job || r.doc}: {r.profit < 0 ? "loss" : "profit"} <span className={r.profit < 0 ? "loss" : ""}>{rs(Math.abs(r.profit))}</span></h2>
      <p className="muted"><span data-no-translate>{r.item}, {r.customer}</span>, {fmtDate(r.date)}{r.kind === "job" && <>, invoice {r.doc}</>}. {r.job && <Link href={`/job-cards/${r.job}`}>Open job card</Link>}</p>
      {r.kind === "scrapped" && <p className="job-warn">This lot failed quality and was scrapped, so its whole cost is a loss.</p>}
      {isOpen(r) && <p className="job-warn">A cost marked below is not entered yet. The real profit will be less.</p>}
      <div className="table-wrap mt"><table className="profit-table">
        <thead><tr><th>{each ? `${n(each)} pieces` : "Whole lot"}</th><th className="num">Amount</th>{each > 0 && <th className="num">Per piece</th>}</tr></thead>
        <tbody>
          <tr><td><strong>Sale before GST</strong></td><td className="num"><strong>{rs(r.sale)}</strong></td>{each > 0 && <td className="num">₹{(r.sale / each).toFixed(2)}</td>}</tr>
          {r.costs.map((c) => <tr key={c.label}><td>{c.label}{c.note && <div className="muted">{c.note}</div>}</td>
            <td className="num">{c.state === "missing" && !c.amount ? <Badge tone="amber">Not entered</Badge> : rs(-c.amount)}</td>{each > 0 && <td className="num">{c.amount ? `${c.amount > 0 ? "-" : ""}₹${Math.abs(c.amount / each).toFixed(2)}` : "-"}</td>}</tr>)}
          <tr className="profit-total"><td><strong>{r.profit < 0 ? "Loss" : "Profit"}</strong></td><td className={`num ${r.profit < 0 ? "loss" : ""}`}><strong>{rs(r.profit)}</strong></td>
            {each > 0 && <td className={`num ${r.profit < 0 ? "loss" : ""}`}><strong>{r.profit < 0 ? "-" : ""}₹{Math.abs(r.profit / each).toFixed(2)}</strong></td>}</tr>
        </tbody></table></div>
      {r.kind === "job" && r.costs.some((c) => c.label === "Steel") && <p className="muted">Rejected pieces and burning loss are inside the steel cost of the good pieces.</p>}
    </>
  );
}

/** Job ka jod aur mahine ka profit alag kyon hai: chhupana nahi, batana. */
function Gap({ rows, month }: { rows: ProfitRow[]; month: string }) {
  const { db } = useStore();
  const all = rows.reduce((t, r) => t + r.profit, 0), whole = useMemo(() => monthProfit(db, month).profit, [db, month]);
  return rows.length ? <p className="muted">All jobs together: {rs(all)}. The whole month: {rs(whole)}. The difference is rent, salary, repairs, costs that belong to no single job, and work on pieces not sold yet.</p> : null;
}
