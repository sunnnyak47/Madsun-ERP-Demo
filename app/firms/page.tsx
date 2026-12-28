"use client";
import { useState } from "react";
import { useStore, uid } from "@/lib/store";
import { blankFirm, MAX_FIRMS } from "@/lib/firms";
import type { Firm } from "@/lib/types";
import { Badge, Field } from "@/components/ui";

/**
 * Company Settings (Manager only): the group has 3 companies. All 3
 * profiles are fully editable — name, address, GSTIN, state/code, PAN,
 * phone, email, bank details, terms. PO se dispatch tak har document
 * selected company ke under banta hai aur print par usi company ki
 * details aati hain. Purane document apni company snapshot rakhte hain,
 * settings badalne se purani bill nahi badalti.
 */
export default function FirmsPage() {
  const { db, act, role } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Firm>>({});
  const active = db.firms.filter((f) => !f.deleted);
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };

  if (role !== "manager")
    return (<><h1>Company Settings</h1>
      <div className="alert alert-info">Company profiles sirf Manager badal sakta hai.</div></>);

  const draftOf = (f: Firm) => drafts[f.id] ?? f;
  const set = (f: Firm, patch: Partial<Firm>) =>
    setDrafts({ ...drafts, [f.id]: { ...draftOf(f), ...patch } });

  const saveFirm = (f: Firm) => {
    const d0 = draftOf(f);
    done(act((d) => {
      const rec = d.firms.find((x) => x.id === f.id);
      if (!rec) return "Company profile nahi mila.";
      Object.assign(rec, { ...d0, name: d0.name.trim(), gstin: d0.gstin.trim().toUpperCase(),
        pan: d0.pan.trim().toUpperCase(),
        billingAddress: (d0.billingAddress ?? d0.address ?? "").trim(),
        deliveryAddress: (d0.deliveryAddress ?? "").trim(),
        address: (d0.billingAddress ?? d0.address ?? "").trim() });
      if (rec.isDefault) d.firms.forEach((x) => { if (x.id !== rec.id) x.isDefault = false; });
    }), `${d0.name} ki details save ho gayi. Naye document par yehi details print hongi.`);
  };

  const addFirm = () => done(act((d) => {
    if (d.firms.filter((f) => !f.deleted).length >= MAX_FIRMS)
      return `Group mein ${MAX_FIRMS} companies hi hain — teeno profile upar hain, unhi ko edit karo.`;
    const n = d.firms.filter((f) => !f.deleted).length + 1;
    d.firms.push(blankFirm(uid(), `Company ${n}`));
  }), "Nayi company profile ban gayi — naam aur saari details bhar kar Save karo.");

  const makeDefault = (f: Firm) => done(act((d) => {
    d.firms.forEach((x) => { x.isDefault = x.id === f.id; });
  }), `${f.name} ab default company hai — naye PO/dispatch par yehi pehle select hogi.`);

  const removeFirm = (f: Firm) => {
    if (!confirm(`${f.name} profile band kar dein? Purane document par iski details waise hi rahengi.`)) return;
    done(act((d) => {
      const rec = d.firms.find((x) => x.id === f.id);
      if (!rec) return "Company profile nahi mila.";
      if (d.firms.filter((x) => !x.deleted).length <= 1)
        return "Kam se kam ek company profile rehna chahiye.";
      rec.deleted = true; rec.isDefault = false;
      const next = d.firms.find((x) => !x.deleted);
      if (next && !d.firms.some((x) => x.isDefault && !x.deleted)) next.isDefault = true;
    }), `${f.name} profile band ho gayi.`);
  };

  const slots = [...active];
  return (
    <>
      <h1>Company Settings — 3 Companies</h1>
      <p className="sub">Group ki <strong>3 companies</strong> yahan manage hoti hain. Har company ki
        poori details bharo — naam, <strong>billing address</strong> (Invoice To), <strong>delivery address</strong> (Consignee / Ship To), GSTIN, state, PAN, phone, email, bank details. PO print par dono address alag-alag dikhenge.
        <strong> PO bhejne se lekar dispatch tak</strong> har document selected company ke under
        banta hai aur print par usi company ki details aati hain. Purane document ki bill
        settings badalne se nahi badalti.</p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="grid">
        {slots.map((f, idx) => {
          const d0 = draftOf(f);
          return (
            <section className="card" key={f.id}>
              <h2>Company {idx + 1} — {f.name} {f.isDefault && <Badge tone="green">Default</Badge>}</h2>
              <div className="form-grid">
                <Field label="Company Name *"><input value={d0.name} onChange={(e) => set(f, { name: e.target.value })} /></Field>
                <Field label="GSTIN / UIN"><input value={d0.gstin} onChange={(e) => set(f, { gstin: e.target.value.toUpperCase() })} placeholder="15-digit GSTIN bharein" /></Field>
                <Field label="PAN"><input value={d0.pan} onChange={(e) => set(f, { pan: e.target.value.toUpperCase() })} placeholder="10-digit PAN bharein" /></Field>
                <Field label="State Name"><input value={d0.state} onChange={(e) => set(f, { state: e.target.value })} placeholder="State ka naam" /></Field>
                <Field label="State Code"><input value={d0.stateCode} onChange={(e) => set(f, { stateCode: e.target.value })} placeholder="Code" /></Field>
                <Field label="Phone"><input value={d0.phone} onChange={(e) => set(f, { phone: e.target.value })} /></Field>
                <Field label="Email"><input value={d0.email} onChange={(e) => set(f, { email: e.target.value })} /></Field>
              </div>
              <div className="form-grid">
                <Field label="Billing Address (Invoice To)"><textarea rows={3} value={d0.billingAddress ?? d0.address} onChange={(e) => set(f, { billingAddress: e.target.value, address: e.target.value })} placeholder="Bill is address par banega" /></Field>
                <Field label="Delivery Address (Consignee / Ship To)"><textarea rows={3} value={d0.deliveryAddress ?? ""} onChange={(e) => set(f, { deliveryAddress: e.target.value })} placeholder="Maal is address par aayega/jayega" /></Field>
                <Field label="Bank Details"><textarea rows={3} value={d0.bankDetails} onChange={(e) => set(f, { bankDetails: e.target.value })} placeholder="Bank name, account no., IFSC" /></Field>
                <Field label="Terms (print par aayegi)"><textarea rows={3} value={d0.terms} onChange={(e) => set(f, { terms: e.target.value })} /></Field>
              </div>
              <div className="flex">
                <button className="btn" onClick={() => saveFirm(f)}>Save {f.name}</button>
                {!f.isDefault && <button className="btn btn-ghost" onClick={() => makeDefault(f)}>Default banao</button>}
                {active.length > 1 && <button className="btn btn-ghost btn-danger" onClick={() => removeFirm(f)}>Profile band karo</button>}
              </div>
            </section>
          );
        })}
        {active.length < MAX_FIRMS && (
          <section className="card">
            <h2>Company {active.length + 1} — khaali slot</h2>
            <p className="muted">Teesri company baad mein yahan add hogi — profile banao, phir billing/delivery address samet saari details bhar do.</p>
            <button className="btn" onClick={addFirm}>+ Company {active.length + 1} profile banao</button>
          </section>
        )}
      </div>
    </>
  );
}
