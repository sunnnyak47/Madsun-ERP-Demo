"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Badge, Field } from "@/components/ui";
import { gradeLabel, itemStockOf } from "@/lib/forging";
import { dieStatus, opsOf, recordHeatLot, setHeatTreatmentRate } from "@/lib/forging-modules";
import { diesFor, machineNames, needsDie, openStop } from "@/lib/shop-floor";
import {
  certOf, closeJob, CRACK_METHODS, dataOf, failText, goodOf, heatTreatAgain, isStopped, jobByNumber, jobStatus, REJECT_REASONS, reworkCalc, reworkOpen, saveRework, saveStage,
  secondGrades, secondsOf, SIZE_CHECKS, STAGES,
  stageCalc, stageDefaults, stageLabel, stageOf, steelSplit, type Input, type StageKey,
} from "@/lib/job-card";
import { heatsFor } from "@/lib/lot-hold";
import { useStore } from "@/lib/store";
import { fmtDate, type DB, type ForgingOp } from "@/lib/types";

const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const pcs = (v: number) => `${n(v)} ${v === 1 ? "piece" : "pieces"}`;
const tone = (s: string) => s === "Stopped" || s === "Scrapped" ? "red" : s === "Dispatched" ? "green" : s === "Running" ? "amber" : "grey";
const TITLE: Record<StageKey, [string, string]> = {
  mat: ["Give steel to this job", "Give steel"], cut: ["Cut bars into billets", "Save cutting"],
  forge: ["Forge the billets", "Save forging"], trim: ["Trim and weigh the scrap", "Save trimming"],
  ht: ["Send for heat treatment", "Save and send"], qc: ["Test this lot", "Save result"],
  pack: ["Pack the pieces", "Save packing"], disp: ["Dispatch to the customer", "Dispatch and make invoice"],
};
const LABEL: Record<string, string> = {
  heat: "Heat number", kg: "Steel given (kg)", cert: "Mill certificate", pcs: "Billets cut", back: "Returned",
  good: "Good pieces", rej: "Rejected pieces", machine: "Machine", die: "Die", operator: "Operator", scrap: "Scrap (kg)",
  party: "Party", due: "Due back", qty: "Pieces", op: "Entry", tested: "Pieces tested", read: "Lowest reading", high: "Highest reading", crack: "Crack check", method: "How cracks were checked", size: "Size check", rew: "Sent for rework", rejWhy: "Why rejected", by: "Tested by", test: "Test",
  per: "Pieces in one box", boxes: "Boxes", tare: "Empty box (kg)", vehicle: "Vehicle", kata: "Weighbridge (kg)", km: "Distance (km)",
  transporter: "Transporter", dsp: "Dispatch note", inv: "Invoice", why: "Reason",
};

