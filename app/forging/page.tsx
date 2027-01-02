"use client";
import Link from "next/link";
import { gradeLabel } from "@/lib/forging";
import { opsOf } from "@/lib/forging-modules";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";

/** Job Card se pehle ki entry. Sirf dekhne ke liye: naya maal Job Card se banta hai. */
const PLACES: [string, string, string][] = [
  ["Make pieces, rework, second quality, scrap", "/job-cards", "Job Cards"], ["Grade stock, heat numbers", "/items?tab=grades", "Items & Stock"],
  ["Sale, sales return, scrap sale, freight", "/dispatch", "Dispatch"], ["Heat treatment, PPAP, rejection report", "/quality", "Quality"],
  ["Tool room", "/machines", "Dies & Machines"], ["Burning loss, fuel and power", "/reports?tab=burning", "Reports"],
];
export default function OldForgingPage() {
  const { db, ready, role } = useStore();
  if (!ready) return null;
  const name = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "-", old = (db.forgingBatches ?? []).filter((b) => !b.jobCard), cuts = opsOf(db, "BilletCutting");
  return (
    <>
      <h1>Old forging records</h1>
      <p className="sub">Entries made before job cards. They can be seen here but not added. New work is done on these pages:</p>
      <section className="card"><dl className="job-facts">{[...PLACES, ...(role === "manager" ? [["Wages, bill correction, GSTR-2B", "/accounts?tab=Bill correction", "Accounts"] as [string, string, string]] : [])].map(([what, href, page]) =>
        <div key={what}><dt>{what}</dt><dd><Link href={href}>{page}</Link></dd></div>)}</dl></section>
      <section className="card mt"><h2>Batches</h2><div className="table-wrap"><table>
        <thead><tr><th>Batch</th><th>Steel</th><th>Made</th><th>Scrap</th><th>Burning loss</th></tr></thead>
        <tbody>{old.map((b) => <tr key={b.id}><td><strong>{b.number}</strong><div className="muted">{fmtDate(b.date)}</div></td><td>{name(b.rawItemId)}, {b.issueKg} kg{b.heatNumber ? <div className="muted">Heat {b.heatNumber}</div> : null}</td>
          <td>{name(b.outputItemId)}<div className="muted">{b.outputs.map((o) => `${gradeLabel(db, o.gradeId)}: ${o.qty}`).join(", ")}</div></td><td>{b.scrapKg + b.dustKg} kg</td><td>{b.burningLossKg} kg</td></tr>)}
          {!old.length && <tr><td colSpan={5} className="muted">No old batch.</td></tr>}</tbody></table></div></section>
      {cuts.length > 0 && <section className="card mt"><h2>Cutting</h2><div className="table-wrap"><table>
        <thead><tr><th>Entry</th><th>Heat</th><th>Billets</th><th>Weight</th></tr></thead>
        <tbody>{cuts.map((c) => <tr key={c.id}><td><strong>{c.number}</strong><div className="muted">{fmtDate(c.date)}</div></td><td>{c.heatNumber || "-"}</td><td>{c.qty}</td><td>{c.weightKg} kg</td></tr>)}</tbody></table></div></section>}
    </>);
}
