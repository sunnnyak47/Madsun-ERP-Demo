"use client";
import { useState } from "react";
import PhotoAttach from "@/components/PhotoAttach";
import { Badge, Field } from "@/components/ui";
import { gradeLabel } from "@/lib/forging";
import { secondGrades } from "@/lib/job-card";
import { decideReturn, recordReturn, returnableLines, type Decision } from "@/lib/returns";
import { useStore } from "@/lib/store";
import { fmtDate, type SalesReturn } from "@/lib/types";

/** Wapas aaya maal: Manager bill chunta hai, phir Store Keeper ya Manager dekh kar tay karta hai. */
export default function SalesReturns() {
  const { db, act, role, saving, user } = useStore();
  const manager = role === "manager", blank = { customerId: "", key: "", qty: "", serial: "", reason: "" };
  const [f, setF] = useState(blank); const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const rows = returnableLines(db, f.customerId), pick = rows.find((r) => r.key === f.key);
  const item = (id: string) => db.items.find((i) => i.id === id), set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    const e = act((d) => { const r = recordReturn(d, { key: f.key, qty: +f.qty, serial: f.serial, reason: f.reason, by: user?.username }); if ("error" in r) return r.error; });
    setNote({ bad: !!e, text: e ?? "Return saved. The goods wait for checking, and a credit note draft is in Accounts." });
    if (!e) setF(blank);
  };
  const decide = (r: SalesReturn, d: Decision, text: string) => { const e = act((x) => decideReturn(x, r.id, d, user?.username)); setNote({ bad: !!e, text: e ?? `${r.number}: ${text}` }); };
  const where = (r: SalesReturn) => {
    if (r.status === "Inspection") return "To be checked";
    if (r.status === "To Rework") return "In rework";
    const g = (db.gradeStock ?? []).find((e) => e.docNumber === r.number)?.gradeId;
    return r.status === "Scrapped" ? "Scrapped" : g ? `In stock: ${gradeLabel(db, g)}` : "In stock";
  };
  return (
    <div className="grid">
      <div aria-live="polite">{note && <div className={`alert ${note.bad ? "alert-error" : "alert-ok"}`} role={note.bad ? "alert" : "status"}>{note.text}</div>}</div>
      {manager && <section className="card"><h2>Goods came back from a customer</h2>
        <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="form-grid">
            <Field label="Customer"><select value={f.customerId} onChange={(e) => setF({ ...blank, customerId: e.target.value })}><option value="">Select</option>
              {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Invoice and item"><select value={f.key} disabled={!f.customerId} onChange={(e) => setF({ ...f, key: e.target.value, qty: "", serial: "" })}><option value="">Select</option>
              {rows.map((r) => <option key={r.key} value={r.key}>{r.dispatch.invoiceNumber}, {item(r.line.itemId)?.name}{r.line.gradeId ? `, ${gradeLabel(db, r.line.gradeId)}` : ""}, {r.left} sent</option>)}</select></Field>
            {pick?.line.serials.length ? <Field label="Serial number"><select value={f.serial} onChange={set("serial")}><option value="">Select</option>
              {pick.line.serials.filter((s) => db.finishedUnits.find((u) => u.serial === s)?.status === "Dispatched").map((s) => <option key={s}>{s}</option>)}</select></Field>
              : <Field label="How many came back"><input type="number" min="0" step="any" inputMode="decimal" value={f.qty} onChange={set("qty")} /></Field>}
            <Field label="Why it came back"><input value={f.reason} onChange={set("reason")} /></Field></div>
          {f.customerId && !rows.length && <p className="muted">No invoice of this customer has goods left to return.</p>}
          <button className="btn" disabled={saving}>Save return</button></form></section>}
      <section className="card"><h2>Returned goods</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Return</th><th>Goods</th><th>Now</th><th>After checking</th></tr></thead>
          <tbody>{db.salesReturns.map((r) => { const open = r.status === "Inspection" || r.status === "To Rework"; return (
            <tr key={r.id}><td><strong>{r.number}</strong><div className="muted">{fmtDate(r.date)}</div></td>
              <td>{item(r.itemId)?.name}, {r.qty}{r.serial ? `, ${r.serial}` : ""}
                <div className="muted" data-no-translate>{[manager ? db.customers.find((c) => c.id === r.customerId)?.name : "", db.dispatches.find((d) => d.id === r.dispatchId)?.invoiceNumber, r.reason].filter(Boolean).join(", ")}</div></td>
              <td><Badge tone={open ? "amber" : r.status === "To Stock" ? "green" : "red"}>{where(r)}</Badge></td>
              <td><PhotoAttach docType="sales_return" docId={r.id} label="Inspection photo" />
                {open && role !== "purchase" && <span className="flex">
                  <button className="btn btn-sm" disabled={saving} onClick={() => decide(r, { to: "stock" }, "back in stock.")}>{r.gradeId ? gradeLabel(db, r.gradeId) : "Good, to stock"}</button>
                  {r.gradeId && secondGrades(db).filter((g) => g.id !== r.gradeId).map((g) => <button key={g.id} className="btn btn-sm btn-ghost" disabled={saving} onClick={() => decide(r, { to: "stock", gradeId: g.id }, `in stock as ${g.name}.`)}>{g.name}</button>)}
                  {r.status === "Inspection" && <button className="btn btn-sm btn-ghost" disabled={saving} onClick={() => decide(r, { to: "rework" }, "sent for rework.")}>Rework</button>}
                  <button className="btn btn-sm btn-danger" disabled={saving} onClick={() => decide(r, { to: "scrap" }, "scrapped.")}>Scrap</button></span>}</td></tr>); })}
            {!db.salesReturns.length && <tr><td colSpan={4} className="muted">Nothing has come back.</td></tr>}</tbody></table></div></section>
    </div>);
}
