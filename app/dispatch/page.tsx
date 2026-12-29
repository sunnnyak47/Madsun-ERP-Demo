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
import { stampFirm } from "@/lib/firms";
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

  const createDispatch = () => done(act((d) => {
    if (!isManager) return "Dispatch note Manager hi banata hai (customer select Manager karta hai).";
    const cust = d.customers.find((c) => c.id === f.customerId);
    if (!cust) return "Select the customer.";
    const order = f.salesOrderId
      ? (d.salesOrders ?? []).find((o) => o.id === f.salesOrderId) : undefined;
    if (f.salesOrderId && !order) return "Sales order nahi mila — page reload karo.";
    if (order && order.customerId !== cust.id)
      return `${order.number} kisi aur customer ka hai — customer match karo.`;
    if (!f.orderNumber.trim()) return "Customer order number compulsory hai dispatch note par.";
    if ((!f.transporter.trim() || !f.lrNumber.trim() || !f.vehicle.trim()) &&
        !window.confirm("Transporter / LR / vehicle blank hai. Dispatch note par ye details honi chahiye — phir bhi dispatch karna hai?"))
      return "Dispatch cancelled — transporter details bharo.";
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
        return `${gradeLabel(d, spare.gradeId)} stock kam hai: ${gradeStockOf(d, it.id, spare.gradeId).qty} hai.`;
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
    // Sales order se link: pending se zyada dispatch block, hisaab khud badhega.
    const pricedLines = lines.map((l) => ({
      ...l,
      rate: order?.lines.find((x) => x.itemId === l.itemId && (x.gradeId ?? "") === (l.gradeId ?? ""))?.rate
        ?? order?.lines.find((x) => x.itemId === l.itemId)?.rate
        ?? Math.round((d.items.find((i) => i.id === l.itemId)?.rate ?? 0) * 1.4),
      gstRate: order?.lines.find((x) => x.itemId === l.itemId)?.gstRate
        ?? d.items.find((i) => i.id === l.itemId)?.gstRate ?? 18,
    }));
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
  }), "Dispatch note created — finished stock reduced. Copy goes to Accounts to raise the tax invoice.");
  const clearDispatch = () => { setSerials([]); setSpare({ itemId: "", qty: "", gradeId: "" }); };

  const markInvoiced = (id: string) => {
    const inv = window.prompt("Tax invoice number (from Accounts software):");
    if (!inv) return;
    done(act((d) => {
      const dsp = d.dispatches.find((x) => x.id === id);
      if (!dsp) return "Dispatch not found.";
      dsp.invoiced = true; dsp.invoiceNumber = inv; dsp.invoicedDate = todayISO();
    }), "Marked invoiced. It will leave the dispatched-not-invoiced report.");
  };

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
    if (!json || !data) { setErr("E-way data nahi bana — dispatch check karo."); return; }
    downloadText(`eway-${number}.json`, json, "application/json");
    setErr(null);
    setMsg(`E-way JSON download ho gaya — ewaybillgst.gov.in par login karke bulk upload karo, bill wahi banega.` +
      (data.warnings.length ? ` Dhyaan do: ${data.warnings.join(" ")}` : ""));
  };
  const exportEwayExcel = (id: string, number: string) => {
    const rows = ewayCsvRows(db, id);
    if (!rows) { setErr("E-way data nahi bana."); return; }
    downloadXLSX(`eway-${number}.xlsx`, "E-way Bill", rows);
    setMsg("E-way Excel download ho gaya — hisaab check karne ke liye. Portal upload ke liye JSON wala button use karo.");
  };
  const markEway = (id: string) => {
    const num = window.prompt("E-way bill number (portal se bana hua):");
    if (!num?.trim()) return;
    const valid = window.prompt("Validity date (YYYY-MM-DD):", todayISO());
    if (!valid) return;
    done(act((d) => {
      const dsp = d.dispatches.find((x) => x.id === id);
      if (!dsp) return "Dispatch nahi mila.";
      dsp.ewayBillNumber = num.trim(); dsp.ewayValidTill = valid.trim();
    }), "E-way bill number save ho gaya. Validity khatam hone se pehle Owner Control mein alert aayega.");
  };

  /* Sales return */
  const [sr, setSr] = useState({ customerId: "", itemId: "", qty: "1", serial: "", reason: "" });
  const createSalesReturn = () => done(act((d) => {
    if (!isManager) return "Sales return Manager hi record karta hai (customer select Manager karta hai).";
    if (!d.customers.some((c) => c.id === sr.customerId)) return "Select the customer.";
    const it = d.items.find((i) => i.id === sr.itemId);
    if (!it || +sr.qty <= 0) return "Select item and quantity.";
    if (sr.serial.trim()) {
      const u0 = d.finishedUnits.find((x) => x.serial === sr.serial.trim().toUpperCase());
      if (!u0 || u0.status !== "Dispatched") return `Serial ${sr.serial} dispatched nahi hai — sales return nahi ho sakta.`;
      if (u0.customerId !== sr.customerId) return `Serial ${sr.serial} kisi aur customer ko dispatched hai.`;
      if (u0.itemId !== it.id) return `Serial ${sr.serial} ka item match nahi karta.`;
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

  const notInvoiced = db.dispatches.filter((d) => !d.invoiced);
  const shownDispatches = filter === "not-invoiced" ? notInvoiced : db.dispatches;

  return (
    <>
      <h1>Dispatch &amp; Sales Return</h1>
      <p className="sub">Dispatch note sale ka proof hai. <b>E-way bill yahan generate nahi hota</b> — dispatch se data taiyaar karke
        JSON/Excel download milta hai, bill NIC portal (ewaybillgst.gov.in) par upload karke banta hai. Ek-click full-auto e-way bill custom hai.
        ₹50,000 se upar ke dispatch par e-way bill zaroori hai.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {filter === "not-invoiced" && <FilterBanner title="Dispatched, Not Invoiced (pending dispatch)" count={shownDispatches.length} onClear={() => setFilter("")} />}
      {presetSerial && isManager && <div className="alert alert-info">Machine <strong>{presetSerial}</strong> dispatch ke liye select ho gayi hai — customer aur order number bhar kar dispatch note banao.</div>}
      {presetSerial && !isManager && <div className="alert alert-info">Machine <strong>{presetSerial}</strong> dispatch ke liye taiyaar hai — dispatch note Manager banayega.</div>}

      {!isManager && <div className="alert alert-info">Dispatch note aur sales return <b>Manager</b> banata hai. Aap dispatch list dekh sakte hain, photo laga sakte hain, invoice mark kar sakte hain aur sales-return inspection decision de sakte hain.</div>}
      {isManager && <div className="grid grid-2">
        <section className="card" id="dispatch-form">
          <h2>New Dispatch Note</h2>
          <div className="form-grid">
            <Field label="Customer"><select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}>
              <option value="">Select customer…</option>
              {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <FirmSelect value={f.firmId || (serials.length ? db.finishedUnits.find((u) => u.serial === serials[0])?.firmId ?? "" : "")}
              onChange={(firmId) => setF({ ...f, firmId })} label="Dispatch Company / Firm (machine ki company default)" />
            <Field label="Sales Order (link karo)"><select value={f.salesOrderId} onChange={(e) => {
              const o = (db.salesOrders ?? []).find((x) => x.id === e.target.value);
              setF({ ...f, salesOrderId: e.target.value,
                customerId: o?.customerId ?? f.customerId,
                orderNumber: o?.customerOrderNumber ?? f.orderNumber });
            }}>
              <option value="">Bina order dispatch…</option>
              {(db.salesOrders ?? []).filter(isOpenOrder).map((o) =>
                <option key={o.id} value={o.id}>{o.number} — {customer(o.customerId)} (delivery {fmtDate(o.deliveryDate)})</option>)}</select></Field>
            <Field label="Customer Order No. *"><input value={f.orderNumber} onChange={(e) => setF({ ...f, orderNumber: e.target.value })} /></Field>
            <Field label="E-way Distance (km)"><input type="number" inputMode="decimal" min="0" value={f.ewayDistanceKm} onChange={(e) => setF({ ...f, ewayDistanceKm: e.target.value })} placeholder="validity isse banti hai" /></Field>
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
              <option value="">Grade nahi</option>
              {(db.grades ?? []).filter((g) => !g.deleted).map((g) => <option key={g.id} value={g.id}>
                {g.name}{spare.itemId ? ` (grade stock ${gradeStockOf(db, spare.itemId, g.id).qty})` : ""}</option>)}
            </select></Field>
          </div>
          <button className="btn" disabled={saving} onClick={() => { createDispatch(); clearDispatch(); }}>{saving ? "Please wait…" : "Create Dispatch Note"}</button>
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

      <section className="card mt" id="dispatch-list">
        <h2>Dispatch notes {notInvoiced.length > 0 && `— ${notInvoiced.length} not yet invoiced`}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Dispatch Note</th>{isManager && <th>Customer / Order</th>}{!isManager && <th>Order</th>}<th>Items / Serials</th><th>Transport</th><th>Invoice</th><th>E-way Bill</th><th></th></tr></thead>
          <tbody>{shownDispatches.map((d) => (
            <tr key={d.id} className={!d.invoiced ? "row-low" : ""}>
              <td><Link href={`/print/dispatch/${d.id}`}><strong>{d.number}</strong></Link>
                <div className="muted">{fmtDate(d.date)}{d.createdBy ? ` · @${d.createdBy}` : ""}</div></td>
              {isManager ? <td>{customer(d.customerId)}<div className="muted">Order {d.orderNumber}</div></td> : <td>Order {d.orderNumber}</td>}
              <td>{d.lines.map((l) => `${item(l.itemId)?.name}${l.gradeId ? " [" + gradeLabel(db, l.gradeId) + "]" : ""} × ${l.qty}${l.packingQty ? " · " + l.packingQty + " bori" : ""}${l.weightKg ? " · " + l.weightKg + " kg" : ""}${l.serials.length ? " (S/N " + l.serials.join(", ") + ")" : ""}`).join(" · ")}</td>
              <td>{d.transporter}<div className="muted">LR {d.lrNumber} · {d.vehicle}</div></td>
              <td>{d.invoiced
                ? <Badge tone="green">Invoiced {d.invoiceNumber}</Badge>
                : <Badge tone="amber">Not invoiced</Badge>}</td>
              <td>{d.ewayBillNumber
                ? <><Badge tone="green">{d.ewayBillNumber}</Badge>
                    <div className="muted">valid till {d.ewayValidTill ? fmtDate(d.ewayValidTill) : "-"}</div></>
                : ewayNeeded(db, d)
                  ? <><Badge tone="red">E-way bill zaroori hai</Badge>
                      <div className="muted">value {inr(Math.round(dispatchValue(db, d)))} — ₹50,000 se upar</div></>
                  : <span className="muted">value {inr(Math.round(dispatchValue(db, d)))}</span>}
                {isManager && <span className="flex">
                  <button className="btn btn-sm btn-ghost" onClick={() => exportEwayJson(d.id, d.number)}>E-way JSON</button>
                  <button className="btn btn-sm btn-ghost" onClick={() => exportEwayExcel(d.id, d.number)}>Excel</button>
                  {!d.ewayBillNumber && <button className="btn btn-sm" onClick={() => markEway(d.id)}>Bill No. likho</button>}
                </span>}</td>
              <td><PhotoAttach docType="dispatch" docId={d.id} label="Dispatch photo" />
                {!d.invoiced && <button className="btn btn-sm" onClick={() => markInvoiced(d.id)}>Mark Invoiced</button>}</td></tr>))}
          </tbody></table></div>
        {shownDispatches.length === 0 && <p className="muted mt">{filter === "not-invoiced" ? "Koi dispatch invoice ke liye pending nahi hai — sab invoiced hain." : "No dispatch yet. Upar se pehla dispatch note banao."}</p>}
      </section>
    </>
  );
}
