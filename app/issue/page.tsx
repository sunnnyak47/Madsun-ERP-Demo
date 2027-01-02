"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore, uid, nextNumber, addLedger, stockOf, issueStock } from "@/lib/store";
import { fmtDate, todayISO } from "@/lib/types";
import { issuedToAssembly, returnableQty } from "@/lib/phase2";
import { Badge, Field } from "@/components/ui";
import { useQueryParam } from "@/lib/use-filter";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";

type Kind = "Material Issue" | "Consumable Issue" | "Return to Store" | "Scrap / Wastage";

export default function Issue() {
  const { db, act, user, saving } = useStore();
  const [kind, setKind] = useState<Kind>("Material Issue");
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ itemId: "", qty: "", jobId: "", receiver: "", department: "", reason: "", firmId: "" });
  const presetJob = useQueryParam("job");
  useEffect(() => {
    if (presetJob) { setKind("Material Issue"); setF((cur) => ({ ...cur, jobId: presetJob })); }
  }, [presetJob]);
  const item = db.items.find((i) => i.id === f.itemId);
  const jobName = (id?: string) => db.jobs.find((j) => j.id === id)?.code ??
    (db.assemblyJobs ?? []).find((a) => a.id === id)?.number ?? "";

  const submit = () => {
    const e = act((d) => {
      const it = d.items.find((i) => i.id === f.itemId);
      if (!it) return "Select an item first.";
      const qty = +f.qty;
      if (qty <= 0) return "Enter quantity more than zero.";
      if (kind === "Material Issue") {
        if (it.issueType === "Bulk") return `${it.name} is a Bulk item. Use the Consumable Issue slip (receiver + department), no job number needed.`;
        if (!f.jobId) return `${it.name} is a Job-wise item. Job / machine number is compulsory on the issue slip.`;
        const aj = d.assemblyJobs.find((a) => a.id === f.jobId);
        if (aj) {
          const bom = d.boms.find((b) => b.itemId === aj.itemId);
          const bl = bom?.lines.find((l) => l.itemId === it.id);
          if (bom && bl) {
            const required = bl.qtyPerUnit * aj.qty;
            const already = issuedToAssembly(d, aj.id, it.id);
            if (already + qty > required && !window.confirm(
              `BOM variance warning: ${it.name} BOM need is ${required} for this batch, already issued ${already}. Issue extra quantity?`))
              return "Issue cancelled — quantity above BOM was not issued.";
          } else if (bom && !bl && !window.confirm(`${it.name} is not in this assembly BOM. Issue anyway?`))
            return "Issue cancelled — item is not in the BOM.";
        }
        const blocked = issueStock(d, it, qty); if (blocked) return blocked;
      }
      if (kind === "Consumable Issue") {
        if (it.issueType === "Job-wise") return `${it.name} is a Job-wise item. Use the Material Issue slip with a job number.`;
        if (!f.receiver.trim() || !f.department.trim()) return "Receiver name and department are compulsory for consumable issue.";
        const blocked = issueStock(d, it, qty); if (blocked) return blocked;
      }
      if (kind === "Return to Store") {
        if (it.issueType === "Job-wise" && !f.jobId)
          return `${it.name} is a job-wise item — job number is compulsory on return.`;
        const cap = returnableQty(d, it.id, f.jobId || undefined);
        if (cap.issued <= 0)
          return `${it.name} was not issued ${f.jobId ? "to this job" : ""} — stock cannot be increased by a return without an issue. Return blocked.`;
        if (qty > cap.returnable)
          return `Return ${qty} ${it.unit} is more than issued. Total issued ${cap.issued}, already returned ${cap.returned} — only ${cap.returnable} ${it.unit} can be returned now.`;
      }
      if (kind === "Scrap / Wastage") {
        if (!f.reason.trim()) return "Reason is compulsory for scrap / wastage entry.";
        const blocked = issueStock(d, it, qty); if (blocked) return blocked;
      }
      const prefix = kind === "Return to Store" ? "RET" : kind === "Scrap / Wastage" ? "SCR" : "ISS";
      const number = nextNumber(d, prefix);
      const note = kind === "Material Issue" ? jobName(f.jobId)
        : kind === "Consumable Issue" ? `${f.receiver} — ${f.department}`
        : f.reason || kind;
      const movement = { id: uid(), number, date: todayISO(), type: kind, itemId: it.id, qty,
        jobId: f.jobId || undefined, receiver: f.receiver || undefined, department: f.department || undefined, reason: f.reason || undefined, createdBy: user?.username };
      const jobFirm = d.jobs.find((j) => j.id === f.jobId)?.firmId
        ?? d.assemblyJobs.find((a) => a.id === f.jobId)?.firmId;
      stampFirm(d, movement, f.firmId || jobFirm);
      d.movements.unshift(movement);
      if (kind === "Return to Store") addLedger(d, it.id, number, kind, qty, 0, note);
      else addLedger(d, it.id, number, kind, 0, qty, note);
      return undefined;
    });
    setErr(e);
    setMsg(e ? null : `${kind} saved. Stock updated from ledger. New balance: ${item ? stockOf(db, item.id) + (kind === "Return to Store" ? +f.qty : -+f.qty) : ""} ${item?.unit ?? ""}.`);
    if (!e) setF({ ...f, qty: "", reason: "" });
  };

  return (
    <>
      <h1>Issue / Return / Scrap</h1>
      <p className="sub">Job-wise items (round bar, boxes, bearings) issue only against a job number. Bulk items (gloves, oil, grinding wheels) issue on consumable slip with receiver + department. Issue more than available stock is blocked.</p>
      <div className="tabs">
        {(["Material Issue", "Consumable Issue", "Return to Store", "Scrap / Wastage"] as Kind[]).map((k) => (
          <button key={k} className={`tab ${kind === k ? "tab-active" : ""}`} onClick={() => { setKind(k); setErr(null); setMsg(null); }}>{k}</button>))}
      </div>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {presetJob && f.jobId === presetJob && <div className="alert alert-info">Assembly job <strong>{jobName(presetJob) || presetJob}</strong> is selected — enter the component item and quantity, then issue.</div>}
      <section className="card">
        <h2>{kind} slip</h2>
        <div className="form-grid">
          <Field label="Item"><select value={f.itemId} onChange={(e) => {
            setF({ ...f, itemId: e.target.value });
            const it = db.items.find((i) => i.id === e.target.value);
            if (it && (kind === "Material Issue" || kind === "Consumable Issue"))
              setKind(it.issueType === "Job-wise" ? "Material Issue" : "Consumable Issue");
          }}>
            <option value="">Select item…</option>
            {db.items.map((i) => <option key={i.id} value={i.id}>{i.name} — {i.issueType}{i.storeNumber ? ` · ${i.storeNumber}` : ""} · Bin {i.binLocation} (stock {stockOf(db, i.id)} {i.unit})</option>)}</select></Field>
          <FirmSelect value={f.firmId || db.jobs.find((j) => j.id === f.jobId)?.firmId || db.assemblyJobs.find((a) => a.id === f.jobId)?.firmId || ""}
            onChange={(firmId) => setF({ ...f, firmId })} label="Company / Firm (defaults to job company)" />
          <Field label={`Quantity${item ? ` (${item.unit})` : ""}`}><input type="number" inputMode="decimal" min="0" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          {(kind === "Material Issue" || kind === "Return to Store") && (
            <Field label="Job / Machine Number"><select value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}>
              <option value="">Select job…</option>
              {db.jobs.map((j) => <option key={j.id} value={j.id}>{j.code} — {j.name}</option>)}
              {(db.assemblyJobs ?? []).filter((a) => a.status !== "Completed").map((a) =>
                <option key={a.id} value={a.id}>{a.number} — Assembly: {db.items.find((i) => i.id === a.itemId)?.name} × {a.qty}</option>)}
              </select></Field>)}
          {kind === "Consumable Issue" && <>
            <Field label="Receiver Name *"><input value={f.receiver} onChange={(e) => setF({ ...f, receiver: e.target.value })} /></Field>
            <Field label="Department *"><select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
              <option value="">Select department…</option>
              {["Cutting", "Forging", "Trimming", "Heat treatment", "Grinding", "Quality", "Packing", "Die shop", "Maintenance", "Store", "Fabrication", "Assembly", "Winding", "Testing"].map((x) => <option key={x}>{x}</option>)}</select></Field>
          </>}
          {(kind === "Return to Store" || kind === "Scrap / Wastage") && (
            <Field label={kind === "Scrap / Wastage" ? "Reason *" : "Reason"}><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>)}
        </div>
        {kind === "Return to Store" && item && (() => {
          const cap = returnableQty(db, item.id, f.jobId || undefined);
          return <p className="muted">Return cap: total issued <strong>{cap.issued} {item.unit}</strong>,
            already returned {cap.returned} — maximum return now <strong>{cap.returnable} {item.unit}</strong> can be returned.
            The system blocks returns without an issue, or above the issued quantity.</p>;
        })()}
        {item && <p className="muted">Available stock: <strong>{stockOf(db, item.id)} {item.unit}</strong> · Bin {item.binLocation}{item.storeNumber ? ` · Store Number ${item.storeNumber}` : ""}</p>}
        <button className="btn" disabled={saving} onClick={submit}>{saving ? "Please wait…" : `Save ${kind}`}</button>
      </section>

      <section className="card mt">
        <h2>Recent movements</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Slip</th><th>Date</th><th>Type</th><th>Item</th><th>Qty</th><th>Job / Receiver / Reason</th><th>By</th></tr></thead>
          <tbody>{db.movements.map((m) => (
            <tr key={m.id}><td><Link href={`/print/issue/${m.id}`}>{m.number}</Link></td><td>{fmtDate(m.date)}</td><td><Badge>{m.type}</Badge></td>
              <td>{db.items.find((i) => i.id === m.itemId)?.name}</td><td>{m.qty}</td>
              <td className="muted">{m.jobId ? jobName(m.jobId) : m.receiver ? [m.receiver, m.department].filter(Boolean).join(" — ") : m.reason ?? ""}</td>
              <td className="muted">{m.createdBy ? `@${m.createdBy}` : ""}</td></tr>))}
          </tbody></table></div>
      </section>
    </>
  );
}
