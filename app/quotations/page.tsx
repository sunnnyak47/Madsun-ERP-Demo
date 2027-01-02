"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { rs } from "@/components/QuoteCost";
import { Badge, Field } from "@/components/ui";
import { buyerName, partName, quoteActual, quoteOf, quotes, steelMoved } from "@/lib/costing";
import { madeJobs } from "@/lib/profit";
import { useStore } from "@/lib/store";
import { useFilterParam } from "@/lib/use-filter";
import { fmtDate, todayISO } from "@/lib/types";

const VIEWS: [string, string, string][] = [["", "Waiting for reply", "Open"], ["won", "Got the order", "Won"], ["lost", "Customer refused", "Lost"]];

export default function Quotations() {
  const { db, ready, role } = useStore();
  const [view, setView] = useFilterParam("view");
  const [q, setQ] = useState("");
  const made = useMemo(() => role === "manager" ? madeJobs(db) : [], [db, role]);
  if (!ready) return null;
  if (role !== "manager") return <div className="card"><h1>Quotations</h1><p>Only the Manager can see quotations.</p></div>;
  const all = quotes(db), now = VIEWS.find(([k]) => k === view) ?? VIEWS[0], status = now[2];
  const list = all.filter((o) => o.status === status && [o.number, buyerName(db, o), partName(db, o), quoteOf(o).drawing].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="flex"><div style={{ flex: "1 1 260px" }}><h1>Quotations</h1>
        <p className="muted">Work out the rate from steel to profit, send it, and see later what the job really cost.</p></div>
        <Link className="btn" href="/quotations/new">New quotation</Link></div>
      <div className="tabs mt" role="group" aria-label="View">{VIEWS.map(([k, label, s]) =>
        <button key={s} className={`tab ${status === s ? "tab-active" : ""}`} aria-pressed={status === s} onClick={() => setView(k)}>{label} ({all.filter((o) => o.status === s).length})</button>)}</div>
      <section className="card">
        {all.length > 8 && <div className="form-grid"><Field label="Search"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer, part or number" /></Field></div>}
        <div className="table-wrap"><table className="profit-table">
          <thead><tr><th>Quotation</th><th>Customer</th><th className="num">Pieces</th><th className="num">Rate</th>
            {status === "Open" ? <th>Valid till</th> : status === "Won" ? <><th className="num">Profit quoted</th><th className="num">Real profit</th></> : <th>Why</th>}</tr></thead>
          <tbody>
            {list.map((o) => {
              const d = quoteOf(o), a = status === "Won" ? quoteActual(db, o, made) : null, moved = steelMoved(db, o);
              return (
                <tr key={o.id}>
                  <td><Link href={`/quotations/${o.number}`}><strong>{o.number}</strong> <span data-no-translate>{partName(db, o)}</span></Link><div className="muted">{fmtDate(o.date)}</div></td>
                  <td data-no-translate>{buyerName(db, o)}</td><td className="num">{o.qty.toLocaleString("en-IN")}</td><td className="num">{rs(o.rate)}</td>
                  {status === "Open" ? <td>{d.validTill < todayISO() ? <Badge tone="red">Expired</Badge> : fmtDate(d.validTill)}{moved && <div><Badge tone="amber">{moved.now > moved.was ? "Steel went up" : "Steel came down"}</Badge></div>}</td>
                    : status === "Won" ? <><td className="num">{a ? rs(a.quotedProfit) : "-"}</td><td className={`num ${a && a.actualProfit < 0 ? "loss" : ""}`}>{a ? rs(a.actualProfit) : <span className="muted">Not made yet</span>}</td></>
                    : <td>{d.why}</td>}
                </tr>);
            })}
            {!list.length && <tr><td colSpan={6} className="muted">{status === "Open" ? "No quotation is waiting for a reply." : status === "Won" ? "No quotation has become an order yet." : "No quotation was refused."}</td></tr>}
          </tbody></table></div>
        {status === "Won" && list.length > 0 && <p className="muted">Profit is for one piece, before office, rent and repairs.</p>}
      </section>
    </>
  );
}
