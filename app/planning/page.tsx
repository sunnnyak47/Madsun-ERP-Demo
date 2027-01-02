"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import PageTabs from "@/components/PageTabs";
import { Badge, Field } from "@/components/ui";
import { dataOf, stageLabel, stageOf } from "@/lib/job-card";
import {
  addDays, dayOff, daysAfterForging, deliveryRows, dropPlan, machinePlan, needsWork, partsProblem, planAll, planGuess, saveDeliveries, savePlan,
  setDayOff, setMade, splitEvenly, steelNeeds, type DeliveryRow, type DeliveryState, type PlanRow,
} from "@/lib/planning";
import { deliveriesOf, isOpenOrder, lineKey } from "@/lib/sales";
import { machineNames, openStop } from "@/lib/shop-floor";
import { nextNumber, uid, useStore } from "@/lib/store";
import { fmtDate, todayISO, type DB } from "@/lib/types";
import { takeQueryParam } from "@/lib/use-filter";

const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const days = (v: number) => `${n(v)} ${v === 1 ? "day" : "days"}`;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const itemOf = (db: DB, id?: string) => db.items.find((i) => i.id === id);
const unit = (db: DB, id: string) => (/kg/i.test(itemOf(db, id)?.unit ?? "") ? "kg" : "pieces");

/** Kab kitna dena hai, kaunsi machine par kya chalega, steel kitna kam hai. Ek waqt mein ek. */
export default function PlanningPage() {
  const { ready, role } = useStore();
  if (!ready) return null;
  return <PageTabs title="Planning" tabs={[
    { key: "deliveries", label: "Deliveries", view: <Deliveries />, show: role === "manager" },
    { key: "machines", label: "Machine plan", view: <Machines /> },
    { key: "steel", label: "Steel needed", view: <Steel /> },
  ]} />;
}
type Note = { bad: boolean; text: string } | null;
const Say = ({ note }: { note: Note }) => <div aria-live="polite">{note && <div className={`alert ${note.bad ? "alert-error" : "alert-ok"}`} role={note.bad ? "alert" : "status"}>{note.text}</div>}</div>;

/* ---------------- Deliveries ---------------- */

