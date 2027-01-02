"use client";
import { useMemo, useState } from "react";
import { Badge, Field } from "@/components/ui";
import { agreedRate, itemGradeRate } from "@/lib/billing";
import {
  addGrade, correctBillGrade, gradeLabel, gradeStockOf, gradeStockSummary, gradeUnitCost, gstr2bMatch, importGstr2b, itemStockOf,
  parseGstr2bCsv, parseGstr2bJson, parseGstr2bRows, secondValue, transferGradeQuality, transferGradeToScrap,
} from "@/lib/forging";
import { opsOf, setCustomerGradeRate } from "@/lib/forging-modules";
import { REJECT_REASONS, secondGrades } from "@/lib/job-card";
import { useStore } from "@/lib/store";
import { fmtDate, inr } from "@/lib/types";

type Note = { bad: boolean; text: string } | null;
const NoteBox = ({ note }: { note: Note }) => (
  <div aria-live="polite">{note && <div className={`alert ${note.bad ? "alert-error" : "alert-ok"}`} role={note.bad ? "alert" : "status"}>{note.text}</div>}</div>);
const n = (v: number, d = 1) => v.toLocaleString("en-IN", { maximumFractionDigits: d });
function useForm<T extends Record<string, string>>(first: T) {
  const [f, setF] = useState(first);
  return { f, setF, set: (k: keyof T) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value })) };
}
const number = (label: string, value: string, onChange: (e: { target: { value: string } }) => void) => (
  <Field label={label}><input type="number" min="0" step="any" inputMode="decimal" value={value} onChange={onChange} /></Field>);

/** Kis grade ka kitna maal pada hai. Chhaantne ke baad bhi kharab nikle to Manager yahin se B/C ya scrap mein bhejta hai. */
export function GradeStock() {
  const { db, act, role, saving, user } = useStore();
  const [note, setNote] = useState<Note>(null); const [key, setKey] = useState("");
  const { f, setF, set } = useForm({ qty: "", to: "", reason: "" });
  const rows = gradeStockSummary(db), money = role !== "store_keeper", row = rows.find((r) => `${r.itemId}|${r.gradeId}` === key);
  const scrap = db.items.find((i) => !i.deleted && i.forgingKind === "Scrap" && /kg/i.test(i.unit));
  const unit = row ? gradeUnitCost(db, row.itemId, row.gradeId) : 0, item = db.items.find((i) => i.id === row?.itemId);
  const worth = !row || !f.to ? 0 : f.to === "scrap" ? (item?.weightPerPieceKg ?? 0) * (scrap?.rate ?? 0) : secondValue(db, row.itemId, f.to, unit);
  const save = () => {
    const e = act((d) => {
      if (!row) return "Choose the stock.";
      if (!f.to) return "Choose where the pieces go.";
      if (f.to === "scrap" && !scrap) return "Add a scrap item in Items first (unit kg, forging type Scrap).";
      if (!Number.isInteger(+f.qty)) return "Enter whole pieces.";
      const x = { itemId: row.itemId, qty: +f.qty, reason: f.reason, createdBy: user?.username };
      const r = f.to === "scrap" ? transferGradeToScrap(d, { ...x, gradeId: row.gradeId, scrapItemId: scrap!.id })
        : transferGradeQuality(d, { ...x, fromGradeId: row.gradeId, toGradeId: f.to });
      if ("error" in r) return r.error;
    });
    setNote({ bad: !!e, text: e ?? `${f.qty} pieces moved. The loss is a draft in Accounts.` });
    if (!e) { setKey(""); setF({ qty: "", to: "", reason: "" }); }
  };
  return (
    <section className="card">
      <h2>Finished pieces by grade</h2>
      <p className="muted">Pieces get their grade at the Quality stage of the job card.</p>
      <NoteBox note={note} />
      {row && role === "manager" && <form className="job-sort" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h3 data-no-translate>{row.itemName}, {row.gradeName}: {n(row.qty)} pieces</h3>
        <div className="form-grid">
          {number("Pieces to move", f.qty, set("qty"))}
          <Field label="Move to"><select value={f.to} onChange={set("to")}><option value="">Select</option>
            {secondGrades(db).filter((g) => g.id !== row.gradeId).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}<option value="scrap">Scrap</option></select></Field>
          <Field label="Why"><select value={f.reason} onChange={set("reason")}><option value="">Select</option>{REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        </div>
        {+f.qty > 0 && f.to && <p>Loss: <strong>{inr(Math.max(0, unit - worth) * +f.qty)}</strong> <span className="muted">({inr(unit)} in stock, {inr(worth)} after moving, per piece)</span></p>}
        <div className="flex mt"><button className="btn" disabled={saving}>Move pieces</button><button type="button" className="btn btn-ghost" onClick={() => setKey("")}>Close</button></div>
      </form>}
      <div className="table-wrap mt"><table>
        <thead><tr><th>Item</th><th>Grade</th><th>Pieces</th><th>Weight</th>{money && <th>Value of one</th>}{money && <th>Stock value</th>}{role === "manager" && <th></th>}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.itemId + r.gradeId}><td><strong>{r.itemName}</strong><div className="muted">{r.itemCode}</div></td>
            <td><Badge tone={r.isRejection ? "amber" : "green"}>{r.gradeName}</Badge></td><td>{n(r.qty)}</td><td>{n(r.weightKg)} kg</td>
            {money && <td>{inr(r.qty ? r.value / r.qty : 0)}</td>}{money && <td>{inr(r.value)}</td>}
            {role === "manager" && <td><button className="btn btn-ghost btn-sm" onClick={() => { setKey(`${r.itemId}|${r.gradeId}`); setF({ qty: "", to: "", reason: "" }); setNote(null); }}>Move bad pieces</button></td>}</tr>))}
          {!rows.length && <tr><td colSpan={7} className="muted">No graded stock yet.</td></tr>}</tbody>
      </table></div>
    </section>);
}

