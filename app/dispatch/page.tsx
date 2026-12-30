"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore, uid, nextNumber, addLedger, stockOf } from "@/lib/store";
import { fmtDate, inr, todayISO } from "@/lib/types";
import {
  applyDispatchToOrder, dispatchValue, ewayCsvRows, ewayDataForDispatch,
  ewayNeeded, ewayPortalJson, isOpenOrder,
} from "@/lib/sales";
import { downloadCSV, downloadXLSX } from "@/lib/xlsx";
import { Badge, Field } from "@/components/ui";
import PhotoAttach from "@/components/PhotoAttach";
import { useFilterParam, useQueryParam, scrollToId } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";
import FirmSelect from "@/components/FirmSelect";
import InvoicePanel from "@/components/InvoicePanel";
import { agreedRate, orderLineFor } from "@/lib/billing";
import { stampFirm } from "@/lib/firms";
import { holdProblem } from "@/lib/lot-hold";
import { dataOf, jobCards } from "@/lib/job-card";
import { applyPacking, gradeLabel, gradeStockOf } from "@/lib/forging";

export default function DispatchPage() {
  const { db, act, role, saving } = useStore();
  const isManager = role === "manager";
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useFilterParam();
  const presetSerial = useQueryParam("serial");
  useEffect(() => {
    if (presetSerial) { setSerials((cur) => cur.includes(presetSerial) ? cur : [presetSerial]); scrollToId("dispatch-form"); }
  }, [presetSerial]);
  useEffect(() => { if (filter === "not-invoiced") scrollToId("dispatch-list"); }, [filter]);
  const item = (id: string) => db.items.find((i) => i.id === id);
  const customer = (id: string) => db.customers.find((c) => c.id === id)?.name ?? "-";
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };

  /* Dispatch */
  const [f, setF] = useState({ customerId: "", orderNumber: "", transporter: "", lrNumber: "", vehicle: "", firmId: "",
    salesOrderId: "", ewayDistanceKm: "", transporterId: "" });
  const [serials, setSerials] = useState<string[]>([]);
  const [spare, setSpare] = useState({ itemId: "", qty: "", gradeId: "" });
  const inStockUnits = db.finishedUnits.filter((u) => u.status === "In Stock");
  const toggleSerial = (s: string) =>
    setSerials(serials.includes(s) ? serials.filter((x) => x !== s) : [...serials, s]);

  /* Bina order ka rate: item ke hisaab se, grade ka tay rate pehle se bhara. */
  const [rates, setRates] = useState<Record<string, string>>({});
  const order = (db.salesOrders ?? []).find((o) => o.id === f.salesOrderId);
  const suggested = (itemId: string, gradeId?: string) => agreedRate(db, f.customerId, itemId, gradeId) || "";
  const rateFor = (itemId: string, gradeId?: string) => +(rates[itemId] ?? suggested(itemId, gradeId)) || 0;
  const picked = [
    ...new Set(serials.map((s) => db.finishedUnits.find((u) => u.serial === s)?.itemId ?? "")),
  ].filter(Boolean).map((itemId) => ({ itemId, gradeId: undefined as string | undefined }));
  if (spare.itemId && !picked.some((p) => p.itemId === spare.itemId))
    picked.push({ itemId: spare.itemId, gradeId: spare.gradeId || undefined });
  const needRate = picked.filter((p) => !orderLineFor(order, p));

  const createDispatch = () => {
    const e = act((d) => {
    if (!isManager) return "Only the Manager creates dispatch notes (the Manager selects the customer).";
    const cust = d.customers.find((c) => c.id === f.customerId);
    if (!cust) return "Select the customer.";
    const order = f.salesOrderId
      ? (d.salesOrders ?? []).find((o) => o.id === f.salesOrderId) : undefined;
    if (f.salesOrderId && !order) return "Sales order not found — reload the page.";
    if (order && order.customerId !== cust.id)
      return `${order.number} belongs to another customer — match the customer.`;
    if (!f.orderNumber.trim()) return "Customer order number is compulsory on the dispatch note.";
    if ((!f.transporter.trim() || !f.lrNumber.trim() || !f.vehicle.trim()) &&
        !window.confirm("Transporter / LR / vehicle is blank. These details should be on the dispatch note — dispatch anyway?"))
      return "Dispatch cancelled — enter the transporter details.";
    if (!serials.length && !(spare.itemId && +spare.qty > 0))
      return "Select at least one machine serial, or add a spare item quantity.";
    const lines: { itemId: string; qty: number; serials: string[]; gradeId?: string; packingQty?: number; packingItemId?: string; weightKg?: number }[] = [];
    const byItem = new Map<string, string[]>();
    for (const s of serials) {
      const u = d.finishedUnits.find((x) => x.serial === s);
      if (!u || u.status !== "In Stock") return `Serial ${s} is not in finished-goods stock.`;
      byItem.set(u.itemId, [...(byItem.get(u.itemId) ?? []), s]);
    }
    for (const [itemId, ss] of byItem) {
      if (stockOf(d, itemId) < ss.length)
        return `Ledger stock of ${item(itemId)?.name} is less than the machines selected. Check opening stock serials.`;
      lines.push({ itemId, qty: ss.length, serials: ss });
    }
    if (spare.itemId && +spare.qty > 0) {
      const it = d.items.find((i) => i.id === spare.itemId);
      if (!it) return "Spare item not found.";
      if (stockOf(d, it.id) < +spare.qty)
        return `Not enough stock of ${it.name}: available ${stockOf(d, it.id)} ${it.unit}.`;
      // Forging grade chuna ho to usi grade stock se katega.
      if (spare.gradeId && gradeStockOf(d, it.id, spare.gradeId).qty < +spare.qty)
        return `${gradeLabel(d, spare.gradeId)} stock is insufficient: ${gradeStockOf(d, it.id, spare.gradeId).qty} available.`;
      const left = (spare.gradeId ? gradeStockOf(d, it.id, spare.gradeId).qty : stockOf(d, it.id)) - +spare.qty;
      const hold = holdProblem(d, it.id, spare.gradeId || undefined, left);
      if (hold) return hold;
      // Semi-finished sold as spare = treated as finished good for this sale.
      lines.push({ itemId: it.id, qty: +spare.qty, serials: [],
        gradeId: spare.gradeId || undefined,
        weightKg: it.weightPerPieceKg ? Math.round(+spare.qty * it.weightPerPieceKg * 1000) / 1000 : undefined });
    }
    const id = uid();
    const number = nextNumber(d, "DSP");
    // Packing bori counting + grade stock out — dispatch se interconnected.
    for (const line of lines) {
      const packing = applyPacking(d, line.itemId, line.qty, number);
      if ("error" in packing) return packing.error;
      line.packingQty = packing.bags || undefined;
      line.packingItemId = packing.packingItemId;
      if (line.gradeId) {
        d.gradeStock = d.gradeStock ?? [];
        d.gradeStock.push({
          id: uid(), date: todayISO(), itemId: line.itemId, gradeId: line.gradeId,
          docNumber: number, type: "Dispatch", qtyIn: 0, qtyOut: line.qty,
          weightInKg: 0, weightOutKg: line.weightKg ?? 0,
          valueRate: (d.grades ?? []).find((g) => g.id === line.gradeId)?.valueRate ?? 0,
          note: `${number} dispatch ${gradeLabel(d, line.gradeId)}`,
        });
      }
    }
    for (const line of lines)
      addLedger(d, line.itemId, number, "Dispatch", 0, line.qty,
        `${cust.name}${line.serials.length ? " · S/N " + line.serials.join(", ") : " · spare sale"}`);
    for (const s of serials) {
      const u = d.finishedUnits.find((x) => x.serial === s)!;
      u.status = "Dispatched"; u.customerId = cust.id; u.dispatchId = id; u.dispatchDate = todayISO();
    }
    // Rate order se; bina order ke Manager ka bhara hua. Andaaza nahi.
    const pricedLines = lines.map((l) => {
      const ordered = orderLineFor(order, l);
      return { ...l,
        rate: ordered?.rate ?? rateFor(l.itemId, l.gradeId),
        gstRate: ordered?.gstRate ?? d.items.find((i) => i.id === l.itemId)?.gstRate ?? 18 };
    });
    const noRate = pricedLines.find((l) => !(l.rate > 0));
    if (noRate) return `Enter the sale rate for ${item(noRate.itemId)?.name}.`;
    // Sales order se link: pending se zyada dispatch block, hisaab khud badhega.
    if (order) {
      const problem = applyDispatchToOrder(order, pricedLines);
      if (problem) return problem;
    }
    const dispatch = {
      id, number, date: todayISO(), customerId: cust.id,
      orderNumber: f.orderNumber || order?.customerOrderNumber || "-",
      transporter: f.transporter || "-",
      lrNumber: f.lrNumber || "-", vehicle: f.vehicle || "-",
      lines: pricedLines, invoiced: false,
      salesOrderId: order?.id,
      ewayDistanceKm: +f.ewayDistanceKm || undefined,
      transporterId: f.transporterId.trim() || undefined,
    };
    // Dispatch defaults to the machine/job's company; Manager may pick another.
    const unitFirm = serials.length
      ? d.finishedUnits.find((x) => x.serial === serials[0])?.firmId : undefined;
    stampFirm(d, dispatch, f.firmId || unitFirm);
    d.dispatches.unshift(dispatch);
    });
    done(e, "Dispatch note created — finished stock reduced. Now click Create Invoice in the list below.");
    if (e) return; // galti par form bhara rahe
    setSerials([]); setSpare({ itemId: "", qty: "", gradeId: "" }); setRates({});
    setF({ customerId: "", orderNumber: "", transporter: "", lrNumber: "", vehicle: "", firmId: "",
      salesOrderId: "", ewayDistanceKm: "", transporterId: "" });
  };

  /* Tax invoice + transport panel */
  const [panelId, setPanelId] = useState<string | null>(null);
  const openPanel = (id: string) => { setPanelId(id); setTimeout(() => scrollToId("invoice-panel"), 0); };

  /* E-way bill: data yahan taiyaar, generation NIC portal par.
     Full-auto (GSP API) custom hai — jhootha daava nahi. */
  const downloadText = (name: string, text: string, type: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  };
  const exportEwayJson = (id: string, number: string) => {
    const json = ewayPortalJson(db, id);
    const data = ewayDataForDispatch(db, id);
    if (!json || !data) {
      setMsg(null); setErr(`E-way file not created. ${data?.errors.join(" ") ?? "Dispatch not found."}`); return;
    }
    downloadText(`eway-${number}.json`, json, "application/json");
    setErr(null);
    setMsg(`E-way JSON downloaded — log in to ewaybillgst.gov.in and bulk-upload it; the bill will be generated there.` +
      (data.warnings.length ? ` Note: ${data.warnings.join(" ")}` : ""));
  };
  const exportEwayExcel = (id: string, number: string) => {
    const rows = ewayCsvRows(db, id);
    if (!rows) { setErr("E-way data could not be prepared."); return; }
    downloadXLSX(`eway-${number}.xlsx`, "E-way Bill", rows);
    setMsg("E-way Excel downloaded — for checking the figures. Use the JSON button for portal upload.");
  };
  const markEway = (id: string) => {
    const num = window.prompt("E-way bill number (generated on the portal):");
    if (!num?.trim()) return;
    if (!/^\d{12}$/.test(num.replace(/\s/g, ""))) { setMsg(null); setErr("An e-way bill number has 12 digits — check it and enter it again."); return; }
    const valid = window.prompt("Validity date (YYYY-MM-DD):", todayISO());
    if (!valid) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valid.trim())) { setMsg(null); setErr("Enter the validity date as YYYY-MM-DD."); return; }
    done(act((d) => {
      const dsp = d.dispatches.find((x) => x.id === id);
      if (!dsp) return "Dispatch not found.";
      dsp.ewayBillNumber = num.replace(/\s/g, ""); dsp.ewayValidTill = valid.trim();
    }), "E-way bill number saved. An alert will appear in Owner Control before the validity expires.");
  };

  /* Sales return */
  const [sr, setSr] = useState({ customerId: "", itemId: "", qty: "1", serial: "", reason: "" });
  const createSalesReturn = () => done(act((d) => {
    if (!isManager) return "Only the Manager records sales returns (the Manager selects the customer).";
    if (!d.customers.some((c) => c.id === sr.customerId)) return "Select the customer.";
    const it = d.items.find((i) => i.id === sr.itemId);
    if (!it || +sr.qty <= 0) return "Select item and quantity.";
    if (sr.serial.trim()) {
      const u0 = d.finishedUnits.find((x) => x.serial === sr.serial.trim().toUpperCase());
      if (!u0 || u0.status !== "Dispatched") return `Serial ${sr.serial} is not dispatched — a sales return is not possible.`;
      if (u0.customerId !== sr.customerId) return `Serial ${sr.serial} was dispatched to another customer.`;
      if (u0.itemId !== it.id) return `The item for serial ${sr.serial} does not match.`;
    }
    const number = nextNumber(d, "SRET");
    d.salesReturns.unshift({
      id: uid(), number, date: todayISO(), customerId: sr.customerId, itemId: it.id,
      qty: +sr.qty, serial: sr.serial.trim().toUpperCase() || undefined,
      reason: sr.reason || "Customer return", status: "Inspection",
      dispatchId: sr.serial.trim()
        ? d.dispatches.find((x) => x.lines.some((l) => l.serials.includes(sr.serial.trim().toUpperCase())))?.id
        : undefined,
      firmId: sr.serial.trim()
        ? d.dispatches.find((x) => x.lines.some((l) => l.serials.includes(sr.serial.trim().toUpperCase())))?.firmId
        : undefined,
      firmSnapshot: sr.serial.trim()
        ? d.dispatches.find((x) => x.lines.some((l) => l.serials.includes(sr.serial.trim().toUpperCase())))?.firmSnapshot
        : undefined,
    });
    if (sr.serial.trim()) {
      const u = d.finishedUnits.find((x) => x.serial === sr.serial.trim().toUpperCase());
      if (u) u.status = "Returned - Inspection";
    }
  }), "Sales return recorded — goods go to INSPECTION first, stock is not added yet.");

  const decideReturn = (id: string, decision: "To Stock" | "To Rework" | "Scrapped") =>
    done(act((d) => {
      if (role === "purchase") return "Purchase role cannot decide sales returns.";
      const r = d.salesReturns.find((x) => x.id === id);
      if (!r || r.status !== "Inspection") return "This return is not waiting for inspection.";
      r.status = decision;
      const u = r.serial ? d.finishedUnits.find((x) => x.serial === r.serial) : undefined;
      if (decision === "To Stock") {
        addLedger(d, r.itemId, r.number, "Sales Return", r.qty, 0, `Inspection passed — ${customer(r.customerId)}`);
        if (u) { u.status = "In Stock"; u.customerId = undefined; u.dispatchId = undefined; u.dispatchDate = undefined; }
      }
      if (decision === "To Rework" && u) u.status = "Rework";
    }), decision === "To Stock" ? "Inspection passed — stock added back."
      : decision === "To Rework" ? "Sent to rework — stock not added." : "Scrapped — stock not added.");

  const jobOf = (dsp: string) => jobCards(db).find((j) => dataOf(j).disp?.dsp === dsp)?.number;
  const notInvoiced = db.dispatches.filter((d) => !d.invoiced);
  const shownDispatches = filter === "not-invoiced" ? notInvoiced : db.dispatches;

  return (
    <>
      <h1>Dispatch &amp; Sales Return</h1>
      <p className="sub">The dispatch note is proof of sale. Create the GST tax invoice from the same row, then print it and download the e-way file. <b>The e-way bill is not generated here</b> — the file
        carries the invoice figures, and the bill is generated by uploading it on the NIC portal (ewaybillgst.gov.in). One-click fully automatic e-way bill generation is a custom feature.
        An e-way bill is mandatory for dispatches above ₹50,000.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {filter === "not-invoiced" && <FilterBanner title="Dispatched, Not Invoiced (pending dispatch)" count={shownDispatches.length} onClear={() => setFilter("")} />}
      {presetSerial && isManager && <div className="alert alert-info">Machine <strong>{presetSerial}</strong> is selected for dispatch — enter the customer and order number to create the dispatch note.</div>}
      {presetSerial && !isManager && <div className="alert alert-info">Machine <strong>{presetSerial}</strong> is ready for dispatch — the Manager will create the dispatch note.</div>}

      {!isManager && <div className="alert alert-info">Dispatch notes and sales returns are created by the <b>Manager</b>. You can view the dispatch list, attach photos and give sales-return inspection decisions.</div>}
      {isManager && <div className="grid grid-2">
        <section className="card" id="dispatch-form">
          <h2>New Dispatch Note</h2>
          <div className="form-grid">
            <Field label="Customer"><select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}>
              <option value="">Select customer…</option>
              {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <FirmSelect value={f.firmId || (serials.length ? db.finishedUnits.find((u) => u.serial === serials[0])?.firmId ?? "" : "")}
              onChange={(firmId) => setF({ ...f, firmId })} label="Dispatch Company / Firm (machine's company by default)" />
            <Field label="Sales Order (link)"><select value={f.salesOrderId} onChange={(e) => {
              const o = (db.salesOrders ?? []).find((x) => x.id === e.target.value);
              setF({ ...f, salesOrderId: e.target.value,
                customerId: o?.customerId ?? f.customerId,
                orderNumber: o?.customerOrderNumber ?? f.orderNumber });
            }}>
              <option value="">Dispatch without order…</option>
              {(db.salesOrders ?? []).filter(isOpenOrder).map((o) =>
                <option key={o.id} value={o.id}>{o.number} — {customer(o.customerId)} (delivery {fmtDate(o.deliveryDate)})</option>)}</select></Field>
            <Field label="Customer Order No. *"><input value={f.orderNumber} onChange={(e) => setF({ ...f, orderNumber: e.target.value })} /></Field>
            <Field label="E-way Distance (km)"><input type="number" inputMode="decimal" min="0" value={f.ewayDistanceKm} onChange={(e) => setF({ ...f, ewayDistanceKm: e.target.value })} placeholder="validity is calculated from this" /></Field>
            <Field label="Transporter ID (GSTIN)"><input value={f.transporterId} onChange={(e) => setF({ ...f, transporterId: e.target.value })} /></Field>
            <Field label="Transporter"><input value={f.transporter} onChange={(e) => setF({ ...f, transporter: e.target.value })} /></Field>
            <Field label="LR Number"><input value={f.lrNumber} onChange={(e) => setF({ ...f, lrNumber: e.target.value })} /></Field>
            <Field label="Vehicle No."><input value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} /></Field>
          </div>
          <h3 className="mt">Machines in finished stock — tick to dispatch</h3>
          {inStockUnits.length === 0 && <p className="muted">No serial-numbered machine in stock. Add one from Finished Goods page.</p>}
          {inStockUnits.map((u) => (
            <label key={u.id} className="flex" style={{ alignItems: "center", gap: 8 }}>
              <input type="checkbox" style={{ width: "auto" }} checked={serials.includes(u.serial)}
                onChange={() => toggleSerial(u.serial)} />
              <span><strong>{u.serial}</strong> — {item(u.itemId)?.name}</span>
            </label>))}
          <h3 className="mt">Or dispatch spare / sub-assembly (no serial)</h3>
          <div className="form-grid">
            <Field label="Spare Item"><select value={spare.itemId} onChange={(e) => setSpare({ ...spare, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {db.items.filter((i) => i.category === "Semi-Finished" || i.category === "Finished Good"
                || (db.salesOrders ?? []).find((o) => o.id === f.salesOrderId)?.lines.some((l) => l.itemId === i.id))
                .map((i) => <option key={i.id} value={i.id}>{i.name} (stock {stockOf(db, i.id)})</option>)}</select></Field>
            <Field label="Quantity"><input type="number" inputMode="decimal" min="0" value={spare.qty} onChange={(e) => setSpare({ ...spare, qty: e.target.value })} /></Field>
            <Field label="Grade (A/B/C — forging)"><select value={spare.gradeId} onChange={(e) => setSpare({ ...spare, gradeId: e.target.value })}>
              <option value="">No grade</option>
              {(db.grades ?? []).filter((g) => !g.deleted).map((g) => <option key={g.id} value={g.id}>
                {g.name}{spare.itemId ? ` (grade stock ${gradeStockOf(db, spare.itemId, g.id).qty})` : ""}</option>)}
            </select></Field>
            {needRate.map((p) => <Field key={p.itemId} label={`Sale Rate — ${item(p.itemId)?.name} (₹, excl. GST) *`}>
              <input type="number" inputMode="decimal" min="0" step="0.01" value={rates[p.itemId] ?? suggested(p.itemId, p.gradeId)}
                onChange={(e) => setRates({ ...rates, [p.itemId]: e.target.value })} /></Field>)}
          </div>
          <button className="btn" disabled={saving} onClick={createDispatch}>{saving ? "Please wait…" : "Create Dispatch Note"}</button>
        </section>

        <section className="card">
          <h2>Sales Return (customer sent goods back)</h2>
          <div className="form-grid">
            <Field label="Customer"><select value={sr.customerId} onChange={(e) => setSr({ ...sr, customerId: e.target.value })}>
              <option value="">Select customer…</option>
              {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Item"><select value={sr.itemId} onChange={(e) => setSr({ ...sr, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {db.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
            <Field label="Quantity"><input type="number" inputMode="decimal" min="0" value={sr.qty} onChange={(e) => setSr({ ...sr, qty: e.target.value })} /></Field>
            <Field label="Serial Number (if machine)"><input value={sr.serial} onChange={(e) => setSr({ ...sr, serial: e.target.value })} /></Field>
            <Field label="Reason"><input value={sr.reason} onChange={(e) => setSr({ ...sr, reason: e.target.value })} /></Field>
          </div>
          <button className="btn" disabled={saving} onClick={createSalesReturn}>{saving ? "Please wait…" : "Record Sales Return"}</button>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Return</th><th>Customer / Item</th><th>Status</th><th>Inspection Decision</th></tr></thead>
            <tbody>{db.salesReturns.map((r) => (
              <tr key={r.id}><td><strong>{r.number}</strong><div className="muted">{fmtDate(r.date)}{r.createdBy ? ` · @${r.createdBy}` : ""}</div></td>
                <td>{customer(r.customerId)}<div className="muted">{item(r.itemId)?.name} × {r.qty}{r.serial ? ` · S/N ${r.serial}` : ""} · {r.reason}</div></td>
                <td><Badge tone={r.status === "Inspection" ? "amber" : r.status === "To Stock" ? "green" : "red"}>{r.status}</Badge></td>
                <td><PhotoAttach docType="sales_return" docId={r.id} label="Inspection photo" />
                  {r.status === "Inspection" && <span className="flex">
                  <button className="btn btn-sm" onClick={() => decideReturn(r.id, "To Stock")}>To Stock</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => decideReturn(r.id, "To Rework")}>Rework</button>
                  <button className="btn btn-sm btn-danger" onClick={() => decideReturn(r.id, "Scrapped")}>Scrap</button></span>}</td></tr>))}
            </tbody></table></div>
          {db.salesReturns.length === 0 && <p className="muted">No sales return yet.</p>}
        </section>
      </div>}

      {!isManager && db.salesReturns.length > 0 && (
        <section className="card mt">
          <h2>Sales Return — Inspection</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Return</th><th>Item</th><th>Status</th><th>Inspection Decision</th></tr></thead>
            <tbody>{db.salesReturns.map((r) => (
              <tr key={r.id}><td><strong>{r.number}</strong><div className="muted">{fmtDate(r.date)}</div></td>
                <td>{item(r.itemId)?.name} × {r.qty}{r.serial ? <div className="muted">S/N {r.serial} · {r.reason}</div> : <div className="muted">{r.reason}</div>}</td>
                <td><Badge tone={r.status === "Inspection" ? "amber" : r.status === "To Stock" ? "green" : "red"}>{r.status}</Badge></td>
                <td><PhotoAttach docType="sales_return" docId={r.id} label="Inspection photo" />
                  {r.status === "Inspection" && role === "store_keeper" && <span className="flex">
                  <button className="btn btn-sm" onClick={() => decideReturn(r.id, "To Stock")}>To Stock</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => decideReturn(r.id, "To Rework")}>Rework</button>
                  <button className="btn btn-sm btn-danger" onClick={() => decideReturn(r.id, "Scrapped")}>Scrap</button></span>}</td></tr>))}
            </tbody></table></div>
        </section>
      )}

      {isManager && panelId && <InvoicePanel key={panelId} dispatchId={panelId}
        onClose={() => setPanelId(null)} onDone={done} />}

      <section className="card mt" id="dispatch-list">
        <h2>Dispatch notes {notInvoiced.length > 0 && `— ${notInvoiced.length} not yet invoiced`}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Dispatch Note</th>{isManager && <th>Customer / Order</th>}{!isManager && <th>Order</th>}<th>Items / Serials</th><th>Transport</th><th>Invoice</th><th>E-way Bill</th><th></th></tr></thead>
          <tbody>{shownDispatches.map((d) => (
            <tr key={d.id} className={!d.invoiced ? "row-low" : ""}>
              <td><Link href={`/print/dispatch/${d.id}`}><strong>{d.number}</strong></Link>
                <div className="muted">{fmtDate(d.date)}{d.createdBy ? ` · @${d.createdBy}` : ""}</div></td>
              {isManager ? <td>{customer(d.customerId)}<div className="muted">Order {d.orderNumber}</div></td> : <td>Order {d.orderNumber}</td>}
              <td>{d.lines.map((l) => `${item(l.itemId)?.name}${l.gradeId ? " [" + gradeLabel(db, l.gradeId) + "]" : ""} × ${l.qty}${l.packingQty ? " · " + l.packingQty + " bags" : ""}${l.weightKg ? " · " + l.weightKg + " kg" : ""}${l.serials.length ? " (S/N " + l.serials.join(", ") + ")" : ""}`).join(" · ")}</td>
              <td>{d.transporter}<div className="muted">LR {d.lrNumber} · {d.vehicle}</div></td>
              <td>{d.invoiced
                ? <Badge tone="green">Invoiced {d.invoiceNumber}</Badge>
                : <Badge tone="amber">Not invoiced</Badge>}
                {isManager && <span className="flex">{d.invoiced
                  ? <><Link className="btn btn-sm btn-ghost" href={`/print/invoice/${d.id}`}>Print Invoice</Link>
                    {jobOf(d.number) && <Link className="btn btn-sm btn-ghost" href={`/print/certificate/${jobOf(d.number)}`}>Test certificate</Link>}</>
                  : <button className="btn btn-sm" onClick={() => openPanel(d.id)}>Create Invoice</button>}</span>}</td>
              <td>{d.ewayBillNumber
                ? <><Badge tone="green">{d.ewayBillNumber}</Badge>
                    <div className="muted">valid till {d.ewayValidTill ? fmtDate(d.ewayValidTill) : "-"}</div></>
                : ewayNeeded(db, d)
                  ? <><Badge tone="red">E-way bill required</Badge>
                      <div className="muted">value {inr(Math.round(dispatchValue(db, d)))} — above ₹50,000</div></>
                  : <span className="muted">value {inr(Math.round(dispatchValue(db, d)))}</span>}
                {isManager && d.invoiced && <span className="flex">
                  <button className="btn btn-sm btn-ghost" onClick={() => exportEwayJson(d.id, d.number)}>E-way JSON</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => exportEwayExcel(d.id, d.number)}>Excel</button>
                  {!d.ewayBillNumber && <>
                    <button className="btn btn-sm btn-ghost" onClick={() => openPanel(d.id)}>Vehicle / Distance</button>
                    <button className="btn btn-sm" onClick={() => markEway(d.id)}>Enter Bill No.</button></>}
                </span>}</td>
              <td><PhotoAttach docType="dispatch" docId={d.id} label="Dispatch photo" />
              </td></tr>))}
          </tbody></table></div>
        {shownDispatches.length === 0 && <p className="muted mt">{filter === "not-invoiced" ? "No dispatch is pending invoicing — all are invoiced." : "No dispatch yet. Create the first dispatch note above."}</p>}
      </section>
    </>
  );
}
