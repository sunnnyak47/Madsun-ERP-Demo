"use client";
import { useState } from "react";
import { useStore, uid } from "@/lib/store";
import { Badge, Field, statusTone } from "@/components/ui";
import FirmSelect from "@/components/FirmSelect";
import { defaultFirmOf } from "@/lib/firms";
import { STATE_NAMES } from "@/lib/gst";

export default function Masters() {
  const { db, act, role } = useStore();
  const isManager = role === "manager";
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"suppliers" | "customers" | "jobs">("suppliers");
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [p, setP] = useState({ name: "", gst: "", address: "", phone: "", email: "", whatsapp: "", pincode: "", stateCode: "" });
  const [j, setJ] = useState({ code: "", name: "", customer: "", firmId: "" });

  const addParty = () => {
    const e = act((d) => {
      if (!p.name.trim()) return "Name is required.";
      if (tab === "suppliers") d.suppliers.push({ id: uid(), name: p.name.trim(), gst: p.gst, address: p.address, phone: p.phone, email: p.email, whatsapp: p.whatsapp });
      else d.customers.push({ id: uid(), name: p.name.trim(), gst: p.gst, address: p.address, phone: p.phone, email: p.email,
        pincode: p.pincode || undefined, stateCode: p.gst ? undefined : p.stateCode || undefined });
    });
    setErr(e); setMsg(e ? null : "Saved."); if (!e) setP({ name: "", gst: "", address: "", phone: "", email: "", whatsapp: "", pincode: "", stateCode: "" });
  };
  const addJob = () => {
    const e = act((d) => {
      if (!j.code.trim() || !j.name.trim()) return "Job code and name are required.";
      if (d.jobs.some((x) => x.code.toLowerCase() === j.code.trim().toLowerCase())) return "This job code already exists.";
      d.jobs.push({ id: uid(), code: j.code.trim().toUpperCase(), name: j.name.trim(), customer: isManager ? (j.customer || "Internal") : "Internal", status: "Open", firmId: j.firmId || defaultFirmOf(d).id });
    });
    setErr(e); setMsg(e ? null : "Job saved."); if (!e) setJ({ code: "", name: "", customer: "", firmId: "" });
  };

  return (
    <>
      <h1>{isManager ? "Suppliers, Customers & Jobs" : "Suppliers & Jobs"}</h1>
      <p className="sub">Master data used by purchase, issue and dispatch. Job number is compulsory for job-wise material issue.</p>
      <div className="tabs">
        {(isManager ? ["suppliers", "customers", "jobs"] as const : ["suppliers", "jobs"] as const).map((t) => (
          <button key={t} className={`tab ${tab === t ? "tab-active" : ""}`} onClick={() => setTab(t)}>
            {t === "jobs" ? "Jobs / Machines" : t[0].toUpperCase() + t.slice(1)}</button>))}
      </div>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}

      {tab !== "jobs" ? (
        <section className="card">
          <input style={{ maxWidth: 300, marginBottom: 10 }} placeholder="Search name, GST, phone…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th></th><th>GST Number</th><th>Address</th><th>Phone</th><th>Email</th></tr></thead>
            <tbody>{(tab === "suppliers" ? db.suppliers : db.customers).filter((x) => (x.name + x.gst + x.phone).toLowerCase().includes(q.toLowerCase())).map((x) => (
              <tr key={x.id} style={x.deleted ? { opacity: 0.45 } : undefined}><td><strong>{x.name}</strong>{x.deleted ? " (deactivated)" : ""}</td><td>{x.gst || "-"}</td><td>{x.address}{tab === "customers" && <div className="muted">Pincode {(x as { pincode?: string }).pincode || "missing"}</div>}</td><td>{x.phone}{(x as { whatsapp?: string }).whatsapp ? <div className="muted">WhatsApp: {(x as { whatsapp?: string }).whatsapp}</div> : null}</td><td>{x.email}</td>
              <td><span className="flex"><button className="btn btn-ghost btn-sm" onClick={() => {
                const name = window.prompt("Name:", x.name); if (name === null) return;
                const gst = window.prompt("GST number (15 char, blank allowed):", x.gst || ""); if (gst === null) return;
                const address = window.prompt("Address:", x.address || ""); if (address === null) return;
                const phone = window.prompt("Phone:", x.phone || ""); if (phone === null) return;
                const email = window.prompt("Email:", x.email || ""); if (email === null) return;
                const whatsapp = tab === "suppliers" ? window.prompt("WhatsApp number (for sending PO):", (x as { whatsapp?: string }).whatsapp || x.phone || "") : "";
                if (whatsapp === null) return;
                const cust = tab === "customers" ? db.customers.find((c) => c.id === x.id) : undefined;
                const pincode = cust ? window.prompt("Pincode (6 digits, for e-way bill):", cust.pincode ?? "") : "";
                if (pincode === null) return;
                if (pincode.trim() && !/^\d{6}$/.test(pincode.trim())) { setMsg(null); setErr("Pincode must have 6 digits."); return; }
                const stateCode = cust && !gst.trim() ? window.prompt("No GSTIN — enter the 2-digit state code (03 = Punjab, 06 = Haryana, 07 = Delhi):", cust.stateCode ?? "") : "";
                if (stateCode === null) return;
                if (stateCode.trim() && !STATE_NAMES[stateCode.trim().padStart(2, "0")]) { setMsg(null); setErr("State code not found — use the first 2 digits of a GSTIN from that state."); return; }
                const e = act((d) => { const list = tab === "suppliers" ? d.suppliers : d.customers;
                  const rec = list.find((y) => y.id === x.id); if (!rec) return "Record not found.";
                  if (!name.trim()) return "Name is required.";
                  Object.assign(rec, { name: name.trim(), gst: gst.trim().toUpperCase(), address, phone, email,
                    ...(cust ? { pincode: pincode.trim() || undefined, stateCode: stateCode.trim() ? stateCode.trim().padStart(2, "0") : undefined } : { whatsapp: whatsapp ?? "" }) }); });
                setErr(e); setMsg(e ? null : "Master updated.");
              }}>Edit</button>
              {role === "manager" && <button className="btn btn-ghost btn-sm" onClick={() => setErr(act((d) => {
                const list = tab === "suppliers" ? d.suppliers : d.customers;
                const rec = list.find((y) => y.id === x.id); if (rec) rec.deleted = !rec.deleted;
              }))}>{x.deleted ? "Reactivate" : "Deactivate"}</button>}</span></td></tr>))}
            </tbody></table></div>
          <h2 className="mt">Add {tab === "suppliers" ? "supplier" : "customer"}</h2>
          <div className="form-grid">
            <Field label="Name *"><input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
            <Field label="GST Number"><input value={p.gst} onChange={(e) => setP({ ...p, gst: e.target.value.toUpperCase() })} /></Field>
            <Field label="Address"><input value={p.address} onChange={(e) => setP({ ...p, address: e.target.value })} /></Field>
            <Field label="Phone"><input type="tel" inputMode="tel" autoComplete="tel" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
            <Field label="Email"><input type="email" inputMode="email" autoComplete="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} /></Field>
            {tab === "customers" && <Field label="Pincode (for e-way bill)"><input inputMode="numeric" maxLength={6} value={p.pincode} onChange={(e) => setP({ ...p, pincode: e.target.value.replace(/\D/g, "") })} /></Field>}
            {tab === "customers" && !p.gst && <Field label="State (customer without GSTIN)"><select value={p.stateCode} onChange={(e) => setP({ ...p, stateCode: e.target.value })}>
              <option value="">Same state as our company</option>
              {Object.entries(STATE_NAMES).map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></Field>}
            {tab === "suppliers" && <Field label="WhatsApp Number (for sending PO)"><input type="tel" inputMode="tel" autoComplete="tel" value={p.whatsapp} onChange={(e) => setP({ ...p, whatsapp: e.target.value })} placeholder="98140 00000" /></Field>}
          </div>
          <button className="btn" onClick={addParty}>Save</button>
        </section>
      ) : (
        <section className="card">
          <div className="table-wrap"><table>
            <thead><tr><th>Job Code</th><th>Job / Machine</th>{isManager && <th>Customer</th>}<th>Status</th></tr></thead>
            <tbody>{db.jobs.filter((x) => (x.code + x.name + (isManager ? x.customer : "")).toLowerCase().includes(q.toLowerCase())).map((x) => (
              <tr key={x.id}><td><strong>{x.code}</strong></td><td>{x.name}</td>{isManager && <td>{x.customer}</td>}
                <td><Badge tone={statusTone(x.status)}>{x.status}</Badge></td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => {
                  const name = window.prompt("Job / machine name:", x.name); if (name === null) return;
                  const customer = isManager ? window.prompt("Customer:", x.customer) : x.customer; if (customer === null) return;
                  const status = window.prompt("Status (Open / In Progress / Completed):", x.status); if (status === null) return;
                  const e = act((d) => { const rec = d.jobs.find((y) => y.id === x.id); if (!rec) return "Job not found.";
                    if (!["Open", "In Progress", "Completed"].includes(status)) return "Status must be Open, In Progress or Completed.";
                    rec.name = name.trim() || rec.name; rec.customer = customer; rec.status = status as typeof rec.status; });
                  setErr(e); setMsg(e ? null : "Job updated.");
                }}>Edit</button></td></tr>))}
            </tbody></table></div>
          <h2 className="mt">Add job / machine</h2>
          <div className="form-grid">
            <FirmSelect value={j.firmId} onChange={(firmId) => setJ({ ...j, firmId })} label="Company / Firm (job belongs to this company)" />
            <Field label="Job Code *"><input value={j.code} onChange={(e) => setJ({ ...j, code: e.target.value })} placeholder="e.g. JOB-103" /></Field>
            <Field label="Job / Machine Name *"><input value={j.name} onChange={(e) => setJ({ ...j, name: e.target.value })} /></Field>
            {isManager && <Field label="Customer"><input value={j.customer} onChange={(e) => setJ({ ...j, customer: e.target.value })} list="cust" />
              <datalist id="cust">{db.customers.map((c) => <option key={c.id} value={c.name} />)}</datalist></Field>}
          </div>
          <button className="btn" onClick={addJob}>Save Job</button>
        </section>
      )}
    </>
  );
}