/** Ek baar set karne wali cheezein: rate, packing, grade. Sirf Manager. */
export function GradeSetup() {
  const [view, setView] = useState<"rates" | "packing" | "grades">("rates");
  return (
    <section className="card">
      <div className="flex" role="group" aria-label="Setting">{([["rates", "Rates"], ["packing", "Packing"], ["grades", "Grades"]] as const).map(([k, label]) => (
        <button key={k} type="button" className={`btn btn-sm ${view === k ? "" : "btn-ghost"}`} aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>))}</div>
      {view === "rates" ? <Rates /> : view === "packing" ? <Packing /> : <Grades />}
    </section>);
}
function Rates() {
  const { db, act, saving, user } = useStore();
  const [note, setNote] = useState<Note>(null);
  const { f, setF, set } = useForm({ itemId: "", gradeId: "", customerId: "", rate: "" });
  const items = db.items.filter((i) => !i.deleted && !i.forgingKind && (i.category === "Finished Good" || i.category === "Semi-Finished"));
  const name = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "-", grades = (db.grades ?? []).filter((g) => !g.deleted);
  const noRate = gradeStockSummary(db).filter((r) => r.isRejection && r.qty > 0 && !itemGradeRate(db, r.itemId, r.gradeId));
  return (<>
    <h2 className="mt">Sale rate by item and grade</h2>
    <p className="muted">Every item has its own rate for each grade. Second quality stock is valued at this rate, never above its cost. Without a rate it is valued as scrap.</p>
    {noRate.length > 0 && <div className="alert alert-info">No rate yet: <span data-no-translate>{noRate.map((r) => `${r.itemName} (${r.gradeCode})`).join(", ")}</span></div>}
    <NoteBox note={note} />
    <form noValidate onSubmit={(e) => { e.preventDefault();
      const r = act((d) => { if (!f.gradeId) return "Choose the grade."; const x = setCustomerGradeRate(d, { ...f, rate: +f.rate, createdBy: user?.username }); if ("error" in x) return x.error; });
      setNote({ bad: !!r, text: r ?? "Rate saved." }); if (!r) setF({ ...f, rate: "" }); }}>
      <div className="form-grid">
        <Field label="Item"><select value={f.itemId} onChange={set("itemId")}><option value="">Select</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Grade"><select value={f.gradeId} onChange={set("gradeId")}><option value="">Select</option>{grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
        <Field label="Customer"><select value={f.customerId} onChange={set("customerId")}><option value="">All customers</option>{db.customers.filter((c) => !c.deleted).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {number("Rate for one piece (₹, before GST)", f.rate, set("rate"))}
      </div>
      <button className="btn" disabled={saving}>Save rate</button></form>
    <div className="table-wrap mt"><table>
      <thead><tr><th>Item</th><th>Grade</th><th>Customer</th><th>Rate</th></tr></thead>
      <tbody>{opsOf(db, "CustomerGradeRate").map((o) => (
        <tr key={o.id}><td>{name(o.itemId)}</td><td>{gradeLabel(db, o.gradeId)}</td><td data-no-translate>{db.customers.find((c) => c.id === o.customerId)?.name ?? "All customers"}</td><td>{inr(o.rate)}</td></tr>))}
        {!opsOf(db, "CustomerGradeRate").length && <tr><td colSpan={4} className="muted">No rate yet.</td></tr>}</tbody></table></div>
  </>);
}
function Packing() {
  const { db, act, saving } = useStore();
  const [note, setNote] = useState<Note>(null);
  const { f, setF, set } = useForm({ itemId: "", packingItemId: "", per: "", rate: "" });
  const items = db.items.filter((i) => !i.deleted && !i.forgingKind && (i.category === "Finished Good" || i.category === "Semi-Finished"));
  const boxes = db.items.filter((i) => !i.deleted && i.forgingKind === "Packing"), name = (id: string) => db.items.find((i) => i.id === id)?.name ?? "-";
  return (<>
    <h2 className="mt">Pieces in one box</h2>
    <p className="muted">Boxes go out of stock one time: at the Packing stage of the job card, or at dispatch for loose pieces.</p>
    <NoteBox note={note} />
    <form noValidate onSubmit={(e) => { e.preventDefault();
      const r = act((d) => {
        if (!f.itemId || !f.packingItemId) return "Choose the item and the box.";
        if (!(+f.per > 0)) return "Enter pieces in one box.";
        d.packingRules = d.packingRules ?? [];
        for (const x of d.packingRules) if (x.itemId === f.itemId) x.active = false;
        d.packingRules.push({ id: "pack-" + Math.random().toString(36).slice(2, 10), itemId: f.itemId, packingItemId: f.packingItemId, piecesPerPack: +f.per,
          ratePerPack: +f.rate || (d.items.find((i) => i.id === f.packingItemId)?.rate ?? 0), active: true });
      });
      setNote({ bad: !!r, text: r ?? "Packing saved." }); if (!r) setF({ itemId: "", packingItemId: "", per: "", rate: "" }); }}>
      <div className="form-grid">
        <Field label="Item"><select value={f.itemId} onChange={set("itemId")}><option value="">Select</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Box"><select value={f.packingItemId} onChange={set("packingItemId")}><option value="">Select</option>{boxes.map((i) => <option key={i.id} value={i.id}>{i.name}, {itemStockOf(db, i.id)} in store</option>)}</select></Field>
        {number("Pieces in one box", f.per, set("per"))}{number("Box rate (₹, blank = item rate)", f.rate, set("rate"))}
      </div>
      <button className="btn" disabled={saving}>Save packing</button></form>
    <div className="table-wrap mt"><table>
      <thead><tr><th>Item</th><th>Box</th><th>Pieces in one box</th><th>Box rate</th></tr></thead>
      <tbody>{(db.packingRules ?? []).filter((r) => r.active).map((r) => <tr key={r.id}><td>{name(r.itemId)}</td><td>{name(r.packingItemId)}</td><td>{r.piecesPerPack}</td><td>{inr(r.ratePerPack)}</td></tr>)}</tbody></table></div>
  </>);
}
function Grades() {
  const { db, act, saving } = useStore();
  const [note, setNote] = useState<Note>(null);
  const { f, setF, set } = useForm({ code: "", name: "", kind: "second" });
  return (<>
    <h2 className="mt">Grades</h2>
    <p className="muted">Every job makes first quality. Second quality grades are for pieces that fail checking but can still be sold.</p>
    <NoteBox note={note} />
    <form noValidate onSubmit={(e) => { e.preventDefault();
      const r = act((d) => { const x = addGrade(d, f.code, f.name, 0, 0, f.kind === "second"); if ("error" in x) return x.error; });
      setNote({ bad: !!r, text: r ?? "Grade added." }); if (!r) setF({ code: "", name: "", kind: "second" }); }}>
      <div className="form-grid">
        <Field label="Short code"><input value={f.code} onChange={set("code")} maxLength={4} /></Field><Field label="Name"><input value={f.name} onChange={set("name")} /></Field>
        <Field label="Type"><select value={f.kind} onChange={set("kind")}><option value="second">Second quality</option><option value="first">First quality</option></select></Field></div>
      <button className="btn" disabled={saving}>Add grade</button></form>
    <div className="table-wrap mt"><table><thead><tr><th>Code</th><th>Name</th><th>Type</th></tr></thead>
      <tbody>{(db.grades ?? []).filter((g) => !g.deleted).map((g) => <tr key={g.id}><td>{g.code}</td><td>{g.name}</td><td>{g.isRejection ? "Second quality" : "First quality"}</td></tr>)}</tbody></table></div>
  </>);
}

/** Bill galat grade ka ban gaya: credit ya debit note usi bill ke number par. */
export function BillCorrection() {
  const { db, act, saving, user } = useStore();
  const [note, setNote] = useState<Note>(null);
  const { f, setF, set } = useForm({ key: "", to: "", qty: "", rate: "", reason: "" });
  const lines = db.dispatches.filter((d) => d.invoiced).flatMap((d) => d.lines.filter((l) => l.gradeId).map((l, i) => ({ key: `${d.id}|${i}`, d, l })));
  const pick = lines.find((x) => x.key === f.key), name = (id?: string) => db.items.find((i) => i.id === id)?.name ?? "-";
  const rate = f.rate || (pick && f.to ? String(agreedRate(db, pick.d.customerId, pick.l.itemId, f.to) || "") : "");
  const diff = pick && +f.qty > 0 && +rate > 0 ? +f.qty * (+rate - (pick.l.rate ?? 0)) : 0;
  const save = () => {
    const e = act((d) => {
      if (!pick) return "Choose the invoice.";
      const r = correctBillGrade(d, { dispatchId: pick.d.id, itemId: pick.l.itemId, fromGradeId: pick.l.gradeId!, toGradeId: f.to, qty: +f.qty, rate: +rate || undefined, reason: f.reason, correctedBy: user?.username ?? "Manager" });
      if ("error" in r) return r.error;
    });
    setNote({ bad: !!e, text: e ?? (diff ? `${diff < 0 ? "Credit" : "Debit"} note made as a draft. Approve it in Vouchers.` : "Grade corrected. The rate is the same, so no note is needed.") });
    if (!e) setF({ key: "", to: "", qty: "", rate: "", reason: "" });
  };
  return (
    <section className="card">
      <h2>Invoice made for the wrong grade</h2>
      <p className="muted">The old invoice stays as it is. A credit or debit note is made against it, and the grade stock is corrected.</p>
      <NoteBox note={note} />
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="form-grid">
          <Field label="Invoice"><select value={f.key} onChange={(e) => setF({ key: e.target.value, to: "", qty: String(lines.find((x) => x.key === e.target.value)?.l.qty ?? ""), rate: "", reason: f.reason })}><option value="">Select</option>
            {lines.slice(0, 60).map((x) => <option key={x.key} value={x.key}>{x.d.invoiceNumber}, {name(x.l.itemId)}, {gradeLabel(db, x.l.gradeId)}, {n(x.l.qty)} pieces</option>)}</select></Field>
          <Field label="Grade that really went"><select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value, rate: "" })}><option value="">Select</option>
            {(db.grades ?? []).filter((g) => !g.deleted && g.id !== pick?.l.gradeId).map((g) => <option key={g.id} value={g.id}>{g.name}{pick ? `, ${n(gradeStockOf(db, pick.l.itemId, g.id).qty)} in stock` : ""}</option>)}</select></Field>
          {number("Pieces", f.qty, set("qty"))}{number("Correct rate (₹, before GST)", rate, set("rate"))}
          <Field label="Reason"><input value={f.reason} onChange={set("reason")} /></Field></div>
        {diff !== 0 && <p>{diff < 0 ? "Credit note to the customer" : "Debit note to the customer"}: <strong>{inr(Math.abs(diff))}</strong> plus GST</p>}
        <button className="btn" disabled={saving}>Make the correction</button></form>
      {(db.billCorrections ?? []).length > 0 && <div className="table-wrap mt"><table>
        <thead><tr><th>Correction</th><th>Item</th><th>Billed as</th><th>Really</th><th>Pieces</th><th>Difference</th><th>Note</th><th>Reason</th></tr></thead>
        <tbody>{db.billCorrections.map((c) => <tr key={c.id}><td>{c.number}<div className="muted">{fmtDate(c.date)}, {c.correctedBy}</div></td><td>{name(c.itemId)}</td><td>{gradeLabel(db, c.fromGradeId)}</td><td>{gradeLabel(db, c.toGradeId)}</td>
          <td>{n(c.qty)}</td><td>{inr(c.valueDifference)}</td><td>{db.vouchers?.find((v) => v.id === c.journalVoucherId)?.number ?? "-"}</td><td>{c.reason}</td></tr>)}</tbody></table></div>}
    </section>);
}

