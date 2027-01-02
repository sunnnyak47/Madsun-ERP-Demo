"use client";
import { useState } from "react";
import { Field } from "@/components/ui";
import { gradeLabel } from "@/lib/forging";
import { rejectSummary, sortSummary } from "@/lib/quality";
import { useStore } from "@/lib/store";
import { todayISO } from "@/lib/types";

const n = (v: number, d = 1) => v.toLocaleString("en-IN", { maximumFractionDigits: d });

/** Rejection ka hisaab: Quality aur Forging dono page par yahi dikhta hai. */
export default function Rejection() {
  const { db } = useStore();
  const [by, setBy] = useState<"reason" | "die" | "machine" | "operator">("reason");
  const [days, setDays] = useState("90");
  const since = days ? new Date(Date.parse(todayISO()) - +days * 86400000).toISOString().slice(0, 10) : "";
  const r = rejectSummary(db, by, since), sorted = sortSummary(db, since);
  return (
    <section className="card">
      <h2>{r.made ? `${n(r.pieces)} of ${n(r.made)} pieces rejected, ${n(r.pieces / r.made * 100, 2)}%` : "No forging in this period"}</h2>
      <div className="form-grid">
        <Field label="See by"><select value={by} onChange={(e) => setBy(e.target.value as typeof by)}>
          <option value="reason">Reason</option><option value="die">Die</option><option value="machine">Machine</option><option value="operator">Operator</option></select></Field>
        <Field label="Jobs started in"><select value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 1 year</option><option value="">All time</option></select></Field>
      </div>
      {(sorted.rework > 0 || sorted.scrap > 0 || sorted.seconds.size > 0) && <dl className="job-facts">
        {([["Sent for rework", sorted.rework], ["Saved by rework", sorted.saved], ["Still in rework", sorted.open],
          ...[...sorted.seconds].map(([g, q]) => [gradeLabel(db, g), q]), ["Scrapped in quality", sorted.scrap]] as [string, number][]).filter(([, q]) => q > 0).map(([a, q]) => <div key={a}><dt>{a}</dt><dd>{n(q)}</dd></div>)}</dl>}
      {r.list.length > 0 && <div className="table-wrap"><table>
        <thead><tr><th>{by[0].toUpperCase() + by.slice(1)}</th>{by !== "reason" && <th>Pieces made</th>}<th>Rejected</th><th>Weight</th><th>Share of pieces made</th></tr></thead>
        <tbody>{r.list.map((g) => <tr key={g.name}><td><strong data-no-translate={by !== "reason" || undefined}>{g.name}</strong></td>{by !== "reason" && <td>{n(g.made)}</td>}
          <td>{n(g.pieces)}</td><td>{n(g.kg)} kg</td><td>{n(g.pct, 2)}%</td></tr>)}</tbody></table></div>}
      <p className="muted">Counted from job cards: rejected at forging, sold as second quality or scrapped in quality, and failed lots that were scrapped. Pieces saved by rework are not counted.</p>
    </section>);
}
