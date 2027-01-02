"use client";
import { useEffect, useState } from "react";
import { Badge, Field } from "@/components/ui";
import { addDie, dieByCode, dieStatus, opsOf } from "@/lib/forging-modules";
import { workCost } from "@/lib/bills";
import {
  addMachine, dieState, doService, machineNames, machineRow, nowLocal, openRepair, OWN, planService, receiveDie, repairsOf,
  retireDie, sendDie, servicesOf, showTime, startMachine, stopHours, stopMachine, type DieState,
} from "@/lib/shop-floor";
import { ToolRoom } from "@/components/ForgingSections";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO, type DB } from "@/lib/types";

const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const dieTone = (s: DieState) => s === "Ready" ? "green" : s === "Life finished" ? "red" : s === "Retired" ? "grey" : "amber";
const plus = (days: number) => new Date(Date.parse(todayISO()) + days * 86400000).toISOString().slice(0, 10);
type Run = (fn: (d: DB) => string | void, ok: string) => boolean;
type F = Record<string, string>;

/** Ek waqt mein ek hi cheez: pehle list, phir ek die ya ek machine. */
export default function MachinesPage() {
  const { db, act, ready, role } = useStore();
  const [tab, setTab] = useState<"dies" | "machines" | "tools">("dies");
  const [open, setOpen] = useState("");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), die = q.get("die"), machine = q.get("machine");
    if (machine) { setTab("machines"); setOpen(machine); } else if (die) setOpen(die);
  }, []);
  if (!ready) return null;
  const go = (t: "dies" | "machines" | "tools", name = "") => { setTab(t); setOpen(name); setNote(null); };
  const run: Run = (fn, ok) => { const e = act(fn); setNote({ bad: !!e, text: e ?? ok }); return !e; };
  const props = { run, open, setOpen: (name: string) => { setOpen(name); setNote(null); } };
  return (
    <>
      <h1>Dies & Machines</h1>
      <div className="tabs mt" role="group" aria-label="View">
        <button className={`tab ${tab === "dies" ? "tab-active" : ""}`} aria-pressed={tab === "dies"} onClick={() => go("dies")}>Dies</button>
        <button className={`tab ${tab === "machines" ? "tab-active" : ""}`} aria-pressed={tab === "machines"} onClick={() => go("machines")}>Machines</button>
        <button className={`tab ${tab === "tools" ? "tab-active" : ""}`} aria-pressed={tab === "tools"} onClick={() => go("tools")}>Tool room</button>
      </div>
      <div aria-live="polite">{note && <div className={`alert ${note.bad ? "alert-error" : "alert-ok"}`} role={note.bad ? "alert" : "status"}>{note.text}</div>}</div>
      {tab === "tools" ? <ToolRoom /> : tab === "dies" ? (open && dieByCode(db, open) ? <OneDie key={open} code={dieByCode(db, open)!.dieId!} {...props} /> : <Dies {...props} />)
        : open && machineNames(db).includes(open) ? <OneMachine key={open} name={open} {...props} /> : <Machines {...props} />}
      {role === "purchase" && <p className="muted">The Store Keeper or Manager makes entries here.</p>}
    </>
  );
}

interface P { run: Run; open: string; setOpen: (name: string) => void }
/** Chhota form: naam se khaane, ek button. */
function useForm(first: F) {
  const [f, setF] = useState(first);
  const set = (k: string) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  const text = (k: string, label: string, list?: string[]) => (
    <Field label={label}><input value={f[k] ?? ""} onChange={set(k)} list={list ? `m-${k}` : undefined} />
      {list && <datalist id={`m-${k}`}>{list.map((v) => <option key={v} value={v} />)}</datalist>}</Field>);
  const num = (k: string, label: string) => (
    <Field label={label}><input type="number" min="0" step="any" inputMode="decimal" value={f[k] ?? ""} onChange={set(k)} /></Field>);
  const date = (k: string, label: string, type = "date") => (
    <Field label={label}><input type={type} value={f[k] ?? ""} onChange={set(k)} /></Field>);
  return { f, setF, set, text, num, date };
}
const parties = (db: DB) => [OWN, ...new Set([...opsOf(db, "DieResinking"), ...opsOf(db, "Breakdown"), ...opsOf(db, "Maintenance")]
  .map((o) => String(o.data.party ?? "")).filter((p) => p && p !== OWN))];
