"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import FirmSelect from "@/components/FirmSelect";
import { CostTable, rs } from "@/components/QuoteCost";
import QuoteForm from "@/components/QuoteForm";
import { Badge, Field } from "@/components/ui";
import { buyerName, costSheet, partName, quoteActual, quoteLost, quoteOf, quotes, quoteWon, saveQuote, steelMoved, type QuoteActual } from "@/lib/costing";
import { STATE_NAMES } from "@/lib/gst";
import { madeJobs } from "@/lib/profit";
import { nextNumber, uid, useStore } from "@/lib/store";
import { fmtDate, todayISO, type ForgingOp } from "@/lib/types";

const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 3 });
type Open = "" | "edit" | "won" | "lost";

export default function QuotationPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const { db, act, ready, role, saving, user } = useStore();
  const [open, setOpen] = useState<Open>("");
  const [err, setErr] = useState<string | null>(null);
  const op = quotes(db).find((o) => o.number === decodeURIComponent(number));
  const actual = useMemo(() => op?.status === "Won" ? quoteActual(db, op, madeJobs(db)) : null, [db, op]);
  if (!ready) return null;
  if (role !== "manager") return <div className="card"><h1>Quotations</h1><p>Only the Manager can see quotations.</p></div>;
  if (!op) return <><h1>Quotation not found</h1><p><Link href="/quotations">All quotations</Link></p></>;
  const d = quoteOf(op), sheet = costSheet(d.cost, d.dieBy), moved = steelMoved(db, op), order = db.salesOrders.find((o) => o.id === d.orderId);
  const expired = op.status === "Open" && d.validTill < todayISO();
  const takeNewRate = () => setErr(act((x) => {
    const now = quotes(x).find((o) => o.id === op.id), m = now && steelMoved(x, now);
    if (!now || !m) return "The steel rate is already the same.";
    const q = quoteOf(now), later = new Date(Date.parse(todayISO()) + 15 * 86400000).toISOString().slice(0, 10);
    const r = saveQuote(x, { ...q, customerId: now.customerId ?? "", itemId: now.itemId ?? "", qty: now.qty, cost: { ...q.cost, steelRate: m.now }, rate: m.rate,
      validTill: q.validTill < todayISO() ? later : q.validTill, by: user?.username }, now.id);
    if ("error" in r) return r.error;
  }));
  const head = <><p style={{ margin: 0 }}><Link href="/quotations">All quotations</Link></p>
    <div className="flex"><h1 style={{ margin: "4px 0" }} data-no-translate>{op.number} {partName(db, op)}</h1>
      <Badge tone={op.status === "Won" ? "green" : op.status === "Lost" || expired ? "red" : "amber"}>{op.status === "Won" ? "Got the order" : op.status === "Lost" ? "Customer refused" : expired ? "Expired" : "Waiting for reply"}</Badge></div></>;
  if (open === "edit") return <>{head}<QuoteForm from={op} edit onDone={() => setOpen("")} /></>;
  return (
    <>
      {head}
      <p className="muted" data-no-translate>{n(op.qty)} pieces for {buyerName(db, op)}, {fmtDate(op.date)}</p>
      <div className="flex mt">
        <Link className={op.status === "Open" ? "btn" : "btn btn-ghost"} href={`/print/quotation/${op.number}`}>Print for customer</Link>
        {op.status === "Open" && <><button className="btn btn-ghost" onClick={() => setOpen("edit")}>Change</button>
          <button className="btn btn-ghost" aria-expanded={open === "won"} onClick={() => setOpen("won")}>Customer said yes</button>
          <button className="btn btn-ghost" aria-expanded={open === "lost"} onClick={() => setOpen("lost")}>Customer said no</button></>}
        {op.status !== "Open" && <Link className="btn btn-ghost" href={`/quotations/new?from=${op.number}`}>Quote again</Link>}
      </div>
      {err && <div className="error mt" role="alert">{err}</div>}
      {open === "won" && op.status === "Open" && <Won op={op} close={() => setOpen("")} />}
      {open === "lost" && op.status === "Open" && <Lost op={op} close={() => setOpen("")} />}
      {moved && !open && <div className="job-warn">Steel was {rs(moved.was)} per kg in this quotation. Now it is {rs(moved.now)}. To keep the same profit the rate should be {rs(moved.rate)}.
        <div className="mt"><button className="btn btn-sm" disabled={saving} onClick={takeNewRate}>Use {rs(moved.rate)}</button></div></div>}
      <div className="job-layout mt">
        <section className="card">
          {op.status === "Won" && actual ? <Compare op={op} a={actual} /> : <>
            <h2>{op.status === "Won" ? "Waiting for the job to be made" : "Quotation"}</h2>
            {op.status === "Won" && <p>When a job card of this order finishes trimming, the real cost shows here beside your quoted cost.</p>}
            {op.status === "Lost" && <p>Reason: {d.why}</p>}</>}
          <dl className="job-facts mt">
            <div><dt>Total before GST</dt><dd>{rs(op.amount)}</dd></div>
            {order && <div><dt>Sales order</dt><dd><Link href="/sales">{order.number}</Link></dd></div>}
            <div><dt>Steel</dt><dd data-no-translate>{db.items.find((i) => i.id === d.rawItemId)?.name}</dd></div>
            {d.drawing && <div><dt>Drawing number</dt><dd data-no-translate>{d.drawing}</dd></div>}
            {d.dieBy === "customer" && d.cost.dieCost > 0 && <div><dt>Die, customer pays</dt><dd>{rs(d.cost.dieCost)}</dd></div>}
            <div><dt>Valid till</dt><dd>{fmtDate(d.validTill)}</dd></div><div><dt>Delivery</dt><dd>{d.delivery || "-"}</dd></div><div><dt>Payment</dt><dd>{d.payment || "-"}</dd></div>
            {d.past.map((p, i) => <div key={i}><dt>Rate before {fmtDate(p.date)}</dt><dd>{rs(p.rate)}</dd></div>)}
          </dl>
        </section>
        <section className="card"><h2>How the rate was made</h2>{typeof sheet === "string" ? <p>{sheet}</p> : <CostTable sheet={sheet} rate={op.rate} />}
          <p className="muted">Only you see this. It does not print for the customer.</p></section>
      </div>
    </>
  );
}

