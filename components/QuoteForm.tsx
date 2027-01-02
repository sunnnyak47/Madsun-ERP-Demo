"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Field } from "@/components/ui";
import { CostTable, rs } from "@/components/QuoteCost";
import { costSheet, COST_KEYS, quoteDefaults, quoteOf, saveQuote, steelRateNow, type CostInput, type CostKey, type Filled } from "@/lib/costing";
import { steelItems } from "@/lib/job-card";
import { madeJobs } from "@/lib/profit";
import { useStore } from "@/lib/store";
import { todayISO, type ForgingOp } from "@/lib/types";

const NEW = "new";
const workedOut = (op: ForgingOp) => { const s = costSheet(quoteOf(op).cost, quoteOf(op).dieBy); return typeof s === "string" ? 0 : s.rate; };
type Nums = Record<CostKey, string>;
const text = (c: CostInput) => Object.fromEntries(COST_KEYS.map((k) => [k, c[k] ? String(c[k]) : ""])) as Nums;
const LOSS: [CostKey, string][] = [["endPct", "End pieces and cuts (%)"], ["burnPct", "Burning loss (%)"], ["rejPct", "Pieces rejected out of 100"], ["scrapRate", "Scrap sells for (₹ per kg)"]];
const WORK: [CostKey, string][] = [["htRate", "Heat treatment (₹ per kg)"], ["power", "Power and fuel (₹ per kg of steel)"], ["wages", "Wages (₹ per kg of steel)"],
  ["packing", "Packing (₹ per piece)"], ["transport", "Transport (₹ per piece)"], ["other", "Machining and other work (₹ per piece)"], ["officePct", "Office, rent and repairs (% on cost)"]];

