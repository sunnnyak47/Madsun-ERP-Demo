"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore, stockOf, uid, addLedger, nextNumber } from "@/lib/store";
import { openingGrade } from "@/lib/forging";
import { todayISO } from "@/lib/types";
import { useFilterParam } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";
import type { Category, IssueType } from "@/lib/types";
import { inr, isOpenPO } from "@/lib/types";
import { Badge, Field, StockCell } from "@/components/ui";
import PageTabs from "@/components/PageTabs";
import { GradeSetup, GradeStock } from "@/components/GradeSections";
import { DualUnit, HeatNumbers } from "@/components/ForgingSections";

const CATS: Category[] = ["Raw Material", "Bought-Out", "Consumable", "Semi-Finished", "Finished Good"];

export default function ItemsPage() {
  const { role } = useStore();
  return <PageTabs title="Items & Stock" tabs={[
    { key: "items", label: "Items", view: <Items /> },
    { key: "grades", label: "Grade stock", view: <GradeStock /> },
    { key: "heat", label: "Heat numbers", view: <HeatNumbers /> },
    { key: "weight", label: "Kg and pieces", view: <DualUnit /> },
    { key: "setup", label: "Rates, packing, grades", view: <GradeSetup />, show: role === "manager" },
  ]} />;
}

function Items() {
  const { db, act, role, user } = useStore();
  const [filter, setFilter] = useFilterParam();
  const [q, setQ] = useState(""); const [storeFilter, setStoreFilter] = useState(""); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ code: "", name: "", category: "Raw Material" as Category, unit: "Nos", rate: "", reorderLevel: "", reorderQty: "", moq: "", binLocation: "", storeNumber: "", deliveryDays: "", safetyStock: "", avgDailyUse: "", issueType: "Job-wise" as IssueType, opening: "0", hsn: "", gstRate: "18", weightPerPieceKg: "", forgingKind: "" });
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const lowOnly = filter === "low";
  const baseRows = db.items.filter((i) => !i.deleted)
    .filter((i) => !lowOnly || stockOf(db, i.id) <= i.reorderLevel);
  const storeOptions = [...new Set(db.items.filter((i) => !i.deleted).map((i) => (i.storeNumber ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const rows = baseRows
    .filter((i) => !storeFilter || (i.storeNumber ?? "").trim() === storeFilter)
    .filter((i) => (i.name + " " + i.code + " " + i.category + " " + i.binLocation + " " + (i.storeNumber ?? "")).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => lowOnly
      ? (stockOf(db, a.id) - a.reorderLevel) - (stockOf(db, b.id) - b.reorderLevel)
      : a.name.localeCompare(b.name));

  const createPR = (itemId: string) => {
    const e = act((d) => {
      const it = d.items.find((i) => i.id === itemId);
      if (!it) return "Item not found.";
      if (d.prs.some((r) => r.itemId === it.id && (r.status === "Pending Approval" || r.status === "Approved")))
        return `A PR for ${it.name} is already pending approval/PO — duplicate PR not created. See the Purchase page.`;
      const pendingOnPO = d.pos.filter((x) => isOpenPO(x))
        .flatMap((x) => x.lines).filter((l) => l.itemId === it.id)
        .reduce((sum, l) => sum + Math.max(0, l.qty - l.receivedQty), 0);
      const qty = Math.max(it.reorderQty || 0, it.moq || 0, 1);
      if (pendingOnPO >= qty)
        return `Open PO already covers this shortage — ${pendingOnPO} ${it.unit} of ${it.name} is pending delivery. Duplicate PR not created.`;
      d.prs.unshift({ id: uid(), number: nextNumber(d, "PR"), date: todayISO(), itemId: it.id, qty,
        requestedBy: user ? `${user.displayName} (@${user.username})` : "Store",
        reason: `Low stock — stock ${stockOf(d, it.id)} ${it.unit}, reorder level ${it.reorderLevel}`,
        status: "Pending Approval" });
    });
    setErr(e); setMsg(e ? null : "PR created — sent to the Purchase page for Manager approval. Dashboard count updated.");
  };

  const add = () => {
    const e = act((d) => {
      if (!f.code.trim() || !f.name.trim()) return "Item code and name are required.";
      if (f.storeNumber.trim().length > 40) return "Store Number must be 40 characters or less.";
      if (d.items.some((i) => i.code.toLowerCase() === f.code.trim().toLowerCase())) return `Item code ${f.code} already exists. Use a different code.`;
      const deliveryDays = +f.deliveryDays || 0, safetyStock = +f.safetyStock || 0;
      const id = uid();
      d.items.push({ id, code: f.code.trim().toUpperCase(), name: f.name.trim(), category: f.category, unit: f.unit,
        rate: +f.rate || 0, reorderLevel: +f.reorderLevel || 0, reorderQty: +f.reorderQty || 0, moq: +f.moq || 0,
        binLocation: f.binLocation.trim() || "-", storeNumber: f.storeNumber.trim(), deliveryDays, safetyStock, avgDailyUse: +f.avgDailyUse || 0, issueType: f.issueType,
        hsn: f.hsn.trim() || undefined, gstRate: +f.gstRate || 18,
        weightPerPieceKg: +f.weightPerPieceKg || undefined,
        forgingKind: (f.forgingKind || undefined) as "Scrap" | "Iron Dust" | "Packing" | undefined });
      if (+f.opening > 0) { addLedger(d, id, "OPEN-" + f.code.trim().toUpperCase(), "Opening Stock", +f.opening, 0, "Opening balance"); openingGrade(d, d.items.at(-1)!, +f.opening, "OPEN-" + f.code.trim().toUpperCase(), todayISO(), user?.username); }
    });
    setErr(e); setMsg(e ? null : `Item ${f.code.toUpperCase()} added.`);
    if (!e) setF({ ...f, code: "", name: "", opening: "0" });
  };

  return (
    <>
      <p className="sub">Stock is calculated from the ledger. It can never be typed or edited directly — every change needs a GRN, issue, return or scrap entry.</p>
      {(filter === "low" || filter === "all") && (
        <FilterBanner title={lowOnly ? "Low Stock Items (at / below reorder level)" : "Total Items (all active items)"}
          count={baseRows.length} onClear={() => setFilter("")} />)}
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      <div className="card">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>{lowOnly ? `Low stock items (${baseRows.length}) — most critical first` : `Item master (${baseRows.length})`}</h2>
          <span className="flex">
            <select style={{ maxWidth: 200 }} aria-label="Filter by Store Number" value={storeFilter} onChange={(e) => setStoreFilter(e.target.value)}>
              <option value="">All Stores</option>{storeOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input style={{ maxWidth: 300 }} placeholder="Search item, code, bin, store…" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Code</th><th>Item</th><th>Category</th><th>Bin</th><th>Store Number</th><th>Issue Type</th><th>Current Stock</th><th>Reorder At</th>{role !== "store_keeper" && <th className="right">Stock Value</th>}<th></th></tr></thead>
          <tbody>{rows.map((i) => { const s = stockOf(db, i.id); return (
            <tr key={i.id} className={s <= 0 ? "row-zero" : s <= i.reorderLevel ? "row-low" : ""}>
              <td>{i.code}</td><td><Link href={`/items/${i.id}`}>{i.name}</Link>{i.hsn && <div className="muted">HSN {i.hsn} · GST {i.gstRate ?? 18}%</div>}{(i.weightPerPieceKg || i.forgingKind) && <div className="muted">{i.weightPerPieceKg ? `${i.weightPerPieceKg} kg/pc` : ""}{i.forgingKind ? ` · ${i.forgingKind}` : ""}</div>}</td>
              <td><Badge>{i.category}</Badge></td><td>{i.binLocation}</td><td>{i.storeNumber || "-"}</td><td>{i.issueType}</td>
              <td><StockCell stock={s} reorder={i.reorderLevel} unit={i.unit} /></td>
              <td>{i.reorderLevel} {i.unit}</td>{role !== "store_keeper" && <td className="right">{inr(s * i.rate)}</td>}
              <td><span className="flex">{s <= i.reorderLevel && <button className="btn btn-sm" onClick={() => createPR(i.id)}>Create PR</button>}<button className="btn btn-ghost btn-sm" onClick={() => {
                const name = window.prompt("Item name:", i.name); if (name === null) return;
                const bin = window.prompt("Bin location:", i.binLocation); if (bin === null) return;
                const storeNumber = window.prompt("Store Number (manual, e.g. Store 1):", i.storeNumber ?? ""); if (storeNumber === null) return;
                const issueType = window.prompt("Issue type (Job-wise / Bulk / Consumable):", i.issueType); if (issueType === null) return;
                const rate = role === "manager" ? window.prompt("Rate (₹):", String(i.rate)) : String(i.rate); if (rate === null) return;
                const hsn = window.prompt("HSN code (for e-way bill):", i.hsn ?? ""); if (hsn === null) return;
                const gstRate = window.prompt("GST rate %:", String(i.gstRate ?? 18)); if (gstRate === null) return;
                const e = act((d) => { const rec = d.items.find((y) => y.id === i.id); if (!rec) return "Item not found.";
                  if (!["Job-wise", "Bulk", "Consumable"].includes(issueType)) return "Issue type must be Job-wise, Bulk or Consumable.";
                  if (storeNumber.trim().length > 40) return "Store Number must be 40 characters or less.";
                  rec.name = name.trim() || rec.name; rec.binLocation = bin.trim() || "-"; rec.storeNumber = storeNumber.trim();
                  rec.issueType = issueType as typeof rec.issueType; if (role === "manager") rec.rate = +rate || 0;
                  rec.hsn = hsn.trim() || undefined; rec.gstRate = +gstRate || 18; });
                setErr(e); setMsg(e ? null : "Item updated.");
              }}>Edit</button>
              {role === "manager" && <button className="btn btn-ghost btn-sm" onClick={() => {
                if (confirm(`Deactivate ${i.name}? It will disappear from lists; stock history stays.`))
                  setErr(act((d) => { const it = d.items.find((x) => x.id === i.id); if (it) it.deleted = true; }));
              }}>Deactivate</button>}</span></td></tr>); })}
          </tbody></table></div>
        {rows.length === 0 && <p className="muted mt">{lowOnly
          ? "No item is in low stock — all items are above reorder level. No action needed."
          : "No items found. Add a new item below, or import from Excel."}</p>}
      </div>

      <section className="card mt">
        <h2>Add new item</h2>
        
        <div className="form-grid">
          <Field label="Item Code *"><input value={f.code} onChange={(e) => set("code", e.target.value)} placeholder="e.g. IGBT-1200V-300A" /></Field>
          <Field label="Item Name *"><input value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Category"><select value={f.category} onChange={(e) => set("category", e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Unit"><select value={f.unit} onChange={(e) => set("unit", e.target.value)}>{["Nos", "Kg", "Box", "Pair", "Set", "Mtr", "Ltr"].map((u) => <option key={u}>{u}</option>)}</select></Field>
          {role !== "store_keeper" && <Field label="Rate (₹)"><input type="number" inputMode="decimal" min="0" value={f.rate} onChange={(e) => set("rate", e.target.value)} /></Field>}
          <Field label="Reorder Level"><input type="number" inputMode="decimal" min="0" value={f.reorderLevel} onChange={(e) => set("reorderLevel", e.target.value)} /></Field>
          <Field label="Reorder Quantity"><input type="number" inputMode="decimal" min="0" value={f.reorderQty} onChange={(e) => set("reorderQty", e.target.value)} /></Field>
          <Field label="Minimum Order Qty"><input type="number" inputMode="decimal" min="0" value={f.moq} onChange={(e) => set("moq", e.target.value)} /></Field>
          <Field label="Bin / Storage Location"><input value={f.binLocation} onChange={(e) => set("binLocation", e.target.value)} placeholder="e.g. A-01" /></Field>
          <Field label="Store Number"><input value={f.storeNumber} maxLength={40} onChange={(e) => set("storeNumber", e.target.value)} placeholder="e.g. Store 1 (type manually)" /></Field>
          <Field label="Delivery Time (days)"><input type="number" inputMode="decimal" min="0" value={f.deliveryDays} onChange={(e) => set("deliveryDays", e.target.value)} /></Field>
          <Field label="Safety Stock"><input type="number" inputMode="decimal" min="0" value={f.safetyStock} onChange={(e) => set("safetyStock", e.target.value)} /></Field>
          <Field label="Average Daily Use"><input type="number" inputMode="decimal" min="0" step="any" value={f.avgDailyUse} onChange={(e) => set("avgDailyUse", e.target.value)} placeholder="e.g. 0.13 for 4/month" /></Field>
          <Field label="Issue Type"><select value={f.issueType} onChange={(e) => set("issueType", e.target.value)}><option>Job-wise</option><option>Bulk</option></select></Field>
          <Field label="HSN Code (for e-way bill)"><input value={f.hsn} onChange={(e) => set("hsn", e.target.value)} placeholder="e.g. 8708" /></Field>
          <Field label="GST Rate %"><input type="number" inputMode="decimal" min="0" value={f.gstRate} onChange={(e) => set("gstRate", e.target.value)} /></Field>
          <Field label="Weight per piece, kg (forging)"><input type="number" inputMode="decimal" min="0" step="any" value={f.weightPerPieceKg} onChange={(e) => set("weightPerPieceKg", e.target.value)} placeholder="e.g. 2.8" /></Field>
          <Field label="Forging type"><select value={f.forgingKind} onChange={(e) => set("forgingKind", e.target.value)}>
            <option value="">Normal item</option><option value="Scrap">Scrap</option>
            <option value="Iron Dust">Iron Dust</option><option value="Packing">Packing (bag/box)</option>
          </select></Field>
          <Field label="Opening Stock"><input type="number" inputMode="decimal" min="0" value={f.opening} onChange={(e) => set("opening", e.target.value)} /></Field>
        </div>
        <p className="muted">Reorder level guide: average daily use × delivery days + safety stock. Example — IGBT used 4/month, delivery 45 days: use in 45 days ≈ 6, + safety 2 = reorder at 8.</p>
        <button className="btn" onClick={add}>Add Item</button>
      </section>
    </>
  );
}