const TONE: Record<DeliveryState, string> = { Ready: "green", "On time": "green", "Will be late": "red", Late: "red", Stopped: "red", "No job": "amber", "Not planned": "amber" };
function Deliveries() {
  const { db } = useStore();
  const [open, setOpen] = useState(""), [show, setShow] = useState("All"), [note, setNote] = useState<Note>(null);
  useEffect(() => {
    const no = takeQueryParam("order"), o = no && db.salesOrders.find((x) => x.number === no);
    if (o && isOpenOrder(o) && o.lines[0]) setOpen(`${o.id}|${lineKey(o.lines[0])}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rows = deliveryRows(db), bad = rows.filter(needsWork), list = show === "All" ? rows : bad;
  if (open) return <OneDelivery key={open} id={open} setOpen={(k) => { setOpen(k); setNote(null); }} onDone={(t) => { setOpen(""); setNote({ bad: false, text: t }); }} />;
  return (
    <section className="card mt">
      <Say note={note} />
      <div className="flex">
        <h2 style={{ flex: "1 1 240px", margin: 0 }}>{rows.length ? bad.length ? `${n(bad.length)} of ${n(rows.length)} deliveries need you` : "Every delivery is on time" : "Nothing to deliver"}</h2>
        {rows.length > 0 && <Field label="Show"><select value={show} onChange={(e) => setShow(e.target.value)}><option>All</option><option>Need you</option></select></Field>}
      </div>
      {!rows.length ? <p>There is no open sales order. <Link href="/sales">Make a sales order</Link></p> : (
        <div className="table-wrap mt"><table className="plan-table">
          <thead><tr><th>Send on</th><th>Item and customer</th><th className="num">To send</th><th>Status</th><th></th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.key}>
              <td className="nowrap"><strong>{fmtDate(r.date)}</strong></td>
              <td><button className="link" onClick={() => setOpen(r.key.split("|").slice(0, 3).join("|"))} data-no-translate>{itemOf(db, r.line.itemId)?.name}</button>
                <div className="muted" data-no-translate>{db.customers.find((c) => c.id === r.order.customerId)?.name}, {r.order.number}</div></td>
              <td className="num nowrap" data-h="To send">{n(r.left)}</td>
              <td><Badge tone={r.state === "Ready" && r.days ? "red" : TONE[r.state]}>{r.state}</Badge><div className="muted">{about(r, unit(db, r.line.itemId))}</div></td>
              <td><Next r={r} kg={unit(db, r.line.itemId) === "kg"} /></td>
            </tr>))}
            {!list.length && <tr><td colSpan={5} className="muted">Nothing needs you here.</td></tr>}</tbody>
        </table></div>)}
    </section>);
}
function about(r: DeliveryRow, u: string) {
  const late = r.date < todayISO() ? `${days(r.days)} late` : "";
  if (r.state === "No job") return [`${n(r.short)} ${u} are in no job and not in stock`, late].filter(Boolean).join(", ");
  if (r.state === "Stopped") return [`${r.job} failed quality`, late].filter(Boolean).join(", ");
  if (r.state === "Not planned") return [`${r.job} is not on any machine yet`, late].filter(Boolean).join(", ");
  if (r.state === "Ready") return late || "In stock or packed";
  return [`${r.job} ready about ${fmtDate(r.ready)}`, late || (r.days ? `${days(r.days)} late` : "")].filter(Boolean).join(", ");
}
function Next({ r, kg }: { r: DeliveryRow; kg: boolean }) {
  const [href, text] = r.state === "No job" ? kg ? ["", ""] : [`/job-cards?new=${encodeURIComponent(`${r.order.id}|${r.order.lines.indexOf(r.line)}`)}`, "Make a job"]
    : r.state === "Not planned" ? ["/planning?tab=machines&job=" + r.job, "Plan it"] : r.state === "Ready" && !r.job ? ["/dispatch", "Dispatch"] : [`/job-cards/${r.job}`, "Open job"];
  // Isi page ka doosra hissa: poora page khule taaki tab aur job dono padhe jayein.
  return !href ? null : href.startsWith("/planning") ? <a className="btn btn-ghost btn-sm" href={href}>{text}</a> : <Link className="btn btn-ghost btn-sm" href={href}>{text}</Link>;
}

interface Draft { date: string; qty: string }
function OneDelivery({ id, setOpen, onDone }: { id: string; setOpen: (k: string) => void; onDone: (text: string) => void }) {
  const { db, act, saving, user } = useStore();
  const [orderId, ...rest] = id.split("|"), key = rest.join("|"), order = db.salesOrders.find((o) => o.id === orderId), line = order?.lines.find((l) => lineKey(l) === key);
  const [list, setList] = useState<Draft[]>(() => (order && line ? deliveriesOf(db, order, line).map((p) => ({ date: p.date, qty: String(p.qty) })) : []));
  const [split, setSplit] = useState({ count: "3", every: "7" }), [err, setErr] = useState("");
  if (!order || !line) return <p><button className="link" onClick={() => setOpen("")}>All deliveries</button></p>;
  const u = unit(db, line.itemId), parts = list.map((p) => ({ date: p.date, qty: Number(p.qty) })), problem = partsProblem(line, parts, u !== "kg");
  const change = (i: number, x: Partial<Draft>) => { setErr(""); setList(list.map((p, j) => (j === i ? { ...p, ...x } : p))); };
  const evenly = () => {
    const count = Number(split.count), every = Number(split.every);
    if (!Number.isInteger(count) || count < 1 || count > 60 || count > line.qty || !Number.isInteger(every) || every < 1) return setErr("Enter how many deliveries, up to 60, and the days between them.");
    setErr(""); setList(splitEvenly(line.qty, list[0]?.date || order.deliveryDate, count, every).map((p) => ({ date: p.date, qty: String(p.qty) })));
  };
  const save = () => { const e = act((d) => saveDeliveries(d, orderId, key, parts, user?.username)); if (e) setErr(e); else onDone(`Delivery dates of ${order.number} are saved. Due dates of its running jobs follow them.`); };
  return (
    <section className="card mt">
      <p style={{ marginTop: 0 }}><button className="link" onClick={() => setOpen("")}>All deliveries</button></p>
      <h2 data-no-translate>{order.number} {itemOf(db, line.itemId)?.name}</h2>
      {order.lines.length > 1 && <Field label="Item in this order"><select value={id} onChange={(e) => setOpen(e.target.value)}>{order.lines.map((l) => <option key={lineKey(l)} value={`${order.id}|${lineKey(l)}`}>{itemOf(db, l.itemId)?.name}</option>)}</select></Field>}
      <dl className="job-facts">
        <div><dt>Customer</dt><dd data-no-translate>{db.customers.find((c) => c.id === order.customerId)?.name}</dd></div>
        <div><dt>Ordered</dt><dd>{n(line.qty)} {u}</dd></div>
        <div><dt>Already sent</dt><dd>{n(line.dispatchedQty)} {u}</dd></div>
      </dl>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <fieldset className="job-sort"><legend>Split evenly</legend>
          <div className="plan-split">
            <Field label="How many deliveries"><input type="number" min="1" inputMode="numeric" value={split.count} onChange={(e) => setSplit({ ...split, count: e.target.value })} /></Field>
            <Field label="Days between them"><input type="number" min="1" inputMode="numeric" value={split.every} onChange={(e) => setSplit({ ...split, every: e.target.value })} /></Field>
            <button type="button" className="btn btn-ghost" onClick={evenly}>Split</button>
          </div></fieldset>
        <h3 className="mt">Delivery dates</h3>
        {list.map((p, i) => (
          <div className="plan-part" key={i}>
            <Field label="Send on"><input type="date" value={p.date} onChange={(e) => change(i, { date: e.target.value })} /></Field>
            <Field label={u === "kg" ? "Kg" : "Pieces"}><input type="number" min="0" step="any" inputMode="decimal" value={p.qty} onChange={(e) => change(i, { qty: e.target.value })} /></Field>
            {list.length > 1 && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Remove delivery ${i + 1}`} onClick={() => { setErr(""); setList(list.filter((_, j) => j !== i)); }}>Remove</button>}
          </div>))}
        <button type="button" className="btn btn-ghost btn-sm mt" onClick={() => {
          const last = list[list.length - 1], left = line.qty - parts.reduce((t, x) => t + (x.qty || 0), 0);
          setList([...list, { date: last?.date ? addDays(last.date, 7) : "", qty: left > 0 ? String(left) : "" }]); }}>Add a date</button>
        {(err || problem) && <div className={`alert ${err ? "alert-error" : "alert-info"}`} role={err ? "alert" : "status"}>{err || problem}</div>}
        <div className="flex mt"><button className="btn" disabled={saving}>Save dates</button><button type="button" className="btn btn-ghost" onClick={() => setOpen("")}>Go back</button></div>
      </form>
    </section>);
}