export default function JobCardPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const { db, ready, role } = useStore();
  const [view, setView] = useState<StageKey | null>(null);
  const op = jobByNumber(db, decodeURIComponent(number));
  if (!ready) return null;
  if (!op) return <><h1>Job card not found</h1><p><Link href="/job-cards">All job cards</Link></p></>;
  const d = dataOf(op), now = stageOf(d), at = STAGES.findIndex(([k]) => k === now), status = jobStatus(d);
  const order = (db.salesOrders ?? []).find((o) => o.id === d.orderId);
  const customer = db.customers.find((c) => c.id === order?.customerId)?.name;
  const dispatch = d.disp && db.dispatches.find((x) => x.number === d.disp!.dsp);
  const split = steelSplit(op);
  const shown = view ?? (now === "done" ? null : now);
  return (
    <>
      <p style={{ margin: 0 }}><Link href="/job-cards">All job cards</Link></p>
      <div className="flex">
        <h1 style={{ margin: "4px 0" }} data-no-translate>{op.number} {db.items.find((i) => i.id === op.itemId)?.name}</h1>
        <Badge tone={tone(status)}>{status}</Badge>
        {dispatch && role === "manager" && <Link className="btn btn-ghost btn-sm" href={`/print/invoice/${dispatch.id}`}>See invoice</Link>}
        {d.qc?.pass && role === "manager" && <Link className="btn btn-ghost btn-sm" href={`/print/certificate/${op.number}`}>Test certificate</Link>}
      </div>
      <p className="muted" data-no-translate>{pcs(op.qty)}{customer ? ` for ${customer}` : ""}, order {d.orderNumber}, due {fmtDate(d.due)}{d.mat ? `, heat ${d.mat.heat}` : ""}</p>
      <div className="job-steps" role="group" aria-label="Stages">
        {STAGES.map(([k, label], i) => {
          const skipped = k === "ht" && !d.needHt, done = now === "done" ? !!d[k] : i < at;
          const state = skipped ? "Not needed" : done ? "Done" : k === now ? (isStopped(d) ? "Stopped" : "Now") : now === "done" ? "Not done" : "Later";
          return (
            <button key={k} type="button" disabled={skipped || (!done && k !== now)} aria-pressed={shown === k}
              className={`job-step ${done && !skipped ? "job-step-done" : k === now ? (isStopped(d) ? "job-step-bad" : "job-step-now") : ""}`}
              onClick={() => setView(k === now ? null : k)}>{label}<small>{state}</small></button>
          );
        })}
      </div>
      <div className="job-layout">
        <div className="grid">
          {reworkOpen(d) > 0 && <Rework op={op} />}
          {now !== "done" && shown === now ? <StageForm key={now + String(!!d.ht) + (d.log?.length ?? 0)} op={op} k={now} />
            : shown ? <StageDone op={op} k={shown} onBack={now !== "done" ? () => setView(null) : undefined} />
            : <section className="card"><h2>{status === "Dispatched" ? "This job is finished" : status}</h2>
              <p data-no-translate>{d.closed ? d.closeWhy : `${pcs(d.disp!.qty)} sent on ${d.disp!.vehicle} with invoice ${d.disp!.inv}.`}</p>
              <p className="muted">Open any stage above to see its entry.</p></section>}
          {split && (
            <section className="card">
              <h2>Where {n(split.kg)} kg of steel went</h2>
              <div className="job-iron" aria-hidden="true">{split.parts.map((p, i) => <span key={p.name} className={`job-iron-${i}`} style={{ width: `${p.pct}%` }} />)}</div>
              <dl className="job-facts">{split.parts.map((p, i) => (
                <div key={p.name}><dt><i className={`job-iron-${i}`} aria-hidden="true" />{p.name}</dt><dd>{n(p.kg)} kg ({n(p.pct)}%)</dd></div>))}</dl>
            </section>
          )}
        </div>
        <section className="card">
          <h2>History</h2>
          <ul className="job-log" data-no-translate>{(d.log ?? []).map((l, i) => (
            <li key={i}><strong>{l.head}</strong><span className="muted">{fmtDate(l.date)}{l.by ? `, ${l.by}` : ""}</span>
              {l.auto.map((a) => <span key={a}>{a}</span>)}</li>))}</ul>
        </section>
      </div>
    </>
  );
}

