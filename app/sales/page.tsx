"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore, uid, nextNumber } from "@/lib/store";
import { fmtDate, inr, todayISO } from "@/lib/types";
import { Badge, Field, statusTone } from "@/components/ui";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";
import {
  advanceBalance, isOpenOrder, orderBook, orderDispatchedTaxable,
  orderOverdueDays, orderPendingTaxable, orderTaxable,
  salesInvoiceDraftFromOrder,
} from "@/lib/sales";

/**
 * Sales Order — customer order, partial dispatch hisaab, advance,
 * cancel/reject, order se sales invoice draft (Accounts link).
 * Customer + rate data hai, isliye Manager-only.
 */
export default function SalesPage() {
  const { db, act, role, saving } = useStore();
  const isManager = role === "manager";
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const item = (id: string) => db.items.find((i) => i.id === id);
  const customer = (id: string) => db.customers.find((c) => c.id === id)?.name ?? "-";

  const [f, setF] = useState({ customerId: "", customerOrderNumber: "", deliveryDate: "", advance: "", firmId: "" });
  const [lines, setLines] = useState([{ itemId: "", qty: "", rate: "", gstRate: "18", gradeId: "" }]);
  const setLine = (i: number, k: string, v: string) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const createOrder = () => done(act((d) => {
    if (!isManager) return "Sales order Manager hi banata hai.";
    const cust = d.customers.find((c) => c.id === f.customerId);
    if (!cust) return "Customer select karo.";
    if (!f.customerOrderNumber.trim()) return "Customer order number compulsory hai.";
    if (!f.deliveryDate) return "Delivery date bharo.";
    const valid = lines.filter((l) => l.itemId && +l.qty > 0);
    if (!valid.length) return "Kam se kam ek item line bharo (item + qty).";
    const seen = new Set<string>();
    for (const l of valid) {
      const key = l.itemId + "|" + (l.gradeId || "");
      if (seen.has(key)) return "Ek item ek hi grade mein do baar aa gaya — qty jod kar ek line banao.";
      seen.add(key);
      if (+l.rate < 0) return "Rate negative nahi ho sakta.";
    }
    const order = {
      id: uid(), number: nextNumber(d, "SO"), date: todayISO(),
      customerId: cust.id, customerOrderNumber: f.customerOrderNumber.trim(),
      deliveryDate: f.deliveryDate,
      lines: valid.map((l) => ({
        itemId: l.itemId, qty: +l.qty,
        rate: +l.rate || Math.round((d.items.find((i) => i.id === l.itemId)?.rate ?? 0) * 1.4),
        gstRate: +l.gstRate || 18, dispatchedQty: 0,
        gradeId: l.gradeId || undefined,
      })),
      status: "Pending" as const,
      advanceReceived: +f.advance || 0, advanceAdjusted: 0, invoicedTaxable: 0,
    };
    stampFirm(d, order, f.firmId);
    d.salesOrders = d.salesOrders ?? [];
    d.salesOrders.unshift(order);
  }), "Sales order ban gaya. Dispatch karte time ye order select karna — kitna gaya, kitna bacha khud hisaab hoga.");

  const closeOrder = (id: string, status: "Cancelled" | "Rejected") => {
    const reason = window.prompt(status === "Rejected"
      ? "Order reject ka reason (customer ne kyun mana kiya):"
      : "Order cancel ka reason:");
    if (!reason?.trim()) return;
    done(act((d) => {
      const o = (d.salesOrders ?? []).find((x) => x.id === id);
      if (!o) return "Order nahi mila.";
      if (!isOpenOrder(o)) return `${o.number} pehle se ${o.status} hai.`;
      if (o.lines.some((l) => l.dispatchedQty > 0) && status === "Rejected")
        return `${o.number} ka maal ja chuka hai — reject nahi, sales return record karo.`;
      o.status = status; o.closeReason = reason.trim();
    }), status === "Rejected" ? "Order rejected mark ho gaya, reason ke saath." : "Order cancelled mark ho gaya, reason ke saath.");
  };

  const invoiceDraft = (id: string) => {
    let note = "";
    const e = act((d) => {
      const r = salesInvoiceDraftFromOrder(d, id);
      if ("error" in r) return r.error;
      note = `Sales invoice draft ${r.voucher.number} ban gaya` +
        (r.advanceAdjusted > 0 ? `, advance ${inr(r.advanceAdjusted)} adjust ho gaya` : "") +
        " — Accounts page par approve karo.";
    });
    setErr(e); setMsg(e ? null : note);
  };

  const addAdvance = (id: string) => {
    const amt = window.prompt("Advance received (₹):");
    if (!amt || !(+amt > 0)) return;
    done(act((d) => {
      const o = (d.salesOrders ?? []).find((x) => x.id === id);
      if (!o) return "Order nahi mila.";
      o.advanceReceived = Math.round(((o.advanceReceived || 0) + +amt) * 100) / 100;
    }), "Advance jod diya. Invoice draft banate time khud adjust hoga.");
  };

  if (!isManager) return (
    <>
      <h1>Sales Orders</h1>
      <div className="alert alert-info">Sales order mein customer aur rate hota hai — ye <b>Manager</b> ka page hai.</div>
    </>
  );

  const book = orderBook(db);
  const orders = db.salesOrders ?? [];

  return (
    <>
      <h1>Sales Orders — Order Book</h1>
      <p className="sub">Customer order, kitna dispatch hua kitna bacha, advance, delivery overdue — sab ek jagah.
        Dispatch karte time order select karo, hisaab khud badhega. Order reject/cancel reason ke saath record hota hai.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}

      <div className="grid grid-4">
        <section className="card stat-card"><div className="stat-label">Open Orders</div>
          <div className="stat-num">{book.openCount}</div><div className="muted">Pending + partial</div></section>
        <section className="card stat-card stat-amber"><div className="stat-label">Pending Order Value</div>
          <div className="stat-num">{inr(book.pendingValue)}</div><div className="muted">Bina GST, bhejna baaki</div></section>
        <section className="card stat-card stat-red"><div className="stat-label">Delivery Overdue</div>
          <div className="stat-num">{book.overdue.length}</div><div className="muted">Date nikal gayi, maal baaki</div></section>
        <section className="card stat-card stat-green"><div className="stat-label">Advance Balance</div>
          <div className="stat-num">{inr(book.byCustomer.reduce((s, c) => s + c.advanceBalance, 0))}</div>
          <div className="muted">Invoice mein adjust hona baaki</div></section>
      </div>

      <section className="card mt">
        <h2>New Sales Order</h2>
        <div className="form-grid">
          <Field label="Customer *"><select value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}>
            <option value="">Select customer…</option>
            {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Customer Order No. *"><input value={f.customerOrderNumber} onChange={(e) => setF({ ...f, customerOrderNumber: e.target.value })} /></Field>
          <Field label="Delivery Date *"><input type="date" value={f.deliveryDate} onChange={(e) => setF({ ...f, deliveryDate: e.target.value })} /></Field>
          <Field label="Advance Received (₹)"><input type="number" inputMode="decimal" min="0" value={f.advance} onChange={(e) => setF({ ...f, advance: e.target.value })} /></Field>
          <FirmSelect value={f.firmId} onChange={(firmId) => setF({ ...f, firmId })} label="Firm" />
        </div>
        <h3 className="mt">Items</h3>
        {lines.map((l, i) => (
          <div className="form-grid" key={i}>
            <Field label={`Item ${i + 1}`}><select value={l.itemId} onChange={(e) => setLine(i, "itemId", e.target.value)}>
              <option value="">Select item…</option>
              {db.items.filter((x) => !x.deleted).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Qty"><input type="number" inputMode="decimal" min="0" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} /></Field>
            <Field label="Rate (₹, bina GST)"><input type="number" inputMode="decimal" min="0" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} placeholder="khali = item rate +40%" /></Field>
            <Field label="GST %"><input type="number" inputMode="decimal" min="0" value={l.gstRate} onChange={(e) => setLine(i, "gstRate", e.target.value)} /></Field>
            <Field label="Grade (A/B/C)"><select value={l.gradeId} onChange={(e) => setLine(i, "gradeId", e.target.value)}>
              <option value="">Grade nahi</option>
              {(db.grades ?? []).filter((g) => !g.deleted).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select></Field>
          </div>
        ))}
        <span className="flex">
          <button className="btn btn-ghost" onClick={() => setLines([...lines, { itemId: "", qty: "", rate: "", gstRate: "18", gradeId: "" }])}>+ Item line</button>
          <button className="btn" disabled={saving} onClick={createOrder}>{saving ? "Please wait…" : "Create Sales Order"}</button>
        </span>
      </section>

      <section className="card mt">
        <h2>Orders ({orders.length})</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Order</th><th>Customer</th><th>Items — gaya / kul</th><th>Value / Pending</th><th>Advance</th><th>Status</th><th></th></tr></thead>
          <tbody>{orders.map((o) => {
            const overdue = orderOverdueDays(o);
            return (
              <tr key={o.id} className={overdue > 0 ? "row-low" : ""}>
                <td><strong>{o.number}</strong><div className="muted">{fmtDate(o.date)} · Cust. order {o.customerOrderNumber}</div>
                  <div className="muted">Delivery {fmtDate(o.deliveryDate)}{overdue > 0 && <span className="stock-low"> · {overdue} din OVERDUE</span>}</div></td>
                <td>{customer(o.customerId)}</td>
                <td>{o.lines.map((l) => `${item(l.itemId)?.name}${l.gradeId ? " [" + ((db.grades ?? []).find((g) => g.id === l.gradeId)?.name ?? "") + "]" : ""}: ${l.dispatchedQty}/${l.qty} ${item(l.itemId)?.unit ?? ""}`).join(" · ")}</td>
                <td>{inr(orderTaxable(o))}<div className="muted">pending {inr(orderPendingTaxable(o))} · dispatched {inr(orderDispatchedTaxable(o))}</div></td>
                <td>{o.advanceReceived ? <>{inr(o.advanceReceived)}<div className="muted">balance {inr(advanceBalance(o))}</div></> : "-"}</td>
                <td><Badge tone={statusTone(o.status)}>{o.status}</Badge>
                  {o.closeReason && <div className="muted">{o.closeReason}</div>}</td>
                <td><span className="flex">
                  {isOpenOrder(o) && <Link className="btn btn-sm" href="/dispatch">Dispatch karo</Link>}
                  {orderDispatchedTaxable(o) > (o.invoicedTaxable || 0) && isOpenOrder(o) || (o.status === "Completed" && orderDispatchedTaxable(o) > (o.invoicedTaxable || 0))
                    ? <button className="btn btn-sm btn-ghost" onClick={() => invoiceDraft(o.id)}>Invoice draft</button> : null}
                  {isOpenOrder(o) && <button className="btn btn-sm btn-ghost" onClick={() => addAdvance(o.id)}>Advance +</button>}
                  {isOpenOrder(o) && <button className="btn btn-sm btn-danger" onClick={() => closeOrder(o.id, "Rejected")}>Reject</button>}
                  {isOpenOrder(o) && <button className="btn btn-sm btn-ghost" onClick={() => closeOrder(o.id, "Cancelled")}>Cancel</button>}
                </span></td></tr>);
          })}</tbody></table></div>
        {orders.length === 0 && <p className="muted mt">Abhi koi sales order nahi. Upar se pehla order banao.</p>}
      </section>

      <section className="card mt">
        <h2>Customer-wise pending orders</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Customer</th><th>Open Orders</th><th>Pending Value</th><th>Overdue</th><th>Advance Balance</th></tr></thead>
          <tbody>{book.byCustomer.map((c) => (
            <tr key={c.customerId} className={c.overdueOrders ? "row-low" : ""}>
              <td>{c.customerName}</td><td>{c.orders}</td><td>{inr(c.pendingValue)}</td>
              <td>{c.overdueOrders || "-"}</td><td>{c.advanceBalance ? inr(c.advanceBalance) : "-"}</td></tr>))}
          </tbody></table></div>
        {book.byCustomer.length === 0 && <p className="muted mt">Koi pending order nahi hai.</p>}
      </section>
    </>
  );
}
