"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Field } from "@/components/ui";
import { opsOf } from "@/lib/forging-modules";
import { CRACK_METHODS, dataOf, jobByNumber, SIZE_CHECKS } from "@/lib/job-card";
import { lotFail, openFails } from "@/lib/lot-hold";
import { lastTest, rejectSummary, saveTest, sortSummary } from "@/lib/quality";
import { HeatTreatmentWork, Ppap } from "@/components/ForgingSections";
import { gradeLabel } from "@/lib/forging";
import { useStore } from "@/lib/store";
import { fmtDate, todayISO, type ForgingOp } from "@/lib/types";

const n = (v: number, d = 1) => v.toLocaleString("en-IN", { maximumFractionDigits: d });
const reading = (t: ForgingOp) => `${n(t.qty)}${Number(t.data.high ?? t.qty) > t.qty ? ` to ${n(Number(t.data.high))}` : ""} ${String(t.data.unit ?? "")}`;

export default function QualityPage() {
  const { db, ready, role } = useStore();
  const [tab, setTab] = useState<"tests" | "rejects" | "heat" | "ppap">("tests");
  const [adding, setAdding] = useState<string | null>(null);
  const [ok, setOk] = useState<{ bad: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const p = new URLSearchParams(window.location.search), lot = p.get("lot"), heat = p.get("heat");
    if (lot) setAdding(`lot|${lot}`); else if (heat) setAdding(`heat|${heat}`);
  }, []);
  if (!ready) return null;
  const name = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "-";
  const waiting = openFails(db), tests = opsOf(db, "HardnessTest").filter((t) =>
    [t.number, t.batchNumber, t.heatNumber, name(t.itemId)].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  const latest = (t: ForgingOp) => {
    const j = t.batchNumber ? jobByNumber(db, t.batchNumber) : undefined;
    return j ? dataOf(j).qc?.test === t.number : !!t.batchNumber && t.status === "Pass" && lastTest(db, t.batchNumber, "")?.number === t.number;
  };
  return (
    <>
      <div className="flex"><h1 style={{ flex: 1 }}>Quality</h1>
        {role !== "purchase" && adding === null && tab === "tests" && <button className="btn" onClick={() => { setAdding(""); setOk(null); }}>New test</button>}</div>
      {ok && <div className={`alert ${ok.bad ? "alert-error" : "alert-ok"}`} role="status">{ok.text}</div>}
      {adding !== null && role !== "purchase" ? <NewTest key={adding} first={adding} onClose={() => setAdding(null)}
        onSaved={(t, pass) => { setAdding(null); setOk({ bad: !pass, text: pass ? `Test ${t.number} passed.` : `Test ${t.number} failed. These pieces cannot be sold until a new test passes.` }); }} /> : <>
        <div className="tabs mt" role="group" aria-label="View">
          <button className={`tab ${tab === "tests" ? "tab-active" : ""}`} aria-pressed={tab === "tests"} onClick={() => setTab("tests")}>Tests</button>
          <button className={`tab ${tab === "rejects" ? "tab-active" : ""}`} aria-pressed={tab === "rejects"} onClick={() => setTab("rejects")}>Rejection</button>
          <button className={`tab ${tab === "heat" ? "tab-active" : ""}`} aria-pressed={tab === "heat"} onClick={() => setTab("heat")}>Heat treatment</button>
          <button className={`tab ${tab === "ppap" ? "tab-active" : ""}`} aria-pressed={tab === "ppap"} onClick={() => setTab("ppap")}>PPAP documents</button>
        </div>
        {tab === "tests" ? <section className="card">
          {waiting.length > 0 && <div className="alert alert-error">Cannot be sold until a new test passes: <span data-no-translate>{waiting.map((t) => t.batchNumber ? `lot ${t.batchNumber}` : `heat ${t.heatNumber}`).join(", ")}</span></div>}
          <Field label="Search"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Test, lot, heat or item" /></Field>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Test</th><th>Lot</th><th>Heat</th><th>Hardness</th><th>Crack check</th><th>Result</th><th>Certificate</th></tr></thead>
            <tbody>{tests.slice(0, 100).map((t) => (
              <tr key={t.id}><td className="nowrap"><strong>{t.number}</strong><div className="muted">{fmtDate(t.date)}</div></td>
                <td>{t.batchNumber ? jobByNumber(db, t.batchNumber) ? <Link href={`/job-cards/${t.batchNumber}`}>{t.batchNumber}</Link> : t.batchNumber : "Whole heat"}<div className="muted" data-no-translate>{name(t.itemId)}</div></td>
                <td className="nowrap">{t.heatNumber || "-"}</td><td className="nowrap">{reading(t)}<div className="muted">Limit {String(t.data.minLimit)} to {String(t.data.maxLimit)}</div></td>
                <td>{t.data.mpiResult === "Pass" ? "No crack" : t.data.mpiResult === "Fail" ? "Crack found" : "Not checked"}</td>
                <td><Badge tone={t.status === "Pass" ? "green" : "red"}>{t.status}</Badge></td>
                <td>{t.status === "Pass" && latest(t) && role === "manager" ? <Link href={`/print/certificate/${t.batchNumber}`}>Print</Link> : <span className="muted">-</span>}</td></tr>))}
              {!tests.length && <tr><td colSpan={7} className="muted">No test found.</td></tr>}</tbody>
          </table></div></section> : tab === "heat" ? <HeatTreatmentWork /> : tab === "ppap" ? <Ppap /> : <Rejection />}</>}
    </>
  );
}

