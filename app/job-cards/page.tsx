"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge, Field } from "@/components/ui";
import {
  createJob, dataOf, goodOf, isRunning, isStopped, jobCards, jobStatus, needsNow, openOrderLines,
  recipeFor, STAGES, stageLabel, stageOf, steelItems,
} from "@/lib/job-card";
import { jobDue } from "@/lib/planning";
import { useStore } from "@/lib/store";
import { takeQueryParam } from "@/lib/use-filter";
import { fmtDate, todayISO, type ForgingOp } from "@/lib/types";

const n = (v: number) => v.toLocaleString("en-IN");
const pcs = (v: number) => `${n(v)} ${v === 1 ? "piece" : "pieces"}`;
const jobTone = (s: string) => s === "Stopped" || s === "Scrapped" ? "red" : s === "Dispatched" ? "green" : s === "Running" ? "amber" : "grey";

export default function JobCards() {
  const { db, role, ready } = useStore();
  const [tab, setTab] = useState<"today" | "all">("today");
  const [adding, setAdding] = useState(false);
  // Planning se "Make a job" dabaya: form khula, wahi order chuna hua.
  const [first, setFirst] = useState("");
  useEffect(() => { const k = takeQueryParam("new"); if (k) { setFirst(k); setAdding(true); } }, []);
  const [show, setShow] = useState("Running");
  const [q, setQ] = useState("");
  const jobs = jobCards(db), running = jobs.filter(isRunning), needs = needsNow(db);
  const name = (j: ForgingOp) => db.items.find((i) => i.id === j.itemId)?.name ?? "-";
  const manager = role === "manager";
  const customer = (j: ForgingOp) => db.customers.find((c) =>
    c.id === (db.salesOrders ?? []).find((o) => o.id === dataOf(j).orderId)?.customerId)?.name ?? "";
  if (!ready) return null;

  const list = jobs.filter((j) => (show === "All" || (show === "Running") === isRunning(j)) &&
    [j.number, name(j), dataOf(j).orderNumber, dataOf(j).mat?.heat, customer(j)].join(" ").toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="flex">
        <div style={{ flex: "1 1 260px" }}>
          <h1>Job Cards</h1>
          <p className="muted">{running.length} {running.length === 1 ? "job" : "jobs"} running. Open a job to do its next step.</p>
        </div>
        {!adding && <Link className="btn btn-ghost" href="/planning?tab=machines">Machine plan</Link>}
        {manager && !adding && <button className="btn" onClick={() => setAdding(true)}>New job</button>}
      </div>
      {adding && manager && <NewJob first={first} onClose={() => setAdding(false)} />}
      <div className="tabs mt" role="group" aria-label="View">
        <button className={`tab ${tab === "today" ? "tab-active" : ""}`} aria-pressed={tab === "today"} onClick={() => setTab("today")}>Today</button>
        <button className={`tab ${tab === "all" ? "tab-active" : ""}`} aria-pressed={tab === "all"} onClick={() => setTab("all")}>All job cards</button>
      </div>
      {tab === "today" ? (
        <div className="job-layout">
          <section>
            <h2>Where every job is</h2>
            <div className="job-board">
              {STAGES.map(([k, label]) => {
                const here = running.filter((j) => stageOf(dataOf(j)) === k);
                return (
                  <div className="job-lane" key={k}>
                    <div className="job-lane-name">{label}<span>{here.length}</span></div>
                    <div className="job-lane-list">
                      {here.length === 0 && <span className="muted">No job here</span>}
                      {here.map((j) => {
                        const d = dataOf(j), late = d.due && d.due < todayISO();
                        return (
                          <Link key={j.id} href={`/job-cards/${j.number}`} className={`job-chip ${isStopped(d) ? "job-chip-bad" : ""}`}>
                            <strong data-no-translate>{j.number} {name(j)}</strong>
                            <span>{isStopped(d) ? "Failed, stopped" : k === "ht" && d.ht ? `Outside, due ${fmtDate(d.ht.due)}`
                              : `${pcs(goodOf(d, j.qty))}, ${late ? "late since" : "due"} ${fmtDate(d.due)}`}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="card">
            <h2>Needs you now</h2>
            {needs.length === 0 ? <p className="muted">Nothing is stuck.</p> : (
              <ul className="job-needs">
                {needs.map((x) => (
                  <li key={x.key} className={x.bad ? "job-need-bad" : ""}><span>{x.text}</span>
                    <Link className="btn btn-ghost btn-sm" href={x.href}>{x.action}</Link></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : (
        <section className="card">
          <div className="form-grid">
            <Field label="Search"><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job, item, order or heat" /></Field>
            <Field label="Show"><select value={show} onChange={(e) => setShow(e.target.value)}>
              <option>Running</option><option>Finished</option><option>All</option></select></Field>
          </div>
          <div className="table-wrap"><table>
            <thead><tr><th>Job</th>{manager && <th>Customer</th>}<th>Pieces</th><th>Heat</th><th>Now at</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((j) => { const d = dataOf(j); return (
                <tr key={j.id}>
                  <td><Link href={`/job-cards/${j.number}`}><strong>{j.number}</strong> {name(j)}</Link></td>
                  {manager && <td>{customer(j)}</td>}
                  <td>{n(goodOf(d, j.qty))}</td><td>{d.mat?.heat ?? "Not given"}</td>
                  <td>{stageLabel(stageOf(d))}</td><td>{fmtDate(d.due)}</td>
                  <td><Badge tone={jobTone(jobStatus(d))}>{jobStatus(d)}</Badge></td>
                </tr>); })}
              {list.length === 0 && <tr><td colSpan={manager ? 7 : 6} className="muted">No job card here yet.</td></tr>}
            </tbody>
          </table></div>
        </section>
      )}
    </>
  );
}

function NewJob({ onClose, first }: { onClose: () => void; first: string }) {
  const { db, act, saving, user } = useStore();
  const router = useRouter();
  const lines = openOrderLines(db);
  const fill = (key: string) => {
    const row = lines.find((l) => l.key === key), r = row ? recipeFor(db, row.line.itemId) : undefined;
    return { key, pcs: String(row?.free ?? ""), due: row ? jobDue(db, row.order, row.line, row.free) : "", rawItemId: r?.rawItemId ?? "",
      cutKg: r?.cutKg ? String(r.cutKg) : "", pieceKg: r?.pieceKg ? String(r.pieceKg) : "", unit: r?.unit ?? "HRC" as "HRC" | "BHN",
      lo: r?.lo ? String(r.lo) : "", hi: r?.hi ? String(r.hi) : "", needHt: r?.needHt ?? true };
  };
  const [f, setF] = useState(() => fill((lines.find((l) => l.key === first) ?? lines[0])?.key ?? ""));
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    let number = "";
    const e = act((d) => {
      const r = createJob(d, { lineKey: f.key, pcs: +f.pcs, due: f.due, rawItemId: f.rawItemId, cutKg: +f.cutKg, pieceKg: +f.pieceKg,
        unit: f.unit, lo: +f.lo, hi: +f.hi, needHt: f.needHt, by: user?.username });
      if ("error" in r) return r.error;
      number = r.job.number;
    });
    if (e) setErr(e); else router.push(`/job-cards/${number}`);
  };
  if (!lines.length) return (
    <section className="card mt"><h2>New job</h2>
      <p>Every open order already has a job, or there is no open order. Make a sales order first.</p>
      <div className="flex"><Link className="btn" href="/sales">Go to sales orders</Link>
        <button className="btn btn-ghost" onClick={onClose}>Close</button></div></section>
  );
  const cust = (id: string) => db.customers.find((c) => c.id === id)?.name ?? "";
  return (
    <section className="card mt">
      <h2>New job</h2>
      <Field label="Order"><select value={f.key} onChange={(e) => setF(fill(e.target.value))}>
        {lines.map((l) => <option key={l.key} value={l.key}>{l.order.number}, {cust(l.order.customerId)}: {db.items.find((i) => i.id === l.line.itemId)?.name}, {pcs(l.free)} left</option>)}
      </select></Field>
      <div className="form-grid mt">
        <Field label="Pieces to make"><input type="number" min="1" inputMode="numeric" value={f.pcs} onChange={set("pcs")} /></Field>
        <Field label="Due date"><input type="date" value={f.due} onChange={set("due")} /></Field>
        <Field label="Steel"><select value={f.rawItemId} onChange={set("rawItemId")}><option value="">Select</option>
          {steelItems(db).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Weight of one billet (kg)"><input type="number" min="0" step="any" inputMode="decimal" value={f.cutKg} onChange={set("cutKg")} /></Field>
        <Field label="Weight of one finished piece (kg)"><input type="number" min="0" step="any" inputMode="decimal" value={f.pieceKg} onChange={set("pieceKg")} /></Field>
        <Field label="Hardness, lowest"><input type="number" min="0" step="any" inputMode="decimal" value={f.lo} onChange={set("lo")} /></Field>
        <Field label="Hardness, highest"><input type="number" min="0" step="any" inputMode="decimal" value={f.hi} onChange={set("hi")} /></Field>
        <Field label="Hardness unit"><select value={f.unit} onChange={set("unit")}><option>HRC</option><option>BHN</option></select></Field>
      </div>
      <label className="flex"><input type="checkbox" checked={f.needHt} onChange={(e) => setF({ ...f, needHt: e.target.checked })} />
        <span>This job goes outside for heat treatment</span></label>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      <div className="flex mt"><button className="btn" disabled={saving} onClick={save}>Make job card</button>
        <button className="btn btn-ghost" onClick={onClose}>Close</button></div>
    </section>
  );
}
