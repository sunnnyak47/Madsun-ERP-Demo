"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { inr, todayISO } from "@/lib/types";
import { billBlockers, billWarnings, dispatchBill, nextInvoiceNumber } from "@/lib/billing";
import { advanceBalance, createDispatchInvoice, ewayDataForDispatch } from "@/lib/sales";
import { Field } from "@/components/ui";

const blank = (v?: string) => (!v || v === "-" ? "" : v);

/** Ek dispatch ka bill banane se pehle poora hisaab dikhao, aur gaadi/transport
 *  ki detail yahin theek karo — wahi detail invoice aur e-way file mein jaati hai. */
export default function InvoicePanel({ dispatchId, onClose, onDone }: {
  dispatchId: string; onClose: () => void; onDone: (err: string | null, ok: string) => void;
}) {
  const { db, act, saving } = useStore();
  const dsp = db.dispatches.find((d) => d.id === dispatchId);
  const today = todayISO();
  const [number, setNumber] = useState(() => (dsp && !dsp.invoiced ? nextInvoiceNumber(db, dsp, today) : ""));
  const [rates, setRates] = useState<Record<number, string>>({});
  const [t, setT] = useState({
    vehicle: blank(dsp?.vehicle), transporter: blank(dsp?.transporter), lrNumber: blank(dsp?.lrNumber),
    transporterId: dsp?.transporterId ?? "", ewayDistanceKm: dsp?.ewayDistanceKm ? String(dsp.ewayDistanceKm) : "",
  });
  if (!dsp) return null;

  const typed = Object.fromEntries(Object.entries(rates).map(([i, v]) => [i, +v || 0]));
  const bill = dispatchBill(db, dsp, typed);
  const needRate = dsp.invoiced ? [] : dispatchBill(db, dsp).missingRates;
  const inv = bill.invoice;
  const blockers = dsp.invoiced ? [] : billBlockers(bill);
  const eway = ewayDataForDispatch(db, dsp.id);
  const warnings = dsp.invoiced ? [...(eway?.errors ?? []), ...(eway?.warnings ?? [])] : billWarnings(db, dsp, inv);
  const order = (db.salesOrders ?? []).find((o) => o.id === dsp.salesOrderId);
  const advance = dsp.invoiced ? inv.advance : order ? Math.min(advanceBalance(order), inv.total) : 0;

  const save = () => {
    let made = "";
    const e = act((d) => {
      const x = d.dispatches.find((y) => y.id === dsp.id);
      if (!x) return "Dispatch not found.";
      if (!x.ewayBillNumber) {
        x.vehicle = t.vehicle.trim().toUpperCase() || "-"; x.transporter = t.transporter.trim() || "-";
        x.lrNumber = t.lrNumber.trim() || "-"; x.transporterId = t.transporterId.trim().toUpperCase() || undefined;
        x.ewayDistanceKm = +t.ewayDistanceKm > 0 ? +t.ewayDistanceKm : undefined;
      }
      if (x.invoiced) return;
      const r = createDispatchInvoice(d, x.id, { number, rates: typed });
      if ("error" in r) return r.error;
      made = r.dispatch.invoiceNumber ?? "";
    });
    onDone(e, made
      ? `Tax invoice ${made} created. Print it or download the e-way file from the list; approve the voucher draft in Accounts.`
      : "Transport details saved.");
    if (!e) onClose();
  };

  return (
    <section className="card mt" id="invoice-panel">
      <h2>{dsp.invoiced ? `Transport details — ${dsp.invoiceNumber} (${dsp.number})` : `Create tax invoice — ${dsp.number}`}</h2>
      {!dsp.invoiced && <>
        <p className="muted">{inv.customer.name} · {inv.interState ? "Inter-state: IGST" : "Same state: CGST + SGST"}</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Item</th><th>HSN</th><th>Qty</th><th>Rate (excl. GST)</th><th>Taxable</th><th>GST</th></tr></thead>
          <tbody>{inv.lines.map((l, i) => (
            <tr key={i}><td>{l.name}{l.gradeName && <div className="muted">{l.gradeName}</div>}</td>
              <td>{l.hsn || "-"}</td><td>{l.qty} {l.unit}</td>
              <td>{needRate.includes(i)
                ? <input aria-label={`Rate for ${l.name}`} type="number" inputMode="decimal" min="0" step="0.01"
                    value={rates[i] ?? ""} onChange={(e) => setRates({ ...rates, [i]: e.target.value })} placeholder="Enter rate" />
                : `₹${l.rate.toLocaleString("en-IN")}`}</td>
              <td>₹{l.taxable.toLocaleString("en-IN")}</td>
              <td>₹{(l.cgst + l.sgst + l.igst).toLocaleString("en-IN", { maximumFractionDigits: 2 })} <span className="muted">({l.gstRate}%)</span></td></tr>))}
          </tbody></table></div>
        <p><strong>Invoice total {inr(inv.total)}</strong>
          {advance > 0 && <> · advance adjusted {inr(advance)} · balance payable {inr(inv.total - advance)}</>}</p>
      </>}
      {blockers.map((b) => <div className="alert alert-error" key={b}>{b}</div>)}
      {warnings.map((w) => <div className="alert alert-info" key={w}>{w}</div>)}
      <div className="form-grid">
        {!dsp.invoiced && <Field label="Invoice Number"><input maxLength={16} value={number} onChange={(e) => setNumber(e.target.value.toUpperCase())} /></Field>}
        {!dsp.ewayBillNumber && <>
          <Field label="Vehicle No."><input value={t.vehicle} onChange={(e) => setT({ ...t, vehicle: e.target.value })} /></Field>
          <Field label="Distance (km)"><input type="number" inputMode="numeric" min="0" value={t.ewayDistanceKm} onChange={(e) => setT({ ...t, ewayDistanceKm: e.target.value })} /></Field>
          <Field label="Transporter"><input value={t.transporter} onChange={(e) => setT({ ...t, transporter: e.target.value })} /></Field>
          <Field label="Transporter ID (GSTIN)"><input value={t.transporterId} onChange={(e) => setT({ ...t, transporterId: e.target.value })} /></Field>
          <Field label="LR Number"><input value={t.lrNumber} onChange={(e) => setT({ ...t, lrNumber: e.target.value })} /></Field>
        </>}
      </div>
      <span className="flex">
        <button className="btn" disabled={saving || blockers.length > 0} onClick={save}>
          {saving ? "Please wait…" : dsp.invoiced ? "Save Transport Details" : "Create Tax Invoice"}</button>
        <button className="btn btn-ghost" onClick={onClose}>Close</button>
      </span>
    </section>
  );
}