const BillNote = () => <p className="muted">If an outside party did the work, enter its bill in Accounts, Bills, Repairs. The cost is booked there, one time.</p>;

function Dies({ run, setOpen }: P) {
  const { db, role, saving, user } = useStore();
  const [adding, setAdding] = useState(false);
  const { f, setF, set, text, num } = useForm({ code: "", name: "", itemId: "", life: "", used: "0", cost: "" });
  const list = opsOf(db, "Die"), money = role !== "store_keeper";
  const items = db.items.filter((i) => !i.deleted && (i.category === "Semi-Finished" || i.category === "Finished Good"));
  if (adding) return (
    <section className="card"><h2>Add a die</h2>
      <form noValidate onSubmit={(e) => { e.preventDefault();
        if (run((d) => {
          if (!f.itemId) return "Choose the item this die makes.";
          if (!Number.isInteger(+f.used) || +f.used < 0) return "Enter the hits already done, or 0.";
          const r = addDie(d, { code: f.code, name: f.name, itemId: f.itemId, lifeShots: +f.life, currentShots: +f.used, cost: +f.cost || 0, createdBy: user?.username });
          if ("error" in r) return r.error;
        }, `Die ${f.code.toUpperCase()} is added. Choose it at the Forging stage of a job.`)) { setAdding(false); setF({ code: "", name: "", itemId: "", life: "", used: "0", cost: "" }); }
      }}>
        <div className="form-grid">
          {text("code", "Die number")}{text("name", "Die name")}
          <Field label="Item it makes"><select value={f.itemId} onChange={set("itemId")}><option value="">Select</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
          {num("life", "Life in hits")}{num("used", "Hits already done")}{num("cost", "Cost of the die (₹)")}
        </div>
        <p className="muted">Write the word Trimming in the name of a trimming die, so it is not offered for forging.</p>
        <div className="flex mt"><button className="btn" disabled={saving}>Add die</button>
          <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Close</button></div>
      </form></section>);
  return (
    <section className="card">
      <div className="flex"><h2 style={{ flex: 1 }}>All dies</h2>{role === "manager" && <button className="btn" onClick={() => setAdding(true)}>Add a die</button>}</div>
      <div className="table-wrap mt"><table>
        <thead><tr><th>Die</th><th>Status</th><th>Hits left</th><th>Used</th>{money && <th>Die cost per piece</th>}</tr></thead>
        <tbody>{list.map((o) => { const s = dieStatus(db, o.dieId!)!, state = dieState(db, o.dieId!); return (
          <tr key={o.id}><td><button className="link" onClick={() => setOpen(o.dieId!)}><strong data-no-translate>{o.dieId}</strong></button>
              <div className="muted" data-no-translate>{String(o.data.name ?? "")}</div></td>
            <td className="nowrap"><Badge tone={dieTone(state)}>{state}</Badge></td><td>{n(s.remainingShots)}</td><td><DieBar pct={s.usedPct} /></td>
            {money && <td>{inr(s.plannedCostPerPiece)}</td>}</tr>); })}
          {!list.length && <tr><td colSpan={5} className="muted">No die is added yet.</td></tr>}</tbody>
      </table></div>
    </section>);
}
const DieBar = ({ pct }: { pct: number }) => (
  <span className="die-use"><span className="die-bar" aria-hidden="true"><i className={pct >= 100 ? "die-bad" : pct >= 80 ? "die-warn" : ""} style={{ width: `${Math.min(100, pct)}%` }} /></span>{n(pct)}%</span>);