export function Gstr2b() {
  const { db, act } = useStore();
  const [note, setNote] = useState<Note>(null); const [period, setPeriod] = useState("");
  const match = useMemo(() => gstr2bMatch(db), [db]);
  const read = async (file: File) => {
    try {
      const name = file.name.toLowerCase();
      let lines;
      if (name.endsWith(".json")) lines = parseGstr2bJson(await file.text(), period || undefined);
      else if (/\.(csv|txt)$/.test(name)) lines = parseGstr2bCsv(await file.text(), period || undefined);
      else {
        const readXlsx = (await import("read-excel-file/browser")).default;
        const sheets = await readXlsx(file) as unknown as { data: unknown[][] }[];
        lines = parseGstr2bRows((sheets[0]?.data ?? sheets) as unknown[][], period || undefined);
      }
      if (!lines.length) { setNote({ bad: true, text: "No 2B lines found in the file. Use the Excel or JSON downloaded from the GST portal." }); return; }
      const e = act((d) => { importGstr2b(d, lines); });
      setNote({ bad: !!e, text: e ?? `${lines.length} lines added. The match is below.` });
    } catch { setNote({ bad: true, text: "The file could not be read. Use Excel (.xlsx), CSV or JSON from the GST portal." }); }
  };
  return (
    <section className="card">
      <h2>Match purchase bills with GSTR-2B</h2>
      <p className="muted">Download the 2B file from the GST portal and add it here. Bills are matched by GSTIN, invoice number and amount.</p>
      <NoteBox note={note} />
      <div className="form-grid">
        <Field label="Month"><input value={period} placeholder="Dec-2026" onChange={(e) => setPeriod(e.target.value)} /></Field>
        <Field label="2B file (Excel, CSV or JSON)"><input type="file" accept=".xlsx,.csv,.json,.txt" onChange={(e) => { const file = e.target.files?.[0]; if (file) read(file); e.target.value = ""; }} /></Field></div>
      <dl className="job-facts">{([["Matched", match.matched], ["Amount is different", match.mismatch], ["Only in 2B", match.onlyIn2b], ["Only in our books", match.onlyInBook],
        ["Input credit in 2B", inr(match.inputCredit2b)], ["Input credit in our books", inr(match.inputCreditBook)]] as [string, string | number][]).map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      <div className="table-wrap mt"><table>
        <thead><tr><th>Status</th><th>Supplier</th><th>Invoice</th><th>2B amount</th><th>Our amount</th><th>Difference</th><th>Voucher</th></tr></thead>
        <tbody>{match.rows.map((r, i) => <tr key={i}><td><Badge tone={r.status === "Matched" ? "green" : "red"}>{r.status}</Badge></td><td>{r.supplierName}<div className="muted">{r.supplierGstin}</div></td>
          <td>{r.invoiceNumber}</td><td>{inr(r.twoBTotal)}</td><td>{inr(r.bookTotal)}</td><td>{inr(r.difference)}</td><td>{r.voucherNumber ?? "-"}</td></tr>)}
          {!match.rows.length && <tr><td colSpan={7} className="muted">No 2B file added yet.</td></tr>}</tbody></table></div>
    </section>);
}
