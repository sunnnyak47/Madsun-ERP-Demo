"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore, uid, nextNumber, addLedger, stockOf } from "@/lib/store";
import { challanPending } from "@/lib/phase2";
import { fmtDate, inr, todayISO } from "@/lib/types";
import { Badge, Field, statusTone } from "@/components/ui";
import PhotoAttach from "@/components/PhotoAttach";
import { useFilterParam, scrollToId } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";
import { jobWorkerAgeing } from "@/lib/owner-control";

export default function Challans() {
  const { db, act, role, saving } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useFilterParam();
  useEffect(() => { if (filter === "returnable-pending") scrollToId("challan-list"); }, [filter]);
  const item = (id: string) => db.items.find((i) => i.id === id);
  const supplier = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? "-";
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const today = todayISO();

  /* New challan */
  const [firmId, setFirmId] = useState("");
  const [f, setF] = useState({
    kind: "Returnable", purpose: "Job Work", partyName: "", partyType: "Job Worker",
    expectedReturnDate: todayISO(), itemId: "", qty: "", returnItemId: "",
    partyPhone: "", allowedLossPct: "1",
  });
  const createChallan = () => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot create delivery challans.";
    const it = d.items.find((i) => i.id === f.itemId);
    if (!it || +f.qty <= 0) return "Select item and quantity going out.";
    if (!f.partyName.trim()) return "Party / job worker name is compulsory.";
    if (f.kind === "Returnable" && !f.expectedReturnDate) return "Expected return date is compulsory for returnable challan.";
    if (stockOf(d, it.id) < +f.qty)
      return `Not enough stock of ${it.name}: available ${stockOf(d, it.id)} ${it.unit}. Challan blocked.`;
    const number = nextNumber(d, "DC");
    addLedger(d, it.id, number, "Delivery Challan", 0, +f.qty,
      `${f.purpose} — ${f.partyName} (${f.kind})`);
    const challan = {
      id: uid(), number, date: todayISO(),
      kind: f.kind as "Returnable" | "Non-Returnable",
      purpose: f.purpose as never, partyName: f.partyName.trim(),
      partyType: f.partyType as never,
      partyPhone: f.partyPhone.trim() || undefined,
      expectedReturnDate: f.kind === "Returnable" ? f.expectedReturnDate : "",
      lines: [{ itemId: it.id, qty: +f.qty, returnedQty: 0, scrappedQty: 0,
        returnItemId: f.returnItemId || undefined,
        allowedLossPct: f.kind === "Returnable" ? (+f.allowedLossPct || 0) : undefined }],
      status: (f.kind === "Returnable" ? "Open" : "Closed") as "Open" | "Closed",
    };
    stampFirm(d, challan, firmId || undefined);
    d.challans.unshift(challan);
  }), f.kind === "Returnable"
    ? "Returnable challan created — stock now shows as lying with the party until it comes back."
    : "Non-returnable challan created — stock reduced permanently.");

  /* Challan return */
  const openChallans = db.challans.filter((c) => c.kind === "Returnable" && c.status !== "Closed");
  const [r, setR] = useState({ challanId: "", accepted: "", scrapped: "", note: "" });
  const rChallan = db.challans.find((c) => c.id === (r.challanId || openChallans[0]?.id));
  const createReturn = () => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot record challan returns.";
    const c = d.challans.find((x) => x.id === rChallan?.id);
    if (!c) return "Select an open returnable challan.";
    const line = c.lines[0];
    const accepted = +r.accepted || 0, scrapped = +r.scrapped || 0;
    if (accepted + scrapped <= 0) return "Enter accepted and/or scrapped quantity after quality check.";
    const pending = line.qty - line.returnedQty - line.scrappedQty;
    if (accepted + scrapped > pending)
      return `Only ${pending} ${item(line.itemId)?.unit} is pending on ${c.number}. Return cannot be more than sent.`;
    const number = nextNumber(d, "DCR");
    const backItemId = line.returnItemId || line.itemId;
    if (accepted > 0)
      addLedger(d, backItemId, number, "Challan Return", accepted, 0,
        `Back from ${c.partyName} against ${c.number}${line.returnItemId ? " (machined item)" : ""}`);
    // Failed pieces are written off as scrap: they do not come back to stock.
    line.returnedQty += accepted;
    line.scrappedQty += scrapped;
    d.challanReturns.unshift({
      id: uid(), number, date: todayISO(), challanId: c.id,
      lines: [{ itemId: line.itemId, acceptedQty: accepted, scrappedQty: scrapped, returnItemId: line.returnItemId }],
      note: r.note || undefined,
    });
    c.status = challanPending(c) <= 0 ? "Closed" : "Partially Returned";
  }), "Return recorded after QC — accepted qty added to stock, failed pieces written off as scrap.");

  /* Purchase return against GRN */
  const [pr, setPr] = useState({ grnId: "", itemId: "", qty: "", reason: "" });
  const prGrn = db.grns.find((g) => g.id === (pr.grnId || db.grns[0]?.id));
  const createPurchaseReturn = () => done(act((d) => {
    const g = d.grns.find((x) => x.id === prGrn?.id);
    if (!g) return "Select the GRN against which material is being returned.";
    const it = d.items.find((i) => i.id === (pr.itemId || g.lines[0]?.itemId));
    if (!it || +pr.qty <= 0) return "Select item and quantity.";
    const accepted = g.lines.filter((l) => l.itemId === it.id).reduce((s, l) => s + l.acceptedQty, 0);
    const already = d.purchaseReturns.filter((x) => x.grnId === g.id)
      .flatMap((x) => x.lines).filter((l) => l.itemId === it.id).reduce((s, l) => s + l.qty, 0);
    if (already + +pr.qty > accepted)
      return `${g.number} accepted only ${accepted} ${it.unit} of ${it.name}, already returned ${already}. Return blocked.`;
    if (stockOf(d, it.id) < +pr.qty)
      return `Not enough stock of ${it.name} to return. Available ${stockOf(d, it.id)} ${it.unit}.`;
    const po = d.pos.find((p) => p.id === g.poId);
    const number = nextNumber(d, "PRET");
    addLedger(d, it.id, number, "Purchase Return", 0, +pr.qty,
      `Returned to ${po ? supplier(po.supplierId) : "supplier"} against ${g.number} — ${pr.reason || "found faulty after GRN"}`);
    d.purchaseReturns.unshift({
      id: uid(), number, date: todayISO(), grnId: g.id, supplierId: po?.supplierId ?? "",
      lines: [{ itemId: it.id, qty: +pr.qty }], reason: pr.reason || "Found faulty after GRN",
      firmId: g.firmId, firmSnapshot: g.firmSnapshot,
    });
  }), "Purchase return saved — stock reduced. Send material on a delivery challan; Accounts raises the debit note. Replacement will come on a new GRN.");

  /* Stock lying with each party */
  const withParty = new Map<string, { party: string; itemId: string; qty: number; overdue: boolean }>();
  for (const c of openChallans) for (const l of c.lines) {
    const pending = l.qty - l.returnedQty - l.scrappedQty;
    if (pending <= 0) continue;
    const key = c.partyName + "|" + l.itemId;
    const cur = withParty.get(key) ?? { party: c.partyName, itemId: l.itemId, qty: 0, overdue: false };
    cur.qty += pending;
    if (c.expectedReturnDate && c.expectedReturnDate < today) cur.overdue = true;
    withParty.set(key, cur);
  }
  const pendingReturns = openChallans.filter((c) => challanPending(c) > 0);
  const overdue = pendingReturns.filter((c) => c.expectedReturnDate < today);
  const shownChallans = [...db.challans]
    .filter((c) => filter !== "returnable-pending" || (c.kind === "Returnable" && c.status !== "Closed"))
    .sort((a, b) => {
      const ao = a.kind === "Returnable" && a.status !== "Closed" && a.expectedReturnDate < today ? 0 : 1;
      const bo = b.kind === "Returnable" && b.status !== "Closed" && b.expectedReturnDate < today ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return (a.status === "Closed" ? 1 : 0) - (b.status === "Closed" ? 1 : 0);
    });

  return (
    <>
      <h1>Delivery Challans &amp; Job Work</h1>
      <p className="sub">Goods going out without a sale — job work, repair, demo, return to supplier.
        Returnable challan stock is not lost: it shows as lying with the job worker / party until it comes back.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {filter === "returnable-pending" && <FilterBanner title="Returnable Challans Pending (overdue first)" count={shownChallans.length} onClear={() => setFilter("")} />}
      {overdue.length > 0 && <div className="alert alert-error">
        {overdue.length} returnable challan(s) OVERDUE: {overdue.map((c) => `${c.number} (${c.partyName}, expected ${fmtDate(c.expectedReturnDate)})`).join(" · ")}
      </div>}
      {(() => { const bahar = jobWorkerAgeing(db); return bahar.rows.length > 0 && (
        <div className="alert alert-info">
          <strong>Money stuck outside:</strong>{" "}
          {role !== "store_keeper"
            ? <>{inr(Math.round(bahar.totalValue))} of material is lying with job workers
              {bahar.overdueCount > 0 && <> — {inr(Math.round(bahar.overdueValue))} overdue</>}</>
            : <>{bahar.rows.length} challans outside, {bahar.overdueCount} overdue</>}
          {" "}<Link href="/control#bahar">View ageing + WhatsApp reminder →</Link>
        </div>); })()}

      <div className="grid grid-2">
        <section className="card">
          <h2>1. New Delivery Challan (material going out)</h2>
          <div className="form-grid">
            <FirmSelect value={firmId} onChange={setFirmId} label="Company / Firm (challan will be issued from this company)" />
            <Field label="Challan Type"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option>Returnable</option><option>Non-Returnable</option></select></Field>
            <Field label="Purpose"><select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
              {["Job Work", "Repair", "Demo", "Return to Supplier", "Other"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Party / Job Worker Name *"><input value={f.partyName} onChange={(e) => setF({ ...f, partyName: e.target.value })} /></Field>
            <Field label="Party Type"><select value={f.partyType} onChange={(e) => setF({ ...f, partyType: e.target.value })}>
              {["Job Worker", "Supplier", "Customer", "Other"].map((x) => <option key={x}>{x}</option>)}</select></Field>
            <Field label="Item Going Out"><select value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {db.items.map((i) => <option key={i.id} value={i.id}>{i.name} (stock {stockOf(db, i.id)} {i.unit})</option>)}</select></Field>
            <Field label="Quantity"><input type="number" inputMode="decimal" min="0" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
            {f.kind === "Returnable" && <>
              <Field label="Expected Return Date *"><input type="date" value={f.expectedReturnDate}
                onChange={(e) => setF({ ...f, expectedReturnDate: e.target.value })} /></Field>
              <Field label="Party WhatsApp Number (for reminders)"><input value={f.partyPhone}
                onChange={(e) => setF({ ...f, partyPhone: e.target.value })} placeholder="98XXXXXXXX" /></Field>
              <Field label="Allowed Loss % (scrap above this = red flag)"><input type="number" inputMode="decimal" min="0" step="0.1" value={f.allowedLossPct}
                onChange={(e) => setF({ ...f, allowedLossPct: e.target.value })} /></Field>
              <Field label="Item Received Back (if different — machined item)"><select value={f.returnItemId}
                onChange={(e) => setF({ ...f, returnItemId: e.target.value })}>
                <option value="">Same item comes back</option>
                {db.items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.category})</option>)}</select></Field>
            </>}
          </div>
          <button className="btn" disabled={saving} onClick={createChallan}>{saving ? "Please wait…" : "Create Challan"}</button>
        </section>

        <section className="card" id="challan-return">
          <h2>2. Material Received Back (against challan, after QC)</h2>
          {openChallans.length === 0 ? <p className="muted">No open returnable challan.</p> : (<>
            <div className="form-grid">
              <Field label="Returnable Challan"><select value={r.challanId} onChange={(e) => setR({ ...r, challanId: e.target.value })}>
                <option value="">Select challan…</option>
                {openChallans.map((c) => <option key={c.id} value={c.id}>
                  {c.number} — {c.partyName}: {c.lines.map((l) => `${item(l.itemId)?.name} pending ${l.qty - l.returnedQty - l.scrappedQty}`).join(", ")}
                </option>)}</select></Field>
              <Field label="Accepted Qty (QC passed)"><input type="number" inputMode="decimal" min="0" value={r.accepted}
                onChange={(e) => setR({ ...r, accepted: e.target.value })} /></Field>
              <Field label="Failed Qty (scrap write-off)"><input type="number" inputMode="decimal" min="0" value={r.scrapped}
                onChange={(e) => setR({ ...r, scrapped: e.target.value })} /></Field>
              <Field label="Note"><input value={r.note} onChange={(e) => setR({ ...r, note: e.target.value })} /></Field>
            </div>
            {rChallan?.lines[0]?.returnItemId &&
              <p className="muted">Accepted qty will be added as <strong>{item(rChallan.lines[0].returnItemId)?.name}</strong> (machined item), raw item will not come back.</p>}
            <button className="btn" disabled={saving} onClick={createReturn}>{saving ? "Please wait…" : "Record Return"}</button>
          </>)}
          <h2 className="mt">Stock lying with job workers / parties</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Party</th><th>Item</th><th>Qty With Party</th><th></th></tr></thead>
            <tbody>{[...withParty.values()].map((x, i) => (
              <tr key={i} className={x.overdue ? "row-low" : ""}><td><strong>{x.party}</strong></td>
                <td>{item(x.itemId)?.name}</td><td>{x.qty} {item(x.itemId)?.unit}</td>
                <td>{x.overdue && <span className="stock-low">OVERDUE</span>}</td></tr>))}
            </tbody></table></div>
          {withParty.size === 0 && <p className="muted">Nothing lying outside right now.</p>}
        </section>

        <section className="card">
          <h2>3. Purchase Return (faulty after GRN, against original GRN)</h2>
          <div className="form-grid">
            <Field label="Original GRN"><select value={pr.grnId} onChange={(e) => setPr({ ...pr, grnId: e.target.value, itemId: "" })}>
              <option value="">Select GRN…</option>
              {db.grns.map((g) => <option key={g.id} value={g.id}>{g.number} — {fmtDate(g.date)}</option>)}</select></Field>
            <Field label="Item"><select value={pr.itemId} onChange={(e) => setPr({ ...pr, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {(prGrn?.lines ?? []).map((l) => <option key={l.itemId} value={l.itemId}>
                {item(l.itemId)?.name} (GRN accepted {l.acceptedQty})</option>)}</select></Field>
            <Field label="Return Quantity"><input type="number" inputMode="decimal" min="0" value={pr.qty} onChange={(e) => setPr({ ...pr, qty: e.target.value })} /></Field>
            <Field label="Reason"><input value={pr.reason} onChange={(e) => setPr({ ...pr, reason: e.target.value })} /></Field>
          </div>
          <button className="btn" disabled={saving} onClick={createPurchaseReturn}>{saving ? "Please wait…" : "Save Purchase Return"}</button>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Return</th><th>GRN / Supplier</th><th>Item / Qty</th><th>Reason</th></tr></thead>
            <tbody>{db.purchaseReturns.map((x) => (
              <tr key={x.id}><td><strong>{x.number}</strong><div className="muted">{fmtDate(x.date)}</div></td>
                <td>{db.grns.find((g) => g.id === x.grnId)?.number} · {supplier(x.supplierId)}</td>
                <td>{x.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", ")}</td>
                <td>{x.reason}<div className="muted">{x.challanId
                  ? `Challan ${db.challans.find((c) => c.id === x.challanId)?.number}` : "Return challan pending"} · {x.debitNoteNumber
                  ? `Debit Note ${x.debitNoteNumber}${x.debitNoteAmount ? " · " + inr(x.debitNoteAmount) : ""}` : "Debit note pending"}</div>
                  <span className="flex">
                  {!x.challanId && <button className="btn btn-sm" onClick={() => done(act((d) => {
                    const ret = d.purchaseReturns.find((y) => y.id === x.id); if (!ret) return "Not found.";
                    const cid = uid();
                    d.challans.unshift({ id: cid, number: nextNumber(d, "DC"), date: todayISO(), kind: "Non-Returnable", purpose: "Return to Supplier",
                      partyName: supplier(ret.supplierId), partyType: "Supplier", expectedReturnDate: "",
                      lines: ret.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, returnedQty: 0, scrappedQty: 0 })),
                      status: "Closed", purchaseReturnId: ret.id });
                    ret.challanId = cid;
                  }), "Return challan created (stock already reduced — no double deduction).")}>Create Challan</button>}
                  {!x.debitNoteNumber && <button className="btn btn-sm btn-ghost" onClick={() => {
                    const num = window.prompt("Debit note number (from Accounts):"); if (!num) return;
                    const amt = window.prompt("Debit note amount (₹):", "0");
                    done(act((d) => { const ret = d.purchaseReturns.find((y) => y.id === x.id); if (!ret) return "Not found.";
                      ret.debitNoteNumber = num; ret.debitNoteDate = todayISO(); ret.debitNoteAmount = +(amt || 0); }),
                      "Debit note recorded.");
                  }}>Record Debit Note</button>}</span></td></tr>))}
            </tbody></table></div>
          {db.purchaseReturns.length === 0 && <p className="muted">No purchase return yet.</p>}
        </section>

        <section className="card" id="challan-list">
          <h2>{filter === "returnable-pending" ? `Returnable challans pending (${shownChallans.length}) — overdue first` : "All challans — pending returnable first"}</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Challan</th><th>Party / Purpose</th><th>Item (sent / back / scrap)</th><th>Expected Return</th><th>Status</th></tr></thead>
            <tbody>{shownChallans.map((c) => (
              <tr key={c.id} className={c.kind === "Returnable" && c.status !== "Closed" && c.expectedReturnDate < today ? "row-low" : ""}>
                <td><Link href={`/print/challan/${c.id}`}><strong>{c.number}</strong></Link>
                  <div className="muted">{fmtDate(c.date)} · {c.kind}{c.createdBy ? ` · @${c.createdBy}` : ""}</div></td>
                <td>{c.partyName}<div className="muted">{c.purpose} · {c.partyType}</div></td>
                <td>{c.lines.map((l) => `${item(l.itemId)?.name}: ${l.qty} / ${l.returnedQty} / ${l.scrappedQty}`).join(" · ")}</td>
                <td>{c.expectedReturnDate ? fmtDate(c.expectedReturnDate) : "-"}
                  {c.kind === "Returnable" && c.status !== "Closed" && c.expectedReturnDate < today &&
                    <div className="stock-low">OVERDUE</div>}</td>
                <td><Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  {c.kind === "Returnable" && c.status !== "Closed" && role !== "purchase" &&
                    <div style={{ marginTop: 6 }}><button className="btn btn-sm" onClick={() => { setR({ ...r, challanId: c.id }); scrollToId("challan-return"); setMsg(`${c.number} selected — enter the accepted/scrapped quantity in Material Received Back above.`); }}>Receive Back</button></div>}
                  <div style={{ marginTop: 6 }}><PhotoAttach docType="challan" docId={c.id} label="Challan/return photo" /></div>
                  {c.purpose === "Job Work" && <div className="muted">{c.machiningBillReceived
                    ? `Machining bill ${c.machiningBillNumber} · ${inr(c.machiningBillAmount ?? 0)}`
                    : <span className="stock-low">Machining bill pending</span>}
                    {!c.machiningBillReceived && <button className="btn btn-sm btn-ghost" onClick={() => {
                      const num = window.prompt("Machining bill number:"); if (!num) return;
                      const amt = window.prompt("Bill amount (₹):", "0");
                      done(act((d) => { const ch = d.challans.find((y) => y.id === c.id); if (!ch) return "Not found.";
                        ch.machiningBillNumber = num; ch.machiningBillAmount = +(amt || 0);
                        ch.machiningBillDate = todayISO(); ch.machiningBillReceived = true; }),
                        "Machining bill recorded against challan.");
                    }}>Record Bill</button>}</div>}
                  {c.rejectionId && <div className="muted">Rejection return: {db.rejections.find((r) => r.id === c.rejectionId)?.number}</div>}
                </td></tr>))}
            </tbody></table></div>
          {shownChallans.length === 0 && <p className="muted mt">{filter === "returnable-pending" ? "No returnable challan is pending — all material has come back." : "No challan yet. Create the first challan above."}</p>}
        </section>
      </div>
    </>
  );
}