function OneDie({ code, run, setOpen }: P & { code: string }) {
  const { db, role, saving, user } = useStore();
  const s = dieStatus(db, code)!, state = dieState(db, code), out = openRepair(db, code), manager = role === "manager", money = role !== "store_keeper";
  const [mode, setMode] = useState<"" | "send" | "retire">("");
  const { f, text, num, date } = useForm({ party: "", due: plus(7), cost: "", life: String(s.lifeShots), work: "", why: "" });
  const jobs = opsOf(db, "DieUsage").filter((o) => o.dieId === code), item = db.items.find((i) => i.id === s.die.itemId)?.name;
  const canWork = role !== "purchase";
  return (
    <>
      <p><button className="link" onClick={() => setOpen("")}>All dies</button></p>
      <div className="job-layout">
        <section className="card">
          <div className="flex"><h2 data-no-translate>{code} {String(s.die.data.name ?? "")}</h2><Badge tone={dieTone(state)}>{state}</Badge></div>
          <dl className="job-facts">
            <div><dt>Item it makes</dt><dd data-no-translate>{item ?? "Any item"}</dd></div>
            <div><dt>Hits left</dt><dd>{n(s.remainingShots)} of {n(s.lifeShots)}</dd></div>
            <div><dt>Hits since the last repair</dt><dd>{n(s.usedShots)}</dd></div>
            <div><dt>Hits in its whole life</dt><dd>{n(s.usedShots + s.pastShots)}</dd></div>
            {money && <><div><dt>Cost of the die</dt><dd>{inr(s.die.amount)}</dd></div>
              <div><dt>Repairs so far</dt><dd>{inr(s.repairCost)}</dd></div>
              <div><dt>Die cost per piece</dt><dd>{inr(s.plannedCostPerPiece)}</dd></div></>}
            {state === "Retired" && <div><dt>Retired on {fmtDate(String(s.die.data.retiredOn))}</dt><dd data-no-translate>{String(s.die.data.retireWhy)}</dd></div>}
          </dl>
          {out && canWork && <form noValidate onSubmit={(e) => { e.preventDefault();
            run((d) => receiveDie(d, { code, life: manager ? +f.life : undefined, work: f.work, by: user?.username }), `Die ${code} is back and can be used. Its hits count again from zero.`); }}>
            <h3>Receive from {String(out.data.party)}</h3>
            <p className="muted">Sent on {fmtDate(out.date)}, due back {fmtDate(String(out.data.due))}.</p>
            <div className="form-grid">{text("work", "What was done", ["Re-sinking", "Welding and re-sinking", "Polishing"])}{manager && num("life", "Life now, in hits")}</div>
            <button className="btn mt" disabled={saving}>Receive die</button>{String(out.data.party) !== OWN && <BillNote />}</form>}
          {!out && state !== "Retired" && canWork && mode === "" && <div className="job-other">
            <button className="btn" onClick={() => setMode("send")}>Send for repair</button>
            {manager && <button className="btn btn-ghost" onClick={() => setMode("retire")}>Retire this die</button>}</div>}
          {!out && mode === "send" && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => sendDie(d, { code, party: f.party, due: f.due, cost: f.cost ? +f.cost : undefined, by: user?.username }), `Die ${code} is out for repair. No job can use it until it is back.`)) setMode(""); }}><div>
            <h3>Send for repair</h3>
            <div className="form-grid">{text("party", "Who repairs it", parties(db))}{date("due", "Due back")}{manager && num("cost", "Agreed cost before GST (₹)")}</div>
            <div className="flex mt"><button className="btn" disabled={saving}>Send die</button>
              <button type="button" className="btn btn-ghost" onClick={() => setMode("")}>Go back</button></div></div></form>}
          {!out && mode === "retire" && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => retireDie(d, code, f.why), `Die ${code} is retired.`)) setMode(""); }}><div>
            <h3>Retire this die</h3><p>No job can use it after this. Its history stays.</p>{text("why", "Reason")}
            <div className="flex mt"><button className="btn btn-danger" disabled={saving}>Retire this die</button>
              <button type="button" className="btn btn-ghost" onClick={() => setMode("")}>Go back</button></div></div></form>}
        </section>
        <section className="card"><h2>History</h2>
          <ul className="job-log" data-no-translate>
            {[...repairsOf(db, code).map((o) => ({ id: o.id, date: String(o.data.back ?? o.date), head: o.status === "Out" ? `Sent to ${String(o.data.party)}` : `${String(o.data.work ?? "Re-sinking")}, ${String(o.data.party ?? "")}`,
              text: `After ${n(o.qty)} hits${money && workCost(db, o) ? `, ${inr(workCost(db, o))}` : ""}` })),
              ...jobs.map((o) => ({ id: o.id, date: o.date, head: `${o.batchNumber ?? o.number}`, text: `${n(o.qty)} hits` }))]
              .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30).map((h) => (
                <li key={h.id}><strong>{h.head}</strong><span className="muted">{fmtDate(h.date)}</span><span>{h.text}</span></li>))}
            {!jobs.length && !repairsOf(db, code).length && <li className="muted">Nothing yet.</li>}</ul></section>
      </div>
    </>);
}

