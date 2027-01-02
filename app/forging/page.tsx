"use client";
import Link from "next/link";
import { BurningLoss, Energy, HeatNumbers, HeatTreatmentWork, ScrapSale, ToolRoom } from "@/components/ForgingSections";
import { GradeSetup, GradeStock } from "@/components/GradeSections";
import PageTabs from "@/components/PageTabs";
import Rejection from "@/components/Rejection";
import { gradeLabel } from "@/lib/forging";
import { opsOf } from "@/lib/forging-modules";
import { dataOf, isRunning, isStopped, jobCards, reworkOpen } from "@/lib/job-card";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";

/** Forging ka sab kuch ek jagah. Yahi hisse apne page par bhi hain, data ek hi hai. */
export default function ForgingPage() {
  const { db, ready, role } = useStore();
  if (!ready) return null;
  const old = (db.forgingBatches ?? []).some((b) => !b.jobCard) || opsOf(db, "BilletCutting").length > 0;
  return <PageTabs title="Forging" tabs={[
    { key: "work", label: "Work", view: <Work /> },
    { key: "grades", label: "Grade stock", view: <GradeStock /> },
    { key: "rejects", label: "Rejection", view: <Rejection /> },
    { key: "heat", label: "Heat numbers", view: <HeatNumbers /> },
    { key: "ht", label: "Heat treatment", view: <HeatTreatmentWork /> },
    { key: "burning", label: "Burning loss", view: <BurningLoss /> },
    { key: "energy", label: "Fuel and power", view: <Energy /> },
    { key: "scrap", label: "Scrap sale", view: <ScrapSale /> },
    { key: "tools", label: "Tool room", view: <ToolRoom /> },
    { key: "setup", label: "Rates and packing", view: <GradeSetup />, show: role === "manager" },
    { key: "old", label: "Old records", view: <OldRecords />, show: old },
  ]} />;
}

const LINKS: [string, string, string, boolean?][] = [
  ["Make pieces: steel, cutting, forging, quality, packing", "/job-cards", "Job Cards"],
  ["What to deliver when, and which machine makes it", "/planning", "Planning"],
  ["Work out a rate for a customer", "/quotations", "Quotations", true],
  ["Sell first or second quality pieces", "/dispatch", "Dispatch"],
  ["Goods came back from a customer", "/dispatch?tab=returns", "Sales return"],
  ["Weighbridge slip", "/dispatch?tab=weighbridge", "Weighbridge"],
  ["Export packing list", "/dispatch?tab=export", "Export packing"],
  ["PPAP documents", "/quality?tab=ppap", "PPAP"],
  ["Dies, machines and repairs", "/machines", "Dies & Machines"],
  ["Transport charges", "/dispatch?tab=freight", "Freight", true],
  ["Piece-rate wages", "/accounts?tab=Wages", "Wages", true],
  ["Invoice made for the wrong grade", "/accounts?tab=Bill correction", "Bill correction", true],
  ["Match purchase bills with GSTR-2B", "/accounts?tab=GSTR-2B", "GSTR-2B", true],
];
function Work() {
  const { db, role } = useStore();
  const jobs = jobCards(db), count = (f: (j: (typeof jobs)[number]) => boolean) => jobs.filter(f).length;
  const rework = jobs.reduce((t, j) => t + reworkOpen(dataOf(j)), 0);
  return (
    <div className="grid">
      <section className="card">
        <div className="flex"><h2 style={{ flex: 1, margin: 0 }}>Jobs now</h2><Link className="btn" href="/job-cards">Open job cards</Link></div>
        <dl className="job-facts">{([["Running", count(isRunning)], ["Stopped in quality", count((j) => isStopped(dataOf(j)))], ["Pieces in rework", rework]] as [string, number][])
          .map(([a, v]) => <div key={a}><dt>{a}</dt><dd>{v.toLocaleString("en-IN")}</dd></div>)}</dl></section>
      <section className="card"><h2>Other forging work</h2>
        <dl className="job-facts">{LINKS.filter(([, , , manager]) => !manager || role === "manager").map(([what, href, page]) =>
          <div key={href}><dt>{what}</dt><dd><Link href={href}>{page}</Link></dd></div>)}</dl></section>
    </div>);
}

/** Job Card se pehle ki entry. Sirf dekhne ke liye: naya maal Job Card se banta hai. */
function OldRecords() {
  const { db } = useStore();
  const name = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "-", old = (db.forgingBatches ?? []).filter((b) => !b.jobCard), cuts = opsOf(db, "BilletCutting");
  return (
    <>
      <p className="sub">Made before job cards. They can be seen here but not added.</p>
      <section className="card"><h2>Batches</h2><div className="table-wrap"><table>
        <thead><tr><th>Batch</th><th>Steel</th><th>Made</th><th>Scrap</th><th>Burning loss</th></tr></thead>
        <tbody>{old.map((b) => <tr key={b.id}><td><strong>{b.number}</strong><div className="muted">{fmtDate(b.date)}</div></td><td>{name(b.rawItemId)}, {b.issueKg} kg{b.heatNumber ? <div className="muted">Heat {b.heatNumber}</div> : null}</td>
          <td>{name(b.outputItemId)}<div className="muted">{b.outputs.map((o) => `${gradeLabel(db, o.gradeId)}: ${o.qty}`).join(", ")}</div></td><td>{b.scrapKg + b.dustKg} kg</td><td>{b.burningLossKg} kg</td></tr>)}
          {!old.length && <tr><td colSpan={5} className="muted">No old batch.</td></tr>}</tbody></table></div></section>
      {cuts.length > 0 && <section className="card mt"><h2>Cutting</h2><div className="table-wrap"><table>
        <thead><tr><th>Entry</th><th>Heat</th><th>Billets</th><th>Weight</th></tr></thead>
        <tbody>{cuts.map((c) => <tr key={c.id}><td><strong>{c.number}</strong><div className="muted">{fmtDate(c.date)}</div></td><td>{c.heatNumber || "-"}</td><td>{c.qty}</td><td>{c.weightKg} kg</td></tr>)}</tbody></table></div></section>}
    </>);
}
