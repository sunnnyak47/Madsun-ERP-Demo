"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO, type DB } from "@/lib/types";
import { BILL_TYPES, billVoucher, byWork, FUELS, knownGstin, overAgreed, readings, samePartyWork, saveBill, unbilledWork, type BillType } from "@/lib/bills";
import { r2 } from "@/lib/gst";
import { Badge, Field } from "@/components/ui";

const n = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** Job work, marammat, bijli aur fuel ka bill: ek form, ek baar khaate mein. */
export default function BillsTab({ run }: { run: (fn: (d: DB) => string | void, ok: string) => boolean }) {
  const { db, saving, user } = useStore();
  const [type, setType] = useState<BillType>("Job work");
  const today = todayISO(), job = byWork(type);
  const blank = { party: "", gstin: "", billNumber: "", date: today, payBy: "", taxable: "", gstRate: "18", tdsRate: "0", month: today.slice(0, 7), units: "", fuel: FUELS[0][0], why: "" };
  const [f, setF] = useState(blank);
  const [ticked, setTicked] = useState<string[]>([]);
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const open = unbilledWork(db), waiting = open.filter((w) => w.type === type), parties = [...new Set(waiting.map((w) => w.party))];
  const work = job ? samePartyWork(db, f.party, type) : [];
  const expected = r2(work.filter((w) => ticked.includes(w.number)).reduce((t, w) => t + w.expected, 0));
  const noRate = work.some((w) => ticked.includes(w.number) && !w.expected);
  const taxable = +f.taxable || 0, tax = r2(taxable * (+f.gstRate || 0) / 100), tds = job ? r2(taxable * (+f.tdsRate || 0) / 100) : 0;
  const over = job && !noRate && overAgreed(expected, taxable);
  const read = job ? null : readings(db, type, f.month);
  const gstin = f.gstin || knownGstin(db, type, f.party);
  const saved = (db.forgingOps ?? []).filter((o) => o.kind === "ServiceBill");
  const names = [...new Set((db.accounts ?? []).filter((a) => a.partyType === "Supplier" && !a.deleted).map((a) => a.name).concat(db.suppliers.filter((s) => !s.deleted).map((s) => s.name)))];

  const pick = (t: BillType) => { setType(t); setTicked([]); setF({ ...blank, gstRate: byWork(t) ? "18" : "0" }); };
  const chooseParty = (party: string) => { setF({ ...f, party }); setTicked(samePartyWork(db, party, type).map((w) => w.number)); };
  const save = () => {
    const ok = run((d) => {
      const r = saveBill(d, {
        type, party: f.party, gstin: f.gstin, billNumber: f.billNumber, date: f.date, payBy: f.payBy || undefined, taxable, gstRate: +f.gstRate,
        tdsRate: +f.tdsRate || 0, covers: ticked, month: f.month, units: +f.units || 0, fuel: f.fuel, why: over ? f.why : "", by: user?.username,
      });
      if ("error" in r) return r.error;
    }, `Bill ${f.billNumber.trim().toUpperCase()} is saved in accounts. It is now in the amount to pay.`);
    if (ok) pick(type);
  };
  const money = (key: "taxable" | "units", label: string) => (
    <Field label={label}><input type="number" min="0" step="any" inputMode="decimal" value={f[key]} onChange={set(key)} /></Field>);

  return (
    <>
      <section className="card">
        <h2>Enter a bill</h2>
        <div className="tabs" role="group" aria-label="Type of bill">
          {BILL_TYPES.map((t) => <button key={t} type="button" aria-pressed={type === t} className={`tab ${type === t ? "tab-active" : ""}`}
            onClick={() => pick(t)}>{t}{open.some((w) => w.type === t) ? ` (${open.filter((w) => w.type === t).length})` : ""}</button>)}
        </div>
        {job && !waiting.length ? <p className="muted">{type === "Repairs" ? "No repair is waiting for a bill. Work done by an outside party on a die or machine is listed here." : "No job work is waiting for a bill. Work is listed here when the goods come back."}</p> : <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="form-grid">
            {job ? <Field label="Party"><select value={f.party} onChange={(e) => chooseParty(e.target.value)}><option value="">Select</option>
                {parties.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
              : <Field label="Party"><input value={f.party} onChange={set("party")} list="bill-parties" />
                <datalist id="bill-parties">{names.map((x) => <option key={x} value={x} />)}</datalist></Field>}
            {!job && <Field label="Month"><input type="month" value={f.month} max={today.slice(0, 7)} onChange={set("month")} /></Field>}
            {type === "Fuel" && <Field label="Fuel"><select value={f.fuel} onChange={(e) =>
              setF({ ...f, fuel: e.target.value, gstRate: String(FUELS.find(([x]) => x === e.target.value)?.[1] ?? 0) })}>
              {FUELS.map(([x]) => <option key={x}>{x}</option>)}</select></Field>}
          </div>
          {job && f.party && <fieldset className="bill-work"><legend>What this bill is for</legend>
            {work.map((w) => <label key={w.number}><input type="checkbox" checked={ticked.includes(w.number)}
              onChange={() => setTicked(ticked.includes(w.number) ? ticked.filter((x) => x !== w.number) : [...ticked, w.number])} />
              <span><strong>{w.number}</strong>, {fmtDate(w.date)}<span className="muted"> {w.what}{w.pieces ? `, ${n(w.pieces)} pieces` : ""}</span></span>
              <b>{w.expected ? inr(w.expected) : "No rate"}</b></label>)}</fieldset>}
          {(!job || f.party) && <><div className="form-grid">
            <Field label="Bill number"><input value={f.billNumber} onChange={set("billNumber")} /></Field>
            <Field label="Bill date"><input type="date" value={f.date} max={today} onChange={set("date")} /></Field>
            {!job && money("units", type === "Fuel" ? "Quantity on the bill" : "Units on the bill")}
            {money("taxable", "Amount before GST (₹)")}
            <Field label="GST"><select value={f.gstRate} onChange={set("gstRate")}>{[0, 5, 12, 18, 28, 40].map((r) => <option key={r} value={r}>{r ? `${r}%` : "No GST"}</option>)}</select></Field>
            {+f.gstRate > 0 && <Field label="Party GSTIN"><input value={gstin} maxLength={15} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></Field>}
            {job && <Field label="TDS to deduct"><select value={f.tdsRate} onChange={set("tdsRate")}>{[0, 1, 2, 10].map((r) => <option key={r} value={r}>{r ? `${r}%` : "No TDS"}</option>)}</select></Field>}
            <Field label="Pay by (if on the bill)"><input type="date" value={f.payBy} onChange={set("payBy")} /></Field>
          </div>
          {taxable > 0 && <dl className="job-facts">
            {job && expected > 0 && <div><dt>At the agreed rate</dt><dd>{inr(expected)}{noRate ? " (some have no rate)" : ""}</dd></div>}
            {read && read.count > 0 && <div><dt>Your own entries for this month</dt><dd>{n(read.units)} {type === "Fuel" ? "litres or units" : "units"}, {inr(read.amount)}</dd></div>}
            {read && read.count > 0 && +f.units > 0 && <div><dt>Bill is different by</dt><dd>{n(r2(+f.units - read.units))}</dd></div>}
            <div><dt>GST</dt><dd>{inr(tax)}</dd></div>
            {tds > 0 && <div><dt>TDS kept back</dt><dd>{inr(tds)}</dd></div>}
            <div><dt>To pay the party</dt><dd>{inr(Math.round(taxable + tax - tds))}</dd></div></dl>}
          {over && <><div className="job-warn">The bill is {inr(r2(taxable - expected))} more than the agreed rate. Check it with the party, or write why it is correct.</div>
            <Field label="Reason"><input value={f.why} onChange={set("why")} /></Field></>}
          {type === "Fuel" && <p className="muted">Do not enter fuel here if it came through a purchase order. That bill is already in accounts.</p>}
          <button className="btn mt" disabled={saving}>Save bill</button></>}
        </form>}
      </section>
      {saved.length > 0 && <section className="card mt">
        <h2>Bills entered</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Bill</th><th>Party</th><th>For</th><th>Before GST</th><th>Voucher</th></tr></thead>
          <tbody>{saved.slice(0, 50).map((b) => { const v = billVoucher(db, b); return (
            <tr key={b.id}><td><strong data-no-translate>{String(b.data.billNumber)}</strong><div className="muted">{fmtDate(b.date)}</div></td>
              <td data-no-translate>{String(b.data.party)}</td>
              <td data-no-translate>{b.note.split(": ").slice(1).join(": ")}{b.data.why ? <div className="muted">{String(b.data.why)}</div> : null}</td>
              <td>{inr(b.amount)}</td>
              <td>{v?.number ?? "-"} {v?.status === "Reversed" && <Badge tone="red">Reversed</Badge>}</td></tr>); })}</tbody>
        </table></div>
      </section>}
    </>
  );
}