function Machines({ run, setOpen }: P) {
  const { db, role, saving } = useStore();
  const [adding, setAdding] = useState(false); const [name, setName] = useState("");
  const rows = machineNames(db).map((m) => machineRow(db, m)).sort((a, b) => Number(!!b.stop) - Number(!!a.stop));
  return (
    <section className="card">
      <div className="flex"><h2 style={{ flex: 1 }}>All machines</h2>{role === "manager" && !adding && <button className="btn" onClick={() => setAdding(true)}>Add a machine</button>}</div>
      {adding && <form noValidate className="mt" onSubmit={(e) => { e.preventDefault(); if (run((d) => addMachine(d, name), `${name.trim()} is added.`)) { setAdding(false); setName(""); } }}>
        <Field label="Machine name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="flex mt"><button className="btn" disabled={saving}>Add machine</button>
          <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>Close</button></div></form>}
      <div className="table-wrap mt"><table>
        <thead><tr><th>Machine</th><th>Status</th><th>Stopped this month</th><th>Next service</th></tr></thead>
        <tbody>{rows.map((r) => { const due = r.next ? String(r.next.data.dueDate) : ""; return (
          <tr key={r.machine}><td><button className="link" onClick={() => setOpen(r.machine)}><strong data-no-translate>{r.machine}</strong></button></td>
            <td>{r.stop ? <><Badge tone="red">Stopped</Badge><div className="muted" data-no-translate>{String(r.stop.data.reason)}</div></> : <Badge tone="green">Running</Badge>}</td>
            <td>{r.count ? `${n(r.hours)} hours, ${r.count} ${r.count === 1 ? "time" : "times"}` : "No stop"}</td>
            <td>{r.next ? <><span data-no-translate>{String(r.next.data.task)}</span><div className={due <= todayISO() ? "stock-low" : "muted"}>{due < todayISO() ? "Late, was due" : "Due"} {fmtDate(due)}</div></> : <span className="muted">Not planned</span>}</td></tr>); })}
          {!rows.length && <tr><td colSpan={4} className="muted">No machine is added yet.</td></tr>}</tbody>
      </table></div>
    </section>);
}

