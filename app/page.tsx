"use client";
import Link from "next/link";
import { useStore, stockOf, poPendingQty } from "@/lib/store";
import { fmtDate, inr, isOpenPO, todayISO } from "@/lib/types";
import { Badge, StockCell, statusTone } from "@/components/ui";
import { ControlTower, DailySummary } from "@/components/ControlTower";
import { draftSummary, ratioCards } from "@/lib/accounting";
import { orderBook } from "@/lib/sales";

export default function Dashboard() {
  const { db, role } = useStore();
  const today = todayISO();
  const activeItems = db.items.filter((i) => !i.deleted);
  const low = activeItems.filter((i) => stockOf(db, i.id) <= i.reorderLevel)
    .sort((a, b) => (stockOf(db, a.id) - a.reorderLevel) - (stockOf(db, b.id) - b.reorderLevel));
  const openPOs = db.pos.filter((p) => isOpenPO(p));
  const overdue = openPOs.filter((p) => p.expectedDate < today && poPendingQty(p) > 0);
  const pendingPR = db.prs.filter((p) => p.status === "Pending Approval");
  const autoPR = pendingPR.filter((p) => p.auto);
  const pendingChallans = (db.challans ?? []).filter((c) => c.kind === "Returnable" && c.status !== "Closed");
  const overdueChallans = pendingChallans.filter((c) => c.expectedReturnDate < today);
  const notInvoiced = (db.dispatches ?? []).filter((d) => !d.invoiced);
  const fgInStock = (db.finishedUnits ?? []).filter((u) => u.status === "In Stock");
  const openAssembly = (db.assemblyJobs ?? []).filter((a) => a.status !== "Completed");
  const qcPending = (db.gateEntries ?? []).filter((g) => g.status === "Awaiting QC");
  const stockValue = activeItems.reduce((s, i) => s + stockOf(db, i.id) * i.rate, 0);
  const itemName = (id: string) => db.items.find((i) => i.id === id)?.name ?? id;
  const supplierName = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? id;

  return (
    <>
      <h1>Dashboard</h1>
      <div className="hero">
        <div>
          <p className="sub" style={{ margin: 0 }}>What stock we have, what is short, and what delivery is pending — at a glance.</p>
          <p className="muted">Factory store, purchase, QC &amp; job-work control — DEMO data</p>
        </div>
      </div>
      <ControlTower db={db} showMoney={role !== "store_keeper"} />
      <div className="mt"><DailySummary db={db} showMoney={role !== "store_keeper"} /></div>
      <p className="muted mt" style={{ marginBottom: 10 }}>Tap or click any card to open the related data and work from there.
        Full owner view: <Link href="/control">Owner Control →</Link></p>
      <div className="grid grid-4">
        <Link className="card stat-card" href="/items?filter=all" aria-label={`Total Items ${activeItems.length} — open item list`}>
          <div className="stat-label">Total Items</div><div className="stat-num">{activeItems.length}</div>
          {role !== "store_keeper" && <div className="muted">Stock value {inr(stockValue)}</div>}
          <div className="stat-open">Open item list →</div></Link>
        <Link className="card stat-card stat-red" href="/items?filter=low" aria-label={`Low Stock Items ${low.length} — open low stock list`}>
          <div className="stat-label">Low Stock Items</div><div className="stat-num">{low.length}</div>
          <div className="muted">At / below reorder level</div>
          <div className="stat-open">View low stock, create PR →</div></Link>
        <Link className="card stat-card stat-amber" href="/purchase?filter=open-pos" aria-label={`Open Purchase Orders ${openPOs.length} — open purchase orders`}>
          <div className="stat-label">Open Purchase Orders</div><div className="stat-num">{openPOs.length}</div>
          <div className="muted">{overdue.length} overdue delivery</div>
          <div className="stat-open">View open POs, add gate entry →</div></Link>
        <Link className="card stat-card stat-green" href="/purchase?filter=pending-pr" aria-label={`PRs Waiting Approval ${pendingPR.length} — open pending PRs`}>
          <div className="stat-label">PRs Waiting Approval</div><div className="stat-num">{pendingPR.length}</div>
          <div className="muted">{autoPR.length} auto-PR from reorder level</div>
          <div className="stat-open">{role === "manager" ? "Approve / Reject →" : "View pending PRs →"}</div></Link>
      </div>
      <div className="grid grid-4 mt">
        <Link className="card stat-card stat-green" href="/finished?filter=in-stock" aria-label={`Machines In Finished Stock ${fgInStock.length} — open finished stock`}>
          <div className="stat-label">Machines In Finished Stock</div><div className="stat-num">{fgInStock.length}</div>
          <div className="muted">Serial list</div>
          <div className="stat-open">View machines, dispatch →</div></Link>
        <Link className="card stat-card stat-amber" href="/challans?filter=returnable-pending" aria-label={`Returnable Challans Pending ${pendingChallans.length} — open returnable challans`}>
          <div className="stat-label">Returnable Challans Pending</div><div className="stat-num">{pendingChallans.length}</div>
          <div className="muted">{overdueChallans.length} overdue · Job work</div>
          <div className="stat-open">View challans, receive material back →</div></Link>
        <Link className="card stat-card stat-red" href="/dispatch?filter=not-invoiced" aria-label={`Dispatched Not Invoiced ${notInvoiced.length} — open pending dispatch`}>
          <div className="stat-label">Dispatched, Not Invoiced</div><div className="stat-num">{notInvoiced.length}</div>
          <div className="muted">Pending dispatch</div>
          <div className="stat-open">View dispatches, mark invoiced →</div></Link>
        <Link className="card stat-card" href="/production?filter=open-jobs" aria-label={`Assembly Jobs Open ${openAssembly.length} — open assembly jobs`}>
          <div className="stat-label">Assembly Jobs Open</div><div className="stat-num">{openAssembly.length}</div>
          <div className="muted">Production</div>
          <div className="stat-open">View jobs, add receipt / issue →</div></Link>
      </div>

      {role !== "store_keeper" && (() => { const r = ratioCards(db); return (
      <div className="grid grid-4 mt">
        <Link className="card stat-card stat-green" href="/accounts" aria-label="Cash and bank — open accounts">
          <div className="stat-label">Cash + Bank</div><div className="stat-num">{inr(r.cash + r.bank)}</div>
          <div className="muted">Cash {inr(r.cash)} · Bank {inr(r.bank)}</div>
          <div className="stat-open">Open accounts →</div></Link>
        <Link className="card stat-card" href="/accounts" aria-label="Receivable — amount to receive">
          <div className="stat-label">Receivable</div><div className="stat-num">{inr(r.receivable)}</div>
          <div className="muted">Customer outstanding ageing</div>
          <div className="stat-open">View outstanding →</div></Link>
        <Link className="card stat-card stat-red" href="/accounts" aria-label="Payable — amount to pay">
          <div className="stat-label">Payable</div><div className="stat-num">{inr(r.payable)}</div>
          <div className="muted">Supplier payment due</div>
          <div className="stat-open">View payments due →</div></Link>
        <Link className="card stat-card stat-amber" href="/accounts" aria-label="Approve draft vouchers">
          <div className="stat-label">Draft Vouchers Awaiting Approval</div>
          <div className="stat-num">{draftSummary(db).count}</div>
          <div className="muted">{inr(draftSummary(db).total)} — accounts will update only after approval</div>
          <div className="stat-open">Approve all drafts →</div></Link>
      </div>); })()}
      {role === "manager" && (() => { const book = orderBook(db); return (
      <div className="grid grid-4 mt">
        <Link className="card stat-card" href="/sales" aria-label="Order book — open sales orders">
          <div className="stat-label">Order Book (Sales Orders)</div><div className="stat-num">{book.openCount}</div>
          <div className="muted">Pending value {inr(book.pendingValue)} · {book.overdue.length} delivery overdue</div>
          <div className="stat-open">View order book →</div></Link>
      </div>); })()}
      <div className="grid grid-4 mt">
        <Link className="card stat-card stat-amber" href="/purchase?filter=qc-pending" aria-label={`QC Pending ${qcPending.length} — gate entry done, quality check pending`}>
          <div className="stat-label">QC Pending (Gate → GRN)</div><div className="stat-num">{qcPending.length}</div>
          <div className="muted">Material arrived, quality check pending</div>
          <div className="stat-open">Run QC, create GRN →</div></Link>
      </div>

      <div className="grid grid-2 mt">
        <section className="card">
          <h2>Low stock — order soon</h2>
          {low.length === 0 ? <p className="muted">No item is below reorder level.</p> : (
            <div className="table-wrap"><table><thead><tr><th>Item</th><th>Stock</th><th>Reorder at</th></tr></thead>
            <tbody>{low.map((i) => { const s = stockOf(db, i.id); return (
              <tr key={i.id} className={s <= 0 ? "row-zero" : "row-low"}>
                <td><Link href={`/items/${i.id}`}>{i.name}</Link><div className="muted">{i.code} · Bin {i.binLocation}{i.storeNumber ? ` · ${i.storeNumber}` : ""}</div></td>
                <td><StockCell stock={s} reorder={i.reorderLevel} unit={i.unit} /></td>
                <td>{i.reorderLevel} {i.unit}</td></tr>); })}
            </tbody></table></div>)}
          <p className="mt"><Link href="/reports">Full low-stock report →</Link></p>
        </section>

        <section className="card">
          <h2>Pending deliveries</h2>
          {openPOs.length === 0 ? <p className="muted">No open purchase order.</p> : (
            <div className="table-wrap"><table><thead><tr><th>PO</th><th>Supplier / Items</th><th>Expected</th><th>Status</th></tr></thead>
            <tbody>{openPOs.map((p) => (
              <tr key={p.id} className={p.expectedDate < today ? "row-low" : ""}>
                <td><Link href={`/print/po/${p.id}`}>{p.number}</Link></td>
                <td>{supplierName(p.supplierId)}<div className="muted">{p.lines.map((l) => `${itemName(l.itemId)} (${l.receivedQty}/${l.qty})`).join(", ")}</div></td>
                <td>{fmtDate(p.expectedDate)}{p.expectedDate < today && <div className="stock-low">OVERDUE</div>}</td>
                <td><Badge tone={statusTone(p.status)}>{p.status}</Badge></td></tr>))}
            </tbody></table></div>)}
          <p className="mt"><Link href="/purchase">Go to Purchase →</Link></p>
        </section>
      </div>
    </>
  );
}