function StageDone({ op, k, onBack }: { op: ForgingOp; k: StageKey; onBack?: () => void }) {
  const { db, act, saving, role } = useStore();
  const d = dataOf(op), entry = (d[k] ?? {}) as Record<string, unknown>;
  const [rate, setRate] = useState(""); const [err, setErr] = useState<string | null>(null);
  const sent = k === "ht" ? opsOf(db, "HeatTreatment").find((o) => o.number === d.ht?.op) : undefined;
  return (
    <section className="card">
      <h2>{stageLabel(k)}: saved entry</h2>
      <dl className="job-facts">
        {Object.entries(entry).filter(([f, v]) => LABEL[f] && v !== "" && v !== undefined).map(([f, v]) => (
          <div key={f}><dt>{k === "cut" && f === "back" ? "Good bar returned (kg)" : k === "qc" && f === "rej" ? "Sent to scrap" : LABEL[f]}</dt>
            <dd>{f === "due" ? fmtDate(String(v)) : typeof v === "number" ? n(v) : String(v)}</dd></div>))}
        {k === "qc" && secondsOf(d.qc).map(([g, q]) => <div key={g}><dt>{gradeLabel(db, g)}</dt><dd>{n(q)}</dd></div>)}
        {k === "qc" && d.rw && <div><dt>Back from rework</dt><dd data-no-translate>{[[`${n(d.rw.good)} good`, d.rw.good], ...secondsOf(d.rw).map(([g, q]) => [`${n(q)} ${gradeLabel(db, g)}`, q]), [`${n(d.rw.rej)} scrap`, d.rw.rej]].filter(([, q]) => q).map(([t]) => t).join(", ")}</dd></div>}
        {k === "pack" && entry.boxItemId ? <div><dt>Box</dt><dd>{db.items.find((i) => i.id === entry.boxItemId)?.name}</dd></div> : null}
      </dl>
      {sent && !sent.rate && role !== "store_keeper" && <>
        <div className="alert alert-info">The heat treatment rate is not entered, so the party's bill cannot be checked.</div>
        <Field label="Rate (₹ per kg)"><input type="number" min="0" step="any" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        {err && <div className="alert alert-error" role="alert">{err}</div>}
        <button className="btn mt" disabled={saving} onClick={() => setErr(act((x) => {
          const o = opsOf(x, "HeatTreatment").find((y) => y.id === sent.id);
          if (!o || !(+rate > 0)) return "Enter the rate.";
          setHeatTreatmentRate(o, +rate);
        }))}>Save rate</button></>}
      {onBack && <button className="btn btn-ghost mt" onClick={onBack}>Back to the current stage</button>}
    </section>
  );
}