function Compare({ op, a }: { op: ForgingOp; a: QuoteActual }) {
  const gap = a.actualCost - a.quotedCost, shown = (unit: string, v: number) => unit === "rate" ? rs(v) : unit === "kg" ? `${n(v)} kg` : n(v);
  const big = a.why.filter((w) => w.quoted && Math.abs(w.actual - w.quoted) / w.quoted > 0.02);
  return (
    <>
      <h2>{Math.abs(gap) < 0.5 ? "The real cost is the same as quoted" : <>Each piece cost <span className={gap > 0 ? "loss" : ""}>{rs(Math.abs(gap))} {gap > 0 ? "more" : "less"}</span> than quoted</>}</h2>
      <p>On {n(a.made)} good pieces that is {rs(Math.abs(gap * a.made))} {gap > 0 ? "less profit" : "more profit"}. Job {a.jobs.map((j, i) => <span key={j}>{i > 0 && ", "}<Link href={`/job-cards/${j}`}>{j}</Link></span>)}.</p>
      <div className="table-wrap"><table className="profit-table quote-compare">
        <thead><tr><th>For one piece</th><th className="num">Quoted</th><th className="num">Real</th><th className="num">Change</th></tr></thead>
        <tbody>
          {a.lines.map((l) => { const diff = (l.actual ?? l.quoted) - l.quoted; return (
            <tr key={l.label}><td>{l.label}{l.state === "estimate" && <div className="muted">About, the bill is not in yet</div>}{l.state === "missing" && <div className="muted">No entry, quoted cost is used</div>}</td>
              <td className="num">{rs(l.quoted)}</td><td className="num">{l.actual === null ? "-" : rs(l.actual)}</td><td className={`num ${diff > 0.5 ? "loss" : ""}`}>{diff > 0 ? "+" : ""}{rs(diff)}</td></tr>); })}
          <tr className="profit-total"><td><strong>Cost</strong></td><td className="num"><strong>{rs(a.quotedCost)}</strong></td><td className="num"><strong>{rs(a.actualCost)}</strong></td><td className={`num ${gap > 0.5 ? "loss" : ""}`}><strong>{gap > 0 ? "+" : ""}{rs(gap)}</strong></td></tr>
          <tr><td>Rate</td><td className="num">{rs(op.rate)}</td><td className="num">{rs(op.rate)}</td><td /></tr>
          <tr><td><strong>{a.actualProfit < 0 ? "Loss" : "Profit"}</strong><div className="muted">Before office, rent and repairs</div></td><td className="num"><strong>{rs(a.quotedProfit)}</strong></td><td className={`num ${a.actualProfit < 0 ? "loss" : ""}`}><strong>{rs(a.actualProfit)}</strong></td><td className="num">{rs(a.actualProfit - a.quotedProfit)}</td></tr>
        </tbody></table></div>
      {big.length > 0 && <><h3>What changed</h3><dl className="job-facts">{big.map((w) => <div key={w.label}><dt>{w.label}</dt><dd>{shown(w.unit, w.quoted)} quoted, {shown(w.unit, w.actual)} real</dd></div>)}</dl></>}
    </>
  );
}

