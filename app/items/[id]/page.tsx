"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useStore, stockOf } from "@/lib/store";
import { suggestedReorder, withPartyQty } from "@/lib/phase2";
import { Field } from "@/components/ui";
import { fmtDate, inr } from "@/lib/types";
import { Badge, StockCell } from "@/components/ui";

export default function ItemLedger({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, act, role } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ reorderLevel: "", reorderQty: "", avgDailyUse: "", deliveryDays: "", safetyStock: "" });
  const item = db.items.find((i) => i.id === id);
  if (!item) return <><h1>Item not found</h1><p><Link href="/items">← Back to items</Link></p></>;
  const stock = stockOf(db, id);
  let balance = 0;
  const rows = db.ledger.filter((e) => e.itemId === id)
    .slice().sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => { balance += e.qtyIn - e.qtyOut; return { ...e, balance }; });

  return (
    <>
      <p><Link href="/items">← Items &amp; Stock</Link></p>
      <h1>{item.name}</h1>
      <p className="sub">{item.code} · <Badge>{item.category}</Badge> · Bin {item.binLocation}{item.storeNumber ? ` · Store Number ${item.storeNumber}` : ""} · Issue: {item.issueType}{role !== "store_keeper" && <> · Rate {inr(item.rate)}/{item.unit}</>}</p>
      <div className="grid grid-4">
        <div className="card"><div className="stat-label">Current Stock</div><div className="stat-num"><StockCell stock={stock} reorder={item.reorderLevel} unit={item.unit} /></div></div>
        {role !== "store_keeper" && <div className="card"><div className="stat-label">Stock Value</div><div className="stat-num">{inr(stock * item.rate)}</div></div>}
        <div className="card"><div className="stat-label">Reorder Level</div><div className="stat-num">{item.reorderLevel} {item.unit}</div><div className="muted">Order {item.reorderQty} {item.unit} · MOQ {item.moq}</div></div>
        <div className="card"><div className="stat-label">Delivery Time</div><div className="stat-num">{item.deliveryDays} days</div><div className="muted">Safety stock {item.safetyStock} {item.unit}</div></div>
      </div>
      <section className="card mt">
        <h2>Reorder setting {role !== "manager" && <span className="muted">(only Manager can change)</span>}</h2>
        {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
        {(() => { const sug = suggestedReorder(db, item); return (
          <p className="muted">System suggestion: avg daily use <strong>{sug.avgDailyUse}</strong>
            {sug.usageAvgDaily > 0 ? ` (from last 90 days issues: ${sug.usageAvgDaily}/day)` : ""}
            {" "}× delivery {item.deliveryDays} days + safety stock {item.safetyStock}
            {" "}= reorder at <strong>{sug.level} {item.unit}</strong>.
            Current setting: {item.reorderLevel} {item.unit}.
            {withPartyQty(db, item.id) > 0 && <> Qty lying with job worker/party: <strong>{withPartyQty(db, item.id)} {item.unit}</strong>.</>}
          </p>); })()}
        <div className="form-grid">
          <Field label="Reorder Level"><input type="number" inputMode="decimal" min="0" disabled={role !== "manager"}
            placeholder={String(item.reorderLevel)} value={f.reorderLevel}
            onChange={(e) => setF({ ...f, reorderLevel: e.target.value })} /></Field>
          <Field label="Reorder Quantity"><input type="number" inputMode="decimal" min="0" disabled={role !== "manager"}
            placeholder={String(item.reorderQty)} value={f.reorderQty}
            onChange={(e) => setF({ ...f, reorderQty: e.target.value })} /></Field>
          <Field label="Average Daily Use"><input type="number" inputMode="decimal" min="0" step="any" disabled={role !== "manager"}
            placeholder={String(item.avgDailyUse)} value={f.avgDailyUse}
            onChange={(e) => setF({ ...f, avgDailyUse: e.target.value })} /></Field>
          <Field label="Delivery Time (days)"><input type="number" inputMode="decimal" min="0" disabled={role !== "manager"}
            placeholder={String(item.deliveryDays)} value={f.deliveryDays}
            onChange={(e) => setF({ ...f, deliveryDays: e.target.value })} /></Field>
          <Field label="Safety Stock"><input type="number" inputMode="decimal" min="0" disabled={role !== "manager"}
            placeholder={String(item.safetyStock)} value={f.safetyStock}
            onChange={(e) => setF({ ...f, safetyStock: e.target.value })} /></Field>
        </div>
        <div className="flex">
          <button className="btn" disabled={role !== "manager"} onClick={() => {
            const e = act((d) => {
              const it = d.items.find((i) => i.id === item.id); if (!it) return "Item not found.";
              if (f.reorderLevel !== "") it.reorderLevel = +f.reorderLevel || 0;
              if (f.reorderQty !== "") it.reorderQty = +f.reorderQty || 0;
              if (f.avgDailyUse !== "") it.avgDailyUse = +f.avgDailyUse || 0;
              if (f.deliveryDays !== "") it.deliveryDays = +f.deliveryDays || 0;
              if (f.safetyStock !== "") it.safetyStock = +f.safetyStock || 0;
            });
            setErr(e); setMsg(e ? null : "Reorder setting saved. Auto-PR will use the new level.");
          }}>Save Reorder Setting</button>
          <button className="btn btn-ghost" disabled={role !== "manager"} onClick={() => {
            const sug = suggestedReorder(db, item);
            const e = act((d) => {
              const it = d.items.find((i) => i.id === item.id); if (!it) return "Item not found.";
              it.reorderLevel = sug.level;
            });
            setErr(e); setMsg(e ? null : `Reorder level set to system suggestion: ${sug.level} ${item.unit}.`);
          }}>Use System Suggestion</button>
        </div>
      </section>

      <section className="card mt">
        <h2>Stock ledger — every in / out</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Document</th><th>Type</th><th>Note</th><th className="right">In</th><th className="right">Out</th><th className="right">Balance</th></tr></thead>
          <tbody>{rows.map((e) => (
            <tr key={e.id}><td>{fmtDate(e.date)}</td><td>{e.docNumber}</td><td>{e.type}</td><td className="muted">{e.note}</td>
              <td className="right">{e.qtyIn || ""}</td><td className="right">{e.qtyOut || ""}</td><td className="right"><strong>{e.balance}</strong></td></tr>))}
          </tbody></table></div>
        {rows.length === 0 && <p className="muted">No movement yet for this item.</p>}
      </section>
    </>
  );
}