/* ---------------- Machine plan ---------------- */

function Machines() {
  const { db, act, role, saving, user } = useStore();
  const [open, setOpen] = useState(""), [note, setNote] = useState<Note>(null), manager = role === "manager";
  useEffect(() => { const j = takeQueryParam("job"); if (j) setOpen(j); }, []);
  const plan = machinePlan(db), row = plan.rows.get(open), off = dayOff(db);
  const forged = new Set(db.forgingOps.filter((o) => o.kind === "JobCard").map((o) => dataOf(o).forge?.machine)), lanes = plan.machines.filter((m) => m.list.length || forged.has(m.name));
  if (row) return <OnePlan key={open} row={row} onClose={(text) => { setOpen(""); setNote(text ? { bad: false, text } : null); }} />;
  const auto = () => {
    let r = { planned: 0, left: 0 };
    const e = act((d) => { r = planAll(d, user?.username); if (!r.planned) return "Plan these jobs one by one. The app does not know their machine or how many pieces it makes in a day."; });
    setNote(e ? { bad: true, text: e } : { bad: false, text: `${n(r.planned)} ${r.planned === 1 ? "job is" : "jobs are"} planned on the machine used last time.${r.left ? ` Plan the other ${n(r.left)} yourself.` : ""}` });
  };
  return (
    <>
      <Say note={note} />
      <div className="job-layout mt">
        <section>
          <h2>What each machine makes</h2>
          <div className="job-board">
            {lanes.map((m) => (
              <div className="job-lane" key={m.name}>
                <div><div className="job-lane-name" data-no-translate>{m.name}</div>
                  {m.stop ? <div className="stock-low">Stopped now</div> : <div className="muted">{m.list.length ? `Free from ${fmtDate(m.free)}` : "Free now"}</div>}</div>
                <div className="job-lane-list">
                  {!m.list.length && <span className="muted">No job here</span>}
                  {m.list.map((r) => <Chip key={r.job.id} r={r} onOpen={() => { setOpen(r.job.number); setNote(null); }} />)}
                </div>
              </div>))}
            {!lanes.length && <div className="job-lane"><span className="muted">No machine has a job yet.</span></div>}
          </div>
          <p className="muted">Dates come from pieces a day, steel, the weekly day off and how long the same item took before. They move by themselves as work goes on.</p>
        </section>
        <section className="card">
          <h2>Not planned yet</h2>
          {!plan.unplanned.length ? <p className="muted">Every job waiting for forging has a machine.</p> : <>
            <ul className="job-needs">{plan.unplanned.map((r) => (
              <li key={r.job.id}><span><strong data-no-translate>{r.job.number} {itemOf(db, r.job.itemId)?.name}</strong><br />
                <span className="muted">{n(r.pcs)} pieces, due {fmtDate(dataOf(r.job).due)}</span>{r.warn.map((w) => <span key={w} className="stock-low"><br />{w}</span>)}</span>
                {manager && <button className="btn btn-ghost btn-sm" onClick={() => { setOpen(r.job.number); setNote(null); }}>Plan</button>}</li>))}</ul>
            {manager && <button className="btn mt" disabled={saving} onClick={auto}>Plan all for me</button>}</>}
          <div className="mt"><Field label="Weekly day off"><select value={off ?? ""} disabled={!manager || saving} onChange={(e) => {
            const v = e.target.value === "" ? null : Number(e.target.value), er = act((d) => setDayOff(d, v, user?.username)); setNote(er ? { bad: true, text: er } : null); }}>
            {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}<option value="">No day off</option></select></Field></div>
        </section>
      </div>
    </>);
}
const span = (r: PlanRow) => (r.start === r.end ? fmtDate(r.start) : `${fmtDate(r.start)} to ${fmtDate(r.end)}`);
function Chip({ r, onOpen }: { r: PlanRow; onOpen: () => void }) {
  const { db } = useStore();
  return (
    <button type="button" className={`job-chip ${r.late || r.steel?.short ? "job-chip-bad" : ""}`} onClick={onOpen}>
      <strong data-no-translate>{r.job.number} {itemOf(db, r.job.itemId)?.name}</strong>
      <span>{n(r.pcs)} pieces, {span(r)}</span>
      <span>{r.late ? `${days(r.late)} late` : `On time for ${fmtDate(dataOf(r.job).due)}`}</span>
      {r.warn.map((w) => <span key={w}>{w}</span>)}
    </button>);
}
function OnePlan({ row, onClose }: { row: PlanRow; onClose: (text?: string) => void }) {
  const { db, act, role, saving, user } = useStore();
  const job = row.job, d = dataOf(job), now = machinePlan(db), guess = planGuess(db, job), manager = role === "manager", cut = stageOf(d) === "forge";
  const names = machineNames(db), others = (m: string) => now.machines.find((x) => x.name === m)?.list.filter((x) => x.job.number !== job.number) ?? [];
  const machine0 = row.plan?.machine ?? (names.includes(guess.machine) ? guess.machine : "");
  const here = now.machines.find((x) => x.name === machine0)?.list.findIndex((x) => x.job.number === job.number) ?? -1;
  const [f, setF] = useState({ machine: machine0, perDay: String(row.plan?.perDay ?? (guess.perDay || "")), place: String(here >= 0 ? here + 1 : others(machine0).length + 1), made: String(row.plan?.made ?? 0) });
  const [err, setErr] = useState("");
  const set = (k: string) => (e: { target: { value: string } }) => { setErr(""); setF({ ...f, [k]: e.target.value }); };
  const line = others(f.machine), lead = daysAfterForging(db, job.itemId, d.needHt), stop = openStop(db, f.machine);
  const input = { job: job.number, machine: f.machine, perDay: Number(f.perDay), place: Number(f.place), made: Number(f.made || 0), by: user?.username };
  // Save se pehle dikhao ki is badlav se tareekh kya banegi. Asli data nahi badalta.
  const look = manager && f.machine && Number(f.perDay) > 0 ? (() => { const copy: DB = { ...db, counters: { ...db.counters }, forgingOps: db.forgingOps.map((o) => (o.kind === "MachinePlan" ? { ...o, data: { ...o.data } } : o)) };
    return savePlan(copy, input) ? undefined : machinePlan(copy).rows.get(job.number); })() : row.plan ? row : undefined;
  const run = (fn: (x: DB) => string | void, ok: string) => { const e = act(fn); if (e) setErr(e); else onClose(ok); };
  return (
    <section className="card mt">
      <p style={{ marginTop: 0 }}><button className="link" onClick={() => onClose()}>Machine plan</button></p>
      <h2 data-no-translate>{job.number} {itemOf(db, job.itemId)?.name}</h2>
      <div className="job-layout">
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (manager) run((x) => savePlan(x, input), `${job.number} is planned on ${f.machine}.`); else run((x) => setMade(x, job.number, Number(f.made)), `${job.number}: pieces forged so far are saved.`); }}>
          <div className="form-grid">
            {manager && <><Field label="Machine"><select value={f.machine} onChange={(e) => { setErr(""); setF({ ...f, machine: e.target.value, place: String(others(e.target.value).length + 1) }); }}>
              <option value="">Select</option>{names.map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Pieces it makes in one day"><input type="number" min="1" inputMode="numeric" value={f.perDay} onChange={set("perDay")} /></Field>
            <Field label="When"><select value={f.place} onChange={set("place")}><option value="1">First</option>
              {line.map((o, i) => <option key={o.job.id} value={i + 2}>After {o.job.number} {itemOf(db, o.job.itemId)?.name}</option>)}</select></Field></>}
            {cut && (row.plan || manager) && <Field label="Pieces already forged"><input type="number" min="0" inputMode="numeric" value={f.made} onChange={set("made")} /></Field>}
          </div>
          {stop && <div className="alert alert-info">This machine is stopped now: {String(stop.data.reason)}. The plan starts from the next working day.</div>}
          {err && <div className="alert alert-error" role="alert">{err}</div>}
          <div className="flex mt">{(manager || (cut && row.plan)) && <button className="btn" disabled={saving}>{manager ? "Save plan" : "Save pieces"}</button>}
            {manager && row.plan && <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => run((x) => dropPlan(x, job.number), `${job.number} is taken out of the plan.`)}>Take out of plan</button>}
            <Link className="btn btn-ghost" href={`/job-cards/${job.number}`}>Open job card</Link></div>
        </form>
        <dl className="job-facts">
          <div><dt>Pieces to forge</dt><dd>{n(look?.pcs ?? row.pcs)}</dd></div>
          <div><dt>Now at</dt><dd>{stageLabel(stageOf(d))}</dd></div>
          {row.steel && <div><dt>Steel</dt><dd className={row.steel.short ? "stock-low" : ""}>{row.steel.short ? `${n(row.steel.short)} kg short of ${n(row.steel.kg)} kg` : row.steel.date > todayISO() ? `${n(row.steel.kg)} kg, here about ${fmtDate(row.steel.date)}` : `${n(row.steel.kg)} kg in store`}</dd></div>}
          <div><dt>Forging</dt><dd>{look ? span(look) : "Choose machine and pieces"}</dd></div>
          <div><dt>{lead.from ? "From forging to dispatch, last jobs" : "From forging to dispatch, a guess"}</dt><dd>{days(lead.days)}</dd></div>
          <div><dt>Ready about</dt><dd>{look ? fmtDate(look.ready) : "-"}</dd></div>
          <div><dt>Due</dt><dd className={look?.late ? "stock-low" : ""}>{fmtDate(d.due)}{look?.late ? `, ${days(look.late)} late` : ""}</dd></div>
          {row.warn.filter((w) => /die/i.test(w)).map((w) => <div key={w}><dt>Die</dt><dd><Link href="/machines">{w}</Link></dd></div>)}
        </dl>
      </div>
    </section>);
}