function Won({ op, close }: { op: ForgingOp; close: () => void }) {
  const { db, act, saving } = useStore();
  const d = quoteOf(op);
  const [f, setF] = useState({ orderNo: "", delivery: "", advance: "", code: "", customerId: "", stateCode: "", firmId: "" });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = () => { const e = act((x) => quoteWon(x, op.id, { ...f, advance: +f.advance || 0 }, uid, nextNumber) ?? undefined); setErr(e); if (!e) close(); };
  return (
    <section className="card mt"><h2>Make the sales order</h2>
      <p>{n(op.qty)} pieces at {rs(op.rate)}. The order is made with this rate.</p>
      <div className="form-grid">
        <Field label="Customer's order number"><input value={f.orderNo} onChange={set("orderNo")} /></Field>
        <Field label="Delivery date"><input type="date" min={todayISO()} value={f.delivery} onChange={set("delivery")} /></Field>
        <Field label="Advance received (₹)"><input type="number" inputMode="decimal" min="0" value={f.advance} onChange={set("advance")} /></Field>
        {!op.customerId && <Field label="Customer in your list"><select value={f.customerId} onChange={set("customerId")}><option value="">Add {d.buyer} as new</option>
          {db.customers.filter((c) => !c.deleted).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {!op.customerId && !f.customerId && <Field label="New customer's state"><select value={f.stateCode} onChange={set("stateCode")}><option value="">Choose</option>
          {Object.entries(STATE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
        {!op.itemId && <Field label={`Item code for ${d.part}`}><input value={f.code} onChange={set("code")} /></Field>}
        <FirmSelect value={f.firmId} onChange={(firmId) => setF({ ...f, firmId })} />
      </div>
      {!op.customerId && !f.customerId && <p className="muted">Add the GST number and address later in Masters, before the first invoice.</p>}
      {!op.itemId && <p className="muted">Add the HSN code later in Items, before the first invoice.</p>}
      {d.dieBy === "customer" && d.cost.dieCost > 0 && <p className="job-warn">The die money, {rs(d.cost.dieCost)}, is not in this order. Bill it separately.</p>}
      {err && <div className="error" role="alert">{err}</div>}
      <div className="flex"><button className="btn" disabled={saving} onClick={save}>{saving ? "Please wait…" : "Make sales order"}</button><button className="btn btn-ghost" onClick={close}>Cancel</button></div>
    </section>);
}
const WHY = ["Rate too high", "Delivery too late", "Payment terms", "Gave it to someone else", "Customer dropped the part", "Other"];
function Lost({ op, close }: { op: ForgingOp; close: () => void }) {
  const { act, saving } = useStore();
  const [why, setWhy] = useState(""), [more, setMore] = useState(""), [err, setErr] = useState<string | null>(null);
  const save = () => { const e = act((x) => quoteLost(x, op.id, why === "Other" ? more : [why, more.trim()].filter(Boolean).join(". ")) ?? undefined); setErr(e); if (!e) close(); };
  return (
    <section className="card mt"><h2>Why did the customer refuse?</h2>
      <div className="form-grid"><Field label="Reason"><select value={why} onChange={(e) => setWhy(e.target.value)}><option value="">Choose</option>{WHY.map((w) => <option key={w}>{w}</option>)}</select></Field>
        <Field label="Note"><input value={more} onChange={(e) => setMore(e.target.value)} placeholder="For example, the rate they wanted" /></Field></div>
      {err && <div className="error" role="alert">{err}</div>}
      <div className="flex"><button className="btn" disabled={saving} onClick={save}>{saving ? "Please wait…" : "Close quotation"}</button><button className="btn btn-ghost" onClick={close}>Cancel</button></div>
    </section>);
}