function OneMachine({ name, run, setOpen }: P & { name: string }) {
  const { db, role, saving, user } = useStore();
  const r = machineRow(db, name), plans = servicesOf(db, name), money = role !== "store_keeper", manager = role === "manager";
  const [mode, setMode] = useState("");
  const { f, setF, text, num, date } = useForm({ reason: "", from: nowLocal(), to: nowLocal(), work: "", party: OWN, cost: "", task: "", due: todayISO(), days: "30" });
  const cost = f.party.trim() && f.party !== OWN && manager ? num("cost", "Agreed cost before GST (₹)") : null;
  const amount = () => (cost && f.cost ? +f.cost : undefined);
  const start = (m: string) => { setMode(m); setF((o) => ({ ...o, from: nowLocal(), to: nowLocal(), party: OWN, cost: "" })); };
  const back = <button type="button" className="btn btn-ghost" onClick={() => setMode("")}>Go back</button>;
  const plan = plans.find((o) => o.id === mode);
  const history = [
    ...r.stops.map((o) => ({ id: o.id, date: String(o.data.from), head: String(o.data.reason), text: o.data.to ? `Stopped ${n(stopHours(o))} hours. ${String(o.data.work)}, ${String(o.data.party)}` : `Stopped since ${showTime(String(o.data.from))}`, op: o })),
    ...r.done.map((o) => ({ id: o.id, date: String(o.data.completedAt ?? o.date), head: String(o.data.task), text: `Service done${o.data.party ? `, ${String(o.data.party)}` : ""}`, op: o })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  return (
    <>
      <p><button className="link" onClick={() => setOpen("")}>All machines</button></p>
      <div className="job-layout">
        <section className="card">
          <div className="flex"><h2 data-no-translate>{name}</h2><Badge tone={r.stop ? "red" : "green"}>{r.stop ? "Stopped" : "Running"}</Badge></div>
          {r.stop && <div className="alert alert-error"><span data-no-translate>{String(r.stop.data.reason)}</span>. Stopped since {showTime(String(r.stop.data.from))}, {n(stopHours(r.stop))} hours. No job can use this machine now.</div>}
          <dl className="job-facts"><div><dt>Stopped this month</dt><dd>{r.count ? `${n(r.hours)} hours, ${r.count} ${r.count === 1 ? "time" : "times"}` : "No stop"}</dd></div></dl>
          {mode === "" && <>
            <h3>Planned service</h3>
            {plans.length ? <ul className="job-needs">{plans.map((o) => { const due = String(o.data.dueDate); return (
              <li key={o.id} className={due < todayISO() ? "job-need-bad" : ""}><span><span data-no-translate>{String(o.data.task)}</span>, due {fmtDate(due)}{o.data.days ? `, every ${String(o.data.days)} days` : ""}</span>
                {role !== "purchase" && <button className="btn btn-ghost btn-sm" onClick={() => start(o.id)}>Service done</button>}</li>); })}</ul>
              : <p className="muted">No service is planned.</p>}
            {role !== "purchase" && <div className="job-other">
              {r.stop ? <button className="btn" onClick={() => start("start")}>Machine is running again</button>
                : <button className="btn" onClick={() => start("stop")}>Machine has stopped</button>}
              <button className="btn btn-ghost" onClick={() => start("plan")}>Plan a service</button></div>}</>}
          {mode === "stop" && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => stopMachine(d, { machine: name, reason: f.reason, from: f.from, by: user?.username }), `${name} is marked as stopped. No job can use it now.`)) setMode(""); }}><div>
            <h3>Machine has stopped</h3><div className="form-grid">{text("reason", "What is wrong")}{date("from", "Stopped at", "datetime-local")}</div>
            <div className="flex mt"><button className="btn" disabled={saving}>Save stop</button>{back}</div></div></form>}
          {mode === "start" && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => startMachine(d, { machine: name, to: f.to, work: f.work, party: f.party, cost: amount() }), `${name} is running again.`)) setMode(""); }}><div>
            <h3>Machine is running again</h3><div className="form-grid">{date("to", "Started at", "datetime-local")}{text("work", "What was repaired")}{text("party", "Who repaired it", parties(db))}{cost}</div>
            {cost && <BillNote />}<div className="flex mt"><button className="btn" disabled={saving}>Save start</button>{back}</div></div></form>}
          {mode === "plan" && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => planService(d, { machine: name, task: f.task, due: f.due, days: f.days ? +f.days : undefined, by: user?.username }), "The service is planned. It shows on Today when it is due.")) { setMode(""); setF((o) => ({ ...o, task: "" })); } }}><div>
            <h3>Plan a service</h3><div className="form-grid">{text("task", "Work to be done")}{date("due", "Due date")}{num("days", "Repeat after how many days")}</div>
            <p className="muted">Leave the days empty if it is needed only once.</p>
            <div className="flex mt"><button className="btn" disabled={saving}>Save plan</button>{back}</div></div></form>}
          {plan && <form noValidate className="job-other" onSubmit={(e) => { e.preventDefault();
            if (run((d) => doService(d, { id: plan.id, party: f.party, cost: amount(), by: user?.username }), plan.data.days ? "Service is saved and the next one is planned." : "Service is saved.")) setMode(""); }}><div>
            <h3>Service done: <span data-no-translate>{String(plan.data.task)}</span></h3><div className="form-grid">{text("party", "Who did it", parties(db))}{cost}</div>
            {cost && <BillNote />}<div className="flex mt"><button className="btn" disabled={saving}>Save service</button>{back}</div></div></form>}
        </section>
        <section className="card"><h2>History</h2><ul className="job-log" data-no-translate>
          {history.map((h) => <li key={h.id}><strong>{h.head}</strong><span className="muted">{fmtDate(h.date.slice(0, 10))}</span><span>{h.text}{money && workCost(db, h.op) ? `, ${inr(workCost(db, h.op))}` : ""}</span></li>)}
          {!history.length && <li className="muted">Nothing yet.</li>}</ul></section>
      </div>
    </>);
}