/* ---------------- Steel ---------------- */

function Steel() {
  const { db, act, role, saving, user } = useStore();
  const [note, setNote] = useState<Note>(null), manager = role === "manager", rows = steelNeeds(db), short = rows.filter((r) => r.short > 0);
  const ask = (itemId: string, qty: number) => {
    let no = "";
    const e = act((d) => {
      no = nextNumber(d, "PR");
      d.prs.unshift({ id: uid(), number: no, date: todayISO(), itemId, qty, requestedBy: user ? `${user.displayName} (@${user.username})` : "Store", reason: "Short for planned jobs and orders", status: "Pending Approval" });
    });
    setNote(e ? { bad: true, text: e } : { bad: false, text: `Purchase request ${no} is made. Approve it in Purchase.` });
  };
  return (
    <section className="card mt">
      <Say note={note} />
      <h2>{!rows.length ? "No job or order is waiting for steel" : short.length ? `${n(short.length)} ${short.length === 1 ? "steel is" : "steels are"} short` : "There is enough steel"}</h2>
      {rows.length > 0 && <div className="table-wrap"><table className="plan-table">
        <thead><tr><th>Steel (kg)</th><th className="num">Jobs need</th>{manager && <th className="num">Other orders need</th>}<th className="num">In store</th><th>On the way</th><th className="num">Short</th><th></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.itemId}><td data-no-translate><strong>{itemOf(db, r.itemId)?.name}</strong></td><td className="num" data-h="Jobs need">{n(r.forJobs)}</td>{manager && <td className="num" data-h="Other orders need">{n(r.forOrders)}</td>}<td className="num" data-h="In store">{n(r.inStore)}</td>
            <td data-h="On the way">{r.coming.map((c, i) => <div key={i}><span className="nowrap">{n(c.qty)} on {c.doc}</span><div className="muted nowrap">{fmtDate(c.date)}</div></div>)}{r.asked > 0 && <div className="muted">{n(r.asked)} asked, not ordered</div>}{!r.coming.length && !r.asked && "-"}</td>
            <td data-h="Short" className={`num ${r.short ? "stock-low" : ""}`}>{n(r.short)}</td>
            <td>{r.short > 0 && <button className="btn btn-ghost btn-sm" disabled={saving} onClick={() => ask(r.itemId, r.short)}>Ask to buy</button>}</td></tr>))}</tbody>
      </table></div>}
      <p className="muted">Other orders are orders with no job card yet. Steel already given to a job is not counted. 3% is added for cutting loss.</p>
    </section>);
}