function Rejection() {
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

function NewTest({ first, onClose, onSaved }: { first: string; onClose: () => void; onSaved: (t: ForgingOp, pass: boolean) => void }) {
  const { db, act, saving, user } = useStore();
  const lots = (db.forgingBatches ?? []).filter((b) => !b.jobCard);
  const heats = [...new Map(opsOf(db, "HeatLot").map((h) => [h.heatNumber ?? "", h])).values()];
  const limits = (pick: string) => {
    const [kind, no] = pick.split("|"), t = pick ? lastTest(db, kind === "lot" ? no : "", kind === "heat" ? no : "") : undefined;
    return { pick, unit: String(t?.data.unit ?? "HRC"), lo: String(t?.data.minLimit ?? ""), hi: String(t?.data.maxLimit ?? "") };
  };
  const [f, setF] = useState(() => ({ ...limits(first), tested: "", low: "", high: "", crack: "", method: CRACK_METHODS[0], size: "", tester: "" }));
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setErr(null); };
  const num = (k: "tested" | "low" | "high" | "lo" | "hi", label: string) => (
    <Field label={label}><input type="number" min="0" step="any" inputMode="decimal" value={f[k]} onChange={set(k)} /></Field>);
  const save = () => {
    const [kind, no = ""] = f.pick.split("|"); let made: { op: ForgingOp; pass: boolean } | undefined;
    const e = act((d) => {
      const r = saveTest(d, {
        lot: kind === "lot" ? no : "", heat: kind === "heat" ? no : "", itemId: heats.find((h) => h.heatNumber === no)?.itemId ?? "",
        tested: +f.tested, low: +f.low, high: +f.high, unit: f.unit as "HRC" | "BHN", lo: +f.lo, hi: +f.hi, crack: f.crack, method: f.method, size: f.size, tester: f.tester, by: user?.username,
      });
      if ("error" in r) return r.error;
      made = r;
    });
    if (e) setErr(e); else if (made) onSaved(made.op, made.pass);
  };
  return (
    <section className="card mt"><h2>New test</h2>
      <p className="muted">A lot on a job card is tested at the Quality stage of that card.</p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="What is tested"><select value={f.pick} onChange={(e) => { setF({ ...f, ...limits(e.target.value) }); setErr(null); }}><option value="">Select</option>
          <optgroup label="Lots">{lots.map((b) => <option key={b.id} value={`lot|${b.number}`}>{b.number}, {db.items.find((i) => i.id === b.outputItemId)?.name}{lotFail(db, b.number) ? ", failed" : ""}</option>)}</optgroup>
          <optgroup label="Whole heat">{heats.map((h) => <option key={h.id} value={`heat|${h.heatNumber}`}>{h.heatNumber}, {db.items.find((i) => i.id === h.itemId)?.name}</option>)}</optgroup></select></Field>
        {f.pick && <><div className="form-grid mt">
          {num("lo", "Hardness limit, lowest")}{num("hi", "Hardness limit, highest")}
          <Field label="Hardness unit"><select value={f.unit} onChange={set("unit")}><option>HRC</option><option>BHN</option></select></Field>
          {num("tested", "Pieces tested")}{num("low", "Lowest reading")}{num("high", "Highest reading")}
          <Field label="Crack check"><select value={f.crack} onChange={set("crack")}><option value="">Select</option><option>No crack</option><option>Crack found</option><option>Not checked</option></select></Field>
          {f.crack && f.crack !== "Not checked" && <Field label="How cracks were checked"><select value={f.method} onChange={set("method")}>{CRACK_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>}
          <Field label="Size check with drawing"><select value={f.size} onChange={set("size")}><option value="">Select</option>{SIZE_CHECKS.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Tested by"><input value={f.tester} onChange={set("tester")} /></Field>
        </div></>}
        {err && <div className="alert alert-error" role="alert">{err}</div>}
        <div className="flex mt"><button className="btn" disabled={saving || !f.pick}>Save result</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button></div>
      </form></section>);
}