function StageForm({ op, k }: { op: ForgingOp; k: StageKey }) {
  const { db, act, saving, role, user } = useStore();
  const d = dataOf(op);
  const [x, setX] = useState<Input>(() => stageDefaults(db, op));
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const manager = role === "manager", c = stageCalc(db, op, x);
  const set = (f: string) => (e: { target: { value: string } }) => { setX({ ...x, [f]: e.target.value }); setErr(null); setTouched(true); };
  const num = (f: string, label: string, hint?: string) => (
    <Field label={label}><input type="number" min="0" step="any" inputMode="decimal" value={x[f] ?? ""} onChange={set(f)} />
      {hint && <span className="muted">{hint}</span>}</Field>);
  const txt = (f: string, label: string, list?: string[]) => (
    <Field label={label}><input value={x[f] ?? ""} onChange={set(f)} list={list ? `l-${f}` : undefined} />
      {list && <datalist id={`l-${f}`}>{list.map((v) => <option key={v} value={v} />)}</datalist>}</Field>);
  const back = k === "ht" && !!d.ht, good = goodOf(d, op.qty);
  const [title, button] = back ? [`Receive from ${d.ht!.party}`, "Receive pieces"] : TITLE[k];
  const heats = k === "mat" ? heatsFor(db, d.rawItemId).filter((h) => h.balance > 0) : [];
  if (role === "purchase" || (k === "disp" && !manager)) return (
    <section className="card"><h2>{stageLabel(k)}</h2>
      <p>{k === "disp" ? "Packing is done. The Manager dispatches this job and makes the invoice." : "The Store Keeper or Manager does this step."}</p></section>);
  const save = () => {
    const e = act((s) => saveStage(s, op.number, x, user?.username));
    setErr(e); setTouched(true);
  };
  const reason = <Field label="Why rejected"><select value={x.rejWhy} onChange={set("rejWhy")}><option value="">Select</option>
    {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>;
  const forms: Record<StageKey, React.ReactNode> = {
    mat: <>
      <Field label="Heat number"><select value={x.heat} onChange={set("heat")}><option value="">Select</option>
        {heats.map((h) => <option key={h.heat} value={h.heat}>{h.heat}, {n(h.balance)} kg{h.fail ? ", failed test" : h.certificate ? "" : ", no certificate"}</option>)}</select></Field>
      {num("kg", "Steel given (kg)")}
      {x.heat && !certOf(db, String(x.heat), d.rawItemId) ? txt("cert", "Mill certificate number") : null}</>,
    cut: <>{num("pcs", "Billets cut (pieces)")}{num("scrap", "End pieces weighed (kg)")}{num("back", "Good bar returned to store (kg)")}</>,
    forge: <>{num("good", "Good pieces")}{num("rej", "Rejected pieces")}{Number(x.rej) > 0 && reason}
      {db.machines?.length ? <Field label="Machine"><select value={x.machine} onChange={set("machine")}><option value="">Select</option>
        {machineNames(db).map((m) => <option key={m} value={m}>{m}{openStop(db, m) ? ", stopped" : ""}</option>)}</select></Field> : txt("machine", "Machine")}
      <Field label="Die"><select value={x.die} onChange={set("die")}><option value="">{needsDie(db, op.itemId) ? "Select" : "No die"}</option>
        {diesFor(db, op.itemId).map((o) => <option key={o.id} value={o.dieId}>{o.dieId}, {n(dieStatus(db, o.dieId!)!.remainingShots)} hits left</option>)}</select></Field>
      {txt("operator", "Operator", db.operators ?? [])}</>,
    trim: num("scrap", "Scrap weighed: flash and rejected pieces (kg)"),
    ht: back ? <>{num("back", "Pieces received")}
      {manager && !opsOf(db, "HeatTreatment").find((o) => o.number === d.ht!.op)?.rate && num("rate", "Rate (₹ per kg)")}</>
      : <>{txt("party", "Party", [...new Set(opsOf(db, "HeatTreatment").map((o) => String(o.data.partyName)))])}
        {manager && num("rate", "Rate (₹ per kg)")}
        <Field label="Due back"><input type="date" value={x.due} onChange={set("due")} /></Field></>,
    qc: <>{num("tested", "Pieces tested")}{num("read", `Lowest reading (${d.unit})`)}{num("high", `Highest reading (${d.unit})`)}
      <Field label="Crack check"><select value={x.crack} onChange={set("crack")}><option value="">Select</option><option>No crack</option><option>Crack found</option></select></Field>
      <Field label="How cracks were checked"><select value={x.method} onChange={set("method")}>{CRACK_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
      <Field label="Size check with drawing"><select value={x.size} onChange={set("size")}><option value="">Select</option>{SIZE_CHECKS.map((m) => <option key={m}>{m}</option>)}</select></Field>
      {txt("by", "Tested by")}</>,
    pack: <>{num("per", "Pieces in one box")}
      <Field label="Box"><select value={x.boxItemId} onChange={set("boxItemId")}><option value="">Not from the store</option>
        {db.items.filter((i) => !i.deleted && i.forgingKind === "Packing").map((i) => <option key={i.id} value={i.id}>{i.name}, {n(itemStockOf(db, i.id))} in store</option>)}</select></Field>
      {num("tare", "Weight of one empty box (kg)")}</>,
    disp: <>{num("qty", "Pieces to send")}{txt("vehicle", "Vehicle number")}{num("kata", "Weighbridge weight of goods (kg)")}
      {num("km", "Distance (km)")}{txt("transporter", "Transporter (if any)")}</>,
  };
  return (
    <section className="card">
      <h2>{title}</h2>
      {k === "qc" && isStopped(d) && <div className="alert alert-error">Test {d.qc!.test} failed: {failText(d.qc!, d.unit)}. {n(good)} pieces are stopped.</div>}
      <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        {k === "qc" && <p className="muted">Give the result of the pieces that are left after the bad ones are taken out.</p>}
        <div className="form-grid">{forms[k]}</div>
        {k === "qc" && <SortOut x={x} set={set} rework />}
        {c.rows.length > 0 && <dl className="job-facts">{c.rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
        <div aria-live="polite">
          {c.err ? (touched && c.rows.length > 0 || err ? <div className="alert alert-error" role="alert">{err ?? c.err}</div> : <p className="muted">{c.err}</p>)
            : c.warn ? <div className="job-warn">{c.warn}</div> : null}
          {!c.err && err && <div className="alert alert-error" role="alert">{err}</div>}
        </div>
        {c.needWhy && !c.err && <Field label="Reason"><input value={x.why ?? ""} onChange={set("why")} /></Field>}
        {!c.err && c.auto.length > 0 && <div className="job-auto"><strong>When you save, this happens by itself</strong>
          <ul data-no-translate>{c.auto.map((a) => <li key={a}>{a}</li>)}</ul></div>}
        <button className="btn mt" disabled={saving}>{button}</button>
      </form>
      {k === "mat" && <AddHeat itemId={d.rawItemId} />}
      <Closing op={op} />
    </section>
  );
}

/** Kharab piece kahan gaye: rework, B/C, scrap. Jo bacha wahi pehli quality. */
function SortOut({ x, set, rework }: { x: Input; set: (f: string) => (e: { target: { value: string } }) => void; rework?: boolean }) {
  const { db } = useStore();
  const box = (f: string, label: string) => (
    <Field key={f} label={label}><input type="number" min="0" step="1" inputMode="numeric" value={x[f] ?? ""} onChange={set(f)} /></Field>);
  const any = ["rew", "rej", ...Object.keys(x).filter((k) => k.startsWith("g_"))].some((f) => Number(x[f]) > 0);
  return (
    <fieldset className="job-sort"><legend>Bad pieces, if any</legend>
      <div className="form-grid">
        {rework && box("rew", "Send for rework")}
        {secondGrades(db).map((g) => box(`g_${g.id}`, g.name))}
        {box("rej", "Scrap")}
        {any && <Field label="Why rejected"><select value={x.rejWhy ?? ""} onChange={set("rejWhy")}><option value="">Select</option>
          {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>}
      </div></fieldset>);
}

function Rework({ op }: { op: ForgingOp }) {
  const { db, act, saving, role, user } = useStore();
  const open = reworkOpen(dataOf(op));
  const [show, setShow] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [x, setX] = useState<Input>({ good: "", rej: 0, by: "", rejWhy: "" });
  const set = (f: string) => (e: { target: { value: string } }) => { setX({ ...x, [f]: e.target.value }); setErr(null); };
  const c = reworkCalc(db as DB, op, x);
  return (
    <section className="card">
      <div className="flex"><h2 style={{ flex: 1, margin: 0 }} data-no-translate>{pcs(open)} in rework</h2>
        {role !== "purchase" && !show && <button className="btn btn-ghost" onClick={() => setShow(true)}>Receive from rework</button>}</div>
      {!show ? <p className="muted">The other pieces can be packed and sent. These wait here until they are checked again.</p>
        : <form noValidate onSubmit={(e) => { e.preventDefault(); setErr(act((s) => saveRework(s, op.number, x, user?.username))); }}>
          <div className="form-grid">
            <Field label="Good now"><input type="number" min="0" step="1" inputMode="numeric" value={x.good ?? ""} onChange={set("good")} /></Field>
            <Field label="Checked by"><input value={x.by ?? ""} onChange={set("by")} /></Field></div>
          <SortOut x={x} set={set} />
          <dl className="job-facts">{c.rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
          {err ? <div className="alert alert-error" role="alert">{err}</div> : c.err ? <p className="muted">{c.err}</p>
            : <div className="job-auto"><strong>When you save, this happens by itself</strong><ul data-no-translate>{c.auto.map((a) => <li key={a}>{a}</li>)}</ul></div>}
          <div className="flex mt"><button className="btn" disabled={saving}>Save result</button>
            <button type="button" className="btn btn-ghost" onClick={() => setShow(false)}>Close</button></div></form>}
    </section>);
}

function AddHeat({ itemId }: { itemId: string }) {
  const { act, saving, user, db } = useStore();
  const [f, setF] = useState({ heat: "", kg: "", cert: "" });
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState("");
  return (
    <details className="mt"><summary>Heat not in the list? Add it</summary>
      <p className="muted">For {db.items.find((i) => i.id === itemId)?.name} already in the store. New steel gets its heat at goods receipt.</p>
      <div className="form-grid">
        <Field label="Heat number"><input value={f.heat} onChange={(e) => setF({ ...f, heat: e.target.value })} /></Field>
        <Field label="Weight (kg)"><input type="number" min="0" step="any" inputMode="decimal" value={f.kg} onChange={(e) => setF({ ...f, kg: e.target.value })} /></Field>
        <Field label="Mill certificate number"><input value={f.cert} onChange={(e) => setF({ ...f, cert: e.target.value })} /></Field>
      </div>
      {err && <div className="alert alert-error" role="alert">{err}</div>}{ok && <div className="alert alert-ok" role="status">{ok}</div>}
      <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => {
        const e = act((d) => { const r = recordHeatLot(d, { heatNumber: f.heat, itemId, qtyKg: +f.kg, millCertificate: f.cert.trim(), createdBy: user?.username }); if ("error" in r) return r.error; });
        setErr(e); setOk(e ? "" : `Heat ${f.heat.toUpperCase()} added. Select it above.`); if (!e) setF({ heat: "", kg: "", cert: "" });
      }}>Add heat</button>
    </details>
  );
}

/** Seedha raasta na ho to: cancel, dobara heat treatment, scrap, ya stock mein rakhna. */
function Closing({ op }: { op: ForgingOp }) {
  const { act, saving, role, user } = useStore();
  const d = dataOf(op), stopped = isStopped(d);
  const [why, setWhy] = useState(""); const [err, setErr] = useState<string | null>(null); const [sure, setSure] = useState(false);
  const how = stopped ? "Rejected" as const : !d.cut ? "Cancelled" as const : d.qc?.pass ? "Stock" as const : null;
  if (!stopped && (!how || role !== "manager")) return null;
  const label = { Rejected: "Scrap this lot", Cancelled: "Cancel this job", Stock: "Keep pieces in stock and finish" };
  const note = { Rejected: "All pieces go to scrap and the loss goes to accounts. This cannot be undone.",
    Cancelled: "Steel already given goes back to the store.", Stock: "Pieces stay in finished stock. You can sell them from Dispatch." };
  return (
    <div className="job-other">
      {stopped && d.ht && <button className="btn btn-ghost" disabled={saving} onClick={() => setErr(act((x) => heatTreatAgain(x, op.number, user?.username)))}>Heat treat again</button>}
      {how && role === "manager" && !sure && <button className="btn btn-ghost" onClick={() => setSure(true)}>{label[how]}</button>}
      {how && role === "manager" && sure && <div>
        <p>{note[how]}</p>
        <Field label="Reason"><input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        <div className="flex mt"><button className={`btn ${how === "Rejected" ? "btn-danger" : ""}`} disabled={saving}
          onClick={() => setErr(act((x) => closeJob(x, op.number, how, why, user?.username)))}>{label[how]}</button>
          <button className="btn btn-ghost" onClick={() => setSure(false)}>Go back</button></div></div>}
      {err && <div className="alert alert-error" role="alert">{err}</div>}
    </div>
  );
}