/** Nayi quotation, ya khuli quotation badalna. `from` = jisse bharna hai, `edit` = wahi badalni hai. */
export default function QuoteForm({ from, edit = false, onDone }: { from?: ForgingOp; edit?: boolean; onDone?: () => void }) {
  const { db, act, saving, user } = useStore();
  const router = useRouter();
  const made = useMemo(() => madeJobs(db), [db]);
  const old = from && quoteOf(from);
  const [f, setF] = useState(() => {
    const later = new Date(Date.parse(todayISO()) + 15 * 86400000).toISOString().slice(0, 10);
    return {
      customerId: from ? from.customerId ?? NEW : "", buyer: old?.buyer ?? "", itemId: from ? from.itemId ?? NEW : "", part: old?.part ?? "", drawing: old?.drawing ?? "",
      rawItemId: old?.rawItemId ?? "", qty: from ? String(from.qty) : "", dieBy: old?.dieBy ?? "rate" as "rate" | "customer", showSteel: old?.showSteel ?? true,
      rate: from && edit && from.rate !== workedOut(from) ? String(from.rate) : "", validTill: old && edit ? old.validTill : later, delivery: old?.delivery ?? "4 weeks after order", payment: old?.payment ?? "30 days from invoice",
    };
  });
  const [c, setC] = useState<Nums>(() => text(old?.cost ?? quoteDefaults(db, "", "", made).cost));
  const [why, setWhy] = useState<Filled["from"]>(() => old ? {} : quoteDefaults(db, "", "", made).from);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const num = (k: CostKey) => (e: { target: { value: string } }) => { setC({ ...c, [k]: e.target.value }); setWhy({ ...why, [k]: undefined }); };
  const pickItem = (itemId: string) => {
    const d = quoteDefaults(db, itemId === NEW ? "" : itemId, itemId === NEW ? f.rawItemId : "", made);
    setF({ ...f, itemId, rawItemId: d.rawItemId }); setC({ ...text(d.cost), profitPct: c.profitPct }); setWhy(d.from);
  };
  const pickSteel = (rawItemId: string) => {
    const s = steelRateNow(db, rawItemId);
    setF({ ...f, rawItemId }); setC({ ...c, steelRate: s.rate ? String(s.rate) : "" }); setWhy({ ...why, steelRate: s.rate ? s.from : undefined });
  };
  const cost = Object.fromEntries(COST_KEYS.map((k) => [k, +c[k] || 0])) as CostInput;
  const sheet = costSheet(cost, f.dieBy), rate = +f.rate || (typeof sheet === "string" ? 0 : sheet.rate);
  const unknown = ([["htRate", "heat treatment"], ["power", "power and fuel"], ["wages", "wages"], ["dieCost", "die"]] as const).filter(([k]) => !cost[k]).map(([, label]) => label);
  const save = () => {
    let number = "";
    const e = act((d) => {
      const r = saveQuote(d, { ...f, customerId: f.customerId === NEW ? "" : f.customerId, itemId: f.itemId === NEW ? "" : f.itemId, qty: +f.qty, rate: +f.rate, cost, by: user?.username }, edit ? from!.id : "");
      if ("error" in r) return r.error;
      number = r.op.number;
    });
    if (e) setErr(e); else if (onDone) onDone(); else router.push(`/quotations/${number}`);
  };
  const box = (k: CostKey, label: string) => (
    <Field key={k} label={label}><input type="number" inputMode="decimal" min="0" step="any" value={c[k]} onChange={num(k)} />
      {why[k] && <small className="muted">{why[k]}</small>}</Field>);
  const byName = <T extends { name: string }>(x: T[]) => [...x].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="job-layout mt">
      <section className="card quote-form">
        <h2>Customer and part</h2>
        <div className="form-grid">
          <Field label="Customer"><select value={f.customerId} onChange={set("customerId")}><option value="">Choose</option><option value={NEW}>New customer</option>
            {byName(db.customers.filter((x) => !x.deleted)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          {f.customerId === NEW && <Field label="New customer's name"><input value={f.buyer} onChange={set("buyer")} /></Field>}
          <Field label="Part"><select value={f.itemId} onChange={(e) => pickItem(e.target.value)}><option value="">Choose</option><option value={NEW}>New part</option>
            {byName(db.items.filter((i) => !i.deleted && i.category === "Finished Good" && !/kg/i.test(i.unit))).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
          {f.itemId === NEW && <Field label="New part's name"><input value={f.part} onChange={set("part")} /></Field>}
          <Field label="Drawing number"><input value={f.drawing} onChange={set("drawing")} placeholder="If the customer gave one" /></Field>
          <Field label="Quantity (pieces)"><input type="number" inputMode="numeric" min="1" value={f.qty} onChange={set("qty")} /></Field>
        </div>
        <h2>Steel</h2>
        <div className="form-grid">
          <Field label="Steel"><select value={f.rawItemId} onChange={(e) => pickSteel(e.target.value)}><option value="">Choose</option>
            {byName(steelItems(db)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
          {box("steelRate", "Steel rate (₹ per kg)")}{box("cutKg", "Cut weight of one billet (kg)")}{box("pieceKg", "Weight of one finished piece (kg)")}
        </div>
        <h2>Die</h2>
        <div className="form-grid">
          <Field label="Who pays for the die"><select value={f.dieBy} onChange={set("dieBy")}><option value="rate">It is inside the piece rate</option><option value="customer">Customer pays separately</option></select></Field>
          {box("dieCost", "Die cost with repairs (₹)")}{f.dieBy === "rate" && box("dieLife", "Pieces the die will make")}
        </div>
        <details className="quote-more"><summary>Losses and working costs</summary>
          <p className="muted">Filled from your own finished jobs. Change any number for this quotation.</p>
          <div className="form-grid">{LOSS.map(([k, l]) => box(k, l))}</div>
          <div className="form-grid">{WORK.map(([k, l]) => box(k, l))}</div>
        </details>
        <h2>Your rate</h2>
        <div className="form-grid">
          {box("profitPct", "Profit to keep out of every ₹100")}
          <Field label="Rate to quote (₹ per piece)"><input type="number" inputMode="decimal" min="0" step="any" value={f.rate} onChange={set("rate")} placeholder={typeof sheet === "string" ? "" : String(sheet.rate)} />
            <small className="muted">Empty means the worked out rate</small></Field>
          <Field label="Rate valid till"><input type="date" min={todayISO()} value={f.validTill} onChange={set("validTill")} /></Field>
          <Field label="Delivery"><input value={f.delivery} onChange={set("delivery")} /></Field>
          <Field label="Payment"><input value={f.payment} onChange={set("payment")} /></Field>
        </div>
        <label className="quote-check"><input type="checkbox" checked={f.showSteel} onChange={(e) => setF({ ...f, showSteel: e.target.checked })} />
          <span>Print the steel rate, so the piece rate can change when steel changes</span></label>
        {err && <div className="error" role="alert">{err}</div>}
        <div className="flex mt"><button className="btn" disabled={saving} onClick={save}>{saving ? "Please wait…" : edit ? "Save changes" : "Save quotation"}</button>
          <button className="btn btn-ghost" onClick={() => onDone ? onDone() : router.push("/quotations")}>Cancel</button></div>
      </section>
      <section className="card quote-side" aria-live="polite">
        <h2>Cost of one good piece</h2>
        {typeof sheet === "string" ? <p className="muted">{f.itemId ? sheet : "Choose the part first."}</p> : <>
          <CostTable sheet={sheet} rate={rate} />
          {+f.qty > 0 && <p>Total for {(+f.qty).toLocaleString("en-IN")} pieces: <strong>{rs(rate * +f.qty)}</strong> before GST</p>}
          {unknown.length > 0 && <p className="job-warn">Not counted, because no cost is filled: {unknown.join(", ")}.</p>}
        </>}
      </section>
    </div>
  );
}
