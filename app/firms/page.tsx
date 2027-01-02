"use client";
import { useState } from "react";
import { useStore, uid } from "@/lib/store";
import { blankFirm, MAX_FIRMS } from "@/lib/firms";
import type { Firm } from "@/lib/types";
import { Badge, Field } from "@/components/ui";

/**
 * Company Settings (Manager only): the group has 3 companies. All 3
 * profiles are fully editable — name, address, GSTIN, state/code, PAN,
 * phone, email, bank details, terms. Every document from PO to dispatch
 * is created under the selected company and prints that company's
 * details. Old documents keep their company snapshot, so changing
 * settings does not change old bills.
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
      <div className="alert alert-info">Only the Manager can change company profiles.</div></>);

  const draftOf = (f: Firm) => drafts[f.id] ?? f;
  const set = (f: Firm, patch: Partial<Firm>) =>
    setDrafts({ ...drafts, [f.id]: { ...draftOf(f), ...patch } });

  const saveFirm = (f: Firm) => {
    const d0 = draftOf(f);
    done(act((d) => {
      const rec = d.firms.find((x) => x.id === f.id);
      if (!rec) return "Company profile not found.";
      Object.assign(rec, { ...d0, name: d0.name.trim(), gstin: d0.gstin.trim().toUpperCase(),
        pan: d0.pan.trim().toUpperCase(), pincode: d0.pincode?.trim() || undefined,
        billingAddress: (d0.billingAddress ?? d0.address ?? "").trim(),
        deliveryAddress: (d0.deliveryAddress ?? "").trim(),
        address: (d0.billingAddress ?? d0.address ?? "").trim() });
      if (rec.isDefault) d.firms.forEach((x) => { if (x.id !== rec.id) x.isDefault = false; });
    }), `${d0.name} details saved. These details will print on new documents.`);
  };

  const addFirm = () => done(act((d) => {
    if (d.firms.filter((f) => !f.deleted).length >= MAX_FIRMS)
      return `The group has ${MAX_FIRMS} companies — all three profiles are above; edit those.`;
    const n = d.firms.filter((f) => !f.deleted).length + 1;
    d.firms.push(blankFirm(uid(), `Company ${n}`));
  }), "New company profile created — enter the name and all details, then Save.");

  const makeDefault = (f: Firm) => done(act((d) => {
    d.firms.forEach((x) => { x.isDefault = x.id === f.id; });
  }), `${f.name} is now the default company — it will be selected first on new POs/dispatches.`);

  const removeFirm = (f: Firm) => {
    if (!confirm(`Deactivate the ${f.name} profile? Its details will remain unchanged on old documents.`)) return;
    done(act((d) => {
      const rec = d.firms.find((x) => x.id === f.id);
      if (!rec) return "Company profile not found.";
      if (d.firms.filter((x) => !x.deleted).length <= 1)
        return "At least one company profile must remain.";
      rec.deleted = true; rec.isDefault = false;
      const next = d.firms.find((x) => !x.deleted);
      if (next && !d.firms.some((x) => x.isDefault && !x.deleted)) next.isDefault = true;
    }), `${f.name} profile deactivated.`);
  };

  const slots = [...active];
  return (
    <>
      <h1>Company Settings — 3 Companies</h1>
      <p className="sub">The group's <strong>3 companies</strong> are managed here. Enter each company's
        complete details — name, <strong>billing address</strong> (Invoice To), <strong>delivery address</strong> (Consignee / Ship To), GSTIN, state, PAN, phone, email, bank details. Both addresses appear separately on the PO print.
        <strong> From sending the PO to dispatch</strong>, every document is created under the selected company
        and prints that company's details. Changing settings does not change
        bills on old documents.</p>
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
                <Field label="GSTIN / UIN"><input value={d0.gstin} onChange={(e) => set(f, { gstin: e.target.value.toUpperCase() })} placeholder="Enter 15-digit GSTIN" /></Field>
                <Field label="PAN"><input value={d0.pan} onChange={(e) => set(f, { pan: e.target.value.toUpperCase() })} placeholder="Enter 10-digit PAN" /></Field>
                <Field label="State Name"><input value={d0.state} onChange={(e) => set(f, { state: e.target.value })} placeholder="State name" /></Field>
                <Field label="State Code"><input value={d0.stateCode} onChange={(e) => set(f, { stateCode: e.target.value })} placeholder="Code" /></Field>
                <Field label="Pincode"><input inputMode="numeric" maxLength={6} value={d0.pincode ?? ""} onChange={(e) => set(f, { pincode: e.target.value.replace(/\D/g, "") })} placeholder="6 digits (e-way bill)" /></Field>
                <Field label="Phone"><input value={d0.phone} onChange={(e) => set(f, { phone: e.target.value })} /></Field>
                <Field label="Email"><input value={d0.email} onChange={(e) => set(f, { email: e.target.value })} /></Field>
              </div>
              <div className="form-grid">
                <Field label="Billing Address (Invoice To)"><textarea rows={3} value={d0.billingAddress ?? d0.address} onChange={(e) => set(f, { billingAddress: e.target.value, address: e.target.value })} placeholder="Bill will be made to this address" /></Field>
                <Field label="Delivery Address (Consignee / Ship To)"><textarea rows={3} value={d0.deliveryAddress ?? ""} onChange={(e) => set(f, { deliveryAddress: e.target.value })} placeholder="Goods will be received/sent at this address" /></Field>
                <Field label="Bank Details"><textarea rows={3} value={d0.bankDetails} onChange={(e) => set(f, { bankDetails: e.target.value })} placeholder="Bank name, account no., IFSC" /></Field>
                <Field label="Terms (printed on documents)"><textarea rows={3} value={d0.terms} onChange={(e) => set(f, { terms: e.target.value })} /></Field>
              </div>
              <div className="flex">
                <button className="btn" onClick={() => saveFirm(f)}>Save {f.name}</button>
                {!f.isDefault && <button className="btn btn-ghost" onClick={() => makeDefault(f)}>Make default</button>}
                {active.length > 1 && <button className="btn btn-ghost btn-danger" onClick={() => removeFirm(f)}>Deactivate profile</button>}
              </div>
            </section>
          );
        })}
        {active.length < MAX_FIRMS && (
          <section className="card">
            <h2>Company {active.length + 1} — empty slot</h2>
            <p className="muted">Add the third company here later — create the profile, then enter all details including billing/delivery addresses.</p>
            <button className="btn" onClick={addFirm}>+ Company {active.length + 1} profile</button>
          </section>
        )}
      </div>
    </>
  );
}
