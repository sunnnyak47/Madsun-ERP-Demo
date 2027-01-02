"use client";
import Link from "next/link";
import { useStore, stockOf, poPendingQty } from "@/lib/store";
import { fmtDate, inr, isOpenPO, todayISO } from "@/lib/types";
import { challanBill } from "@/lib/bills";
import { Badge, StockCell, statusTone } from "@/components/ui";
import PageTabs from "@/components/PageTabs";
import { BurningLoss, Energy } from "@/components/ForgingSections";

import { downloadCSV, downloadXLSX } from "@/lib/xlsx";
function ExportButtons({ name, rows }: { name: string; rows: () => (string | number)[][] }) {
  return <span className="flex">
    <button className="btn btn-sm btn-ghost" onClick={() => downloadXLSX(name, name.replace(/\.csv$/, ""), rows())}>Export Excel (.xlsx)</button>
    <button className="btn btn-sm btn-ghost" onClick={() => downloadCSV(name, rows())}>CSV</button>
  </span>;
}

export default function ReportsPage() {
  return <PageTabs title="Reports" tabs={[
    { key: "all", label: "Reports", view: <Reports /> },
    { key: "burning", label: "Burning loss", view: <BurningLoss /> },
    { key: "energy", label: "Fuel and power", view: <Energy /> },
  ]} />;
}

function Reports() {
  const { db, role } = useStore();
  const showValue = role !== "store_keeper";
  const isManager = role === "manager";
  const today = todayISO();
  const low = db.items.filter((i) => stockOf(db, i.id) <= i.reorderLevel);
  const openPOs = db.pos.filter((p) => isOpenPO(p));
  const item = (id: string) => db.items.find((i) => i.id === id);
  const supplier = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? "-";
  const totalValue = db.items.reduce((s, i) => s + stockOf(db, i.id) * i.rate, 0);
  const customer = (id?: string) => db.customers.find((c) => c.id === id)?.name ?? "-";
  // Phase 2 reports
  const consumableByDept = new Map<string, { dept: string; itemId: string; qty: number }>();
  for (const m of db.movements.filter((x) => x.type === "Consumable Issue")) {
    const key = (m.department ?? "-") + "|" + m.itemId;
    const cur = consumableByDept.get(key) ?? { dept: m.department ?? "-", itemId: m.itemId, qty: 0 };
    cur.qty += m.qty; consumableByDept.set(key, cur);
  }
  const months = new Map<string, { purchase: number; issue: number }>();
  for (const e of db.ledger) {
    const key = e.date.slice(0, 7);
    const cur = months.get(key) ?? { purchase: 0, issue: 0 };
    const rate = item(e.itemId)?.rate ?? 0;
    if (e.type === "GRN") cur.purchase += e.qtyIn * rate;
    if (/issue/i.test(e.type)) cur.issue += e.qtyOut * rate;
    months.set(key, cur);
  }
  const monthRows = [...months.entries()].sort().reverse();

  const jobConsumption = new Map<string, { job: string; itemId: string; issued: number; returned: number }>();
  for (const m of db.movements) {
    if (!m.jobId) continue;
    const jobRec = db.jobs.find((j) => j.id === m.jobId);
    const job = jobRec ? `${jobRec.code} — ${jobRec.name}` : (m.jobId.startsWith("AJ:") ? db.assemblyJobs.find((a) => a.id === m.jobId!.slice(3))?.number ?? "-" : "-");
    const key = job + "|" + m.itemId;
    const cur = jobConsumption.get(key) ?? { job, itemId: m.itemId, issued: 0, returned: 0 };
    if (m.type === "Material Issue" || m.type === "Consumable Issue") cur.issued += m.qty;
    if (m.type === "Return to Store") cur.returned += m.qty;
    jobConsumption.set(key, cur);
  }
  const jobRows = [...jobConsumption.values()].sort((a, b) => a.job.localeCompare(b.job));
  const pendingDebit = [
    ...db.rejections.filter((r) => !r.debitNoteNumber).map((r) => ({ doc: r.number, date: r.date, party: supplier(db.pos.find((x) => x.id === r.poId)?.supplierId ?? ""), detail: r.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", "), challan: r.challanId ? db.challans.find((c) => c.id === r.challanId)?.number : "Pending" })),
    ...db.purchaseReturns.filter((r) => !r.debitNoteNumber).map((r) => ({ doc: r.number, date: r.date, party: supplier(r.supplierId), detail: r.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", "), challan: r.challanId ? db.challans.find((c) => c.id === r.challanId)?.number : "Pending" })),
  ];
  const pendingMachining = db.challans.filter((c) => c.purpose === "Job Work" && !challanBill(db, c));

  const pendingChallans = (db.challans ?? []).filter((c) => c.kind === "Returnable" && c.status !== "Closed");
  const notInvoiced = (db.dispatches ?? []).filter((d) => !d.invoiced);
  const billPending = db.grns.filter((g) => !g.billReceived);

  return (
    <>
      <p className="sub">Store, production, dispatch and accounts-proof reports. CSV opens directly in Excel.</p>
      <div className="alert alert-info">
        Owner reports — What Is Stuck Today, Money Held Outside, Rate Increases, Idle Money,
        Stockout Shield — are available together on the <a href="/control">Owner Control page</a>.
      </div>

      <section className="card">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Items below reorder level ({low.length})</h2>
          <ExportButtons name={"low-stock.csv"} rows={() => [["Item Code", "Item", "Stock", "Unit", "Reorder Level", "Reorder Qty", "Delivery Days", "Bin", "Store Number"],
             ...low.map((i) => [i.code, i.name, stockOf(db, i.id), i.unit, i.reorderLevel, i.reorderQty, i.deliveryDays, i.binLocation, i.storeNumber ?? ""])]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Item</th><th>Stock</th><th>Reorder At</th><th>Suggested Order</th><th>Delivery Time</th><th>Bin</th><th>Store Number</th></tr></thead>
          <tbody>{low.map((i) => { const s = stockOf(db, i.id); return (
            <tr key={i.id} className={s <= 0 ? "row-zero" : "row-low"}>
              <td><Link href={`/items/${i.id}`}>{i.name}</Link><div className="muted">{i.code}</div></td>
              <td><StockCell stock={s} reorder={i.reorderLevel} unit={i.unit} /></td>
              <td>{i.reorderLevel} {i.unit}</td><td>{Math.max(i.reorderQty, i.moq)} {i.unit}</td>
              <td>{i.deliveryDays} days</td><td>{i.binLocation}</td><td>{i.storeNumber || "-"}</td></tr>); })}
          </tbody></table></div>
        {low.length === 0 && <p className="muted">Nothing below reorder level.</p>}
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Pending purchase orders ({openPOs.length})</h2>
          <ExportButtons name={"pending-po.csv"} rows={() => [["PO", "Supplier", "Item", "Ordered", "Received", "Pending", "Expected", "Status"],
             ...openPOs.flatMap((p) => p.lines.map((l) => [p.number, supplier(p.supplierId), item(l.itemId)?.name ?? "", l.qty, l.receivedQty, l.qty - l.receivedQty, p.expectedDate, p.status]))]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>PO</th><th>Supplier</th><th>Items (received / ordered)</th><th>Pending Qty</th><th>Expected</th><th>Status</th></tr></thead>
          <tbody>{openPOs.map((p) => (
            <tr key={p.id} className={p.expectedDate < today ? "row-low" : ""}>
              <td><Link href={`/print/po/${p.id}`}>{p.number}</Link></td><td>{supplier(p.supplierId)}</td>
              <td>{p.lines.map((l) => `${item(l.itemId)?.name} (${l.receivedQty}/${l.qty})`).join(", ")}</td>
              <td>{poPendingQty(p)}</td>
              <td>{fmtDate(p.expectedDate)}{p.expectedDate < today && <div className="stock-low">OVERDUE</div>}</td>
              <td><Badge tone={statusTone(p.status)}>{p.status}</Badge></td></tr>))}
          </tbody></table></div>
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Current stock{showValue ? ` with value — total ${inr(totalValue)}` : ""}</h2>
          <ExportButtons name={"current-stock.csv"} rows={() => [["Item Code", "Item", "Category", "Stock", "Unit", "Rate", "Value", "Bin", "Store Number"],
             ...db.items.map((i) => [i.code, i.name, i.category, stockOf(db, i.id), i.unit, i.rate, stockOf(db, i.id) * i.rate, i.binLocation, i.storeNumber ?? ""])]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Item</th><th>Category</th><th>Bin</th><th>Store Number</th><th>Stock</th><th>Rate</th><th className="right">Value</th></tr></thead>
          <tbody>{db.items.map((i) => { const s = stockOf(db, i.id); return (
            <tr key={i.id}><td><Link href={`/items/${i.id}`}>{i.name}</Link></td><td>{i.category}</td><td>{i.binLocation}</td><td>{i.storeNumber || "-"}</td>
              <td><StockCell stock={s} reorder={i.reorderLevel} unit={i.unit} /></td><td>{inr(i.rate)}</td>
              <td className="right">{inr(s * i.rate)}</td></tr>); })}
          </tbody></table></div>
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Consumable usage by department</h2>
          <ExportButtons name={"consumable-by-department.csv"} rows={() => [["Department", "Item", "Qty Issued", "Unit", "Value"],
             ...[...consumableByDept.values()].map((x) => [x.dept, item(x.itemId)?.name ?? "", x.qty, item(x.itemId)?.unit ?? "", x.qty * (item(x.itemId)?.rate ?? 0)])]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Department</th><th>Item</th><th>Qty Issued</th><th className="right">Value</th></tr></thead>
          <tbody>{[...consumableByDept.values()].map((x, i) => (
            <tr key={i}><td>{x.dept}</td><td>{item(x.itemId)?.name}</td>
              <td>{x.qty} {item(x.itemId)?.unit}</td><td className="right">{inr(x.qty * (item(x.itemId)?.rate ?? 0))}</td></tr>))}
          </tbody></table></div>
        {consumableByDept.size === 0 && <p className="muted">No consumable issue yet.</p>}
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Monthly purchase &amp; issue summary</h2>
          <ExportButtons name={"monthly-summary.csv"} rows={() => [["Month", "Purchase Value (GRN)", "Issue Value"],
             ...monthRows.map(([m, v]) => [m, Math.round(v.purchase), Math.round(v.issue)])]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Month</th><th className="right">Purchase Value (GRN)</th><th className="right">Issue Value</th></tr></thead>
          <tbody>{monthRows.map(([m, v]) => (
            <tr key={m}><td>{m}</td><td className="right">{inr(v.purchase)}</td><td className="right">{inr(v.issue)}</td></tr>))}
          </tbody></table></div>
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Pending returnable challans ({pendingChallans.length})</h2>
          <ExportButtons name={"pending-challans.csv"} rows={() => [["Challan", "Date", "Party", "Purpose", "Item", "Sent", "Returned", "Scrapped", "Pending", "Expected Return"],
             ...pendingChallans.flatMap((c) => c.lines.map((l) => [c.number, c.date, c.partyName, c.purpose,
               item(l.itemId)?.name ?? "", l.qty, l.returnedQty, l.scrappedQty,
               l.qty - l.returnedQty - l.scrappedQty, c.expectedReturnDate]))]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Challan</th><th>Party / Purpose</th><th>Item Pending</th><th>Expected Return</th><th>Status</th></tr></thead>
          <tbody>{pendingChallans.map((c) => (
            <tr key={c.id} className={c.expectedReturnDate < today ? "row-low" : ""}>
              <td>{c.number}<div className="muted">{fmtDate(c.date)}</div></td>
              <td>{c.partyName}<div className="muted">{c.purpose}</div></td>
              <td>{c.lines.map((l) => `${item(l.itemId)?.name}: ${l.qty - l.returnedQty - l.scrappedQty} pending`).join(" · ")}</td>
              <td>{fmtDate(c.expectedReturnDate)}{c.expectedReturnDate < today && <div className="stock-low">OVERDUE</div>}</td>
              <td><Badge tone={statusTone(c.status)}>{c.status}</Badge></td></tr>))}
          </tbody></table></div>
        {pendingChallans.length === 0 && <p className="muted">No pending returnable challan.</p>}
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Finished goods by serial number</h2>
          <ExportButtons name={"finished-goods.csv"} rows={() => [["Serial", "Machine", "Status", "Test Report", "Warranty Start", "Customer", "Dispatch Date"],
             ...(db.finishedUnits ?? []).map((u) => [u.serial, item(u.itemId)?.name ?? "", u.status,
               u.testReport, u.warrantyStart, customer(u.customerId), u.dispatchDate ?? ""])]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Serial</th><th>Machine</th><th>Status</th>{isManager && <th>Customer</th>}<th>Dispatch Date</th></tr></thead>
          <tbody>{(db.finishedUnits ?? []).map((u) => (
            <tr key={u.id}><td><strong>{u.serial}</strong></td><td>{item(u.itemId)?.name}</td>
              <td><Badge tone={u.status === "In Stock" ? "green" : u.status === "Rework" ? "red" : "grey"}>{u.status}</Badge></td>
              {isManager && <td>{customer(u.customerId)}</td>}<td>{u.dispatchDate ? fmtDate(u.dispatchDate) : "-"}</td></tr>))}
          </tbody></table></div>
        {(db.finishedUnits ?? []).length === 0 && <p className="muted">No finished machine recorded yet.</p>}
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Dispatched but not yet invoiced ({notInvoiced.length}) — for Accounts</h2>
          <ExportButtons name={"dispatched-not-invoiced.csv"} rows={() => [["Dispatch Note", "Date", "Customer", "Order", "Item", "Qty", "Serials", "Transporter", "LR", "Vehicle"],
             ...notInvoiced.flatMap((d) => d.lines.map((l) => [d.number, d.date, customer(d.customerId),
               d.orderNumber, item(l.itemId)?.name ?? "", l.qty, l.serials.join(" "), d.transporter, d.lrNumber, d.vehicle]))]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Dispatch Note</th>{isManager ? <th>Customer / Order</th> : <th>Order</th>}<th>Items / Serials</th><th>Transport</th></tr></thead>
          <tbody>{notInvoiced.map((d) => (
            <tr key={d.id} className="row-low"><td>{d.number}<div className="muted">{fmtDate(d.date)}</div></td>
              {isManager ? <td>{customer(d.customerId)}<div className="muted">Order {d.orderNumber}</div></td> : <td>Order {d.orderNumber}</td>}
              <td>{d.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}${l.serials.length ? " (" + l.serials.join(", ") + ")" : ""}`).join(" · ")}</td>
              <td>{d.transporter}<div className="muted">LR {d.lrNumber} · {d.vehicle}</div></td></tr>))}
          </tbody></table></div>
        {notInvoiced.length === 0 && <p className="muted">Every dispatch is invoiced.</p>}
      </section>

      <section className="card mt">
        <div className="flex" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>GRN received, supplier bill not received ({billPending.length}) — for Accounts</h2>
          <ExportButtons name={"grn-bill-not-received.csv"} rows={() => [["GRN", "Date", "PO", "Supplier", "Item", "Accepted Qty"],
             ...billPending.flatMap((g) => g.lines.map((l) => [g.number, g.date,
               db.pos.find((p) => p.id === g.poId)?.number ?? "",
               supplier(db.pos.find((p) => p.id === g.poId)?.supplierId ?? ""),
               item(l.itemId)?.name ?? "", l.acceptedQty]))]} />
        </div>
        <div className="table-wrap mt"><table>
          <thead><tr><th>GRN</th><th>PO / Supplier</th><th>Accepted Items</th></tr></thead>
          <tbody>{billPending.map((g) => (
            <tr key={g.id} className="row-low"><td>{g.number}<div className="muted">{fmtDate(g.date)}</div></td>
              <td>{db.pos.find((p) => p.id === g.poId)?.number} · {supplier(db.pos.find((p) => p.id === g.poId)?.supplierId ?? "")}</td>
              <td>{g.lines.map((l) => `${item(l.itemId)?.name} × ${l.acceptedQty}`).join(" · ")}</td></tr>))}
          </tbody></table></div>
        {billPending.length === 0 && <p className="muted">Every GRN bill is received.</p>}
        <p className="muted mt">Mark bills received from Purchase page, invoices from Dispatch page.</p>
      </section>

      <div className="card">
        <div className="flex" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Job-Wise Material Consumption (per job / machine)</h2>
          <ExportButtons name="job-wise-consumption.csv" rows={() => [["Job / Machine", "Item", "Code", "Issued", "Returned", "Net Consumed", "Unit", ...(showValue ? ["Value"] : [])],
            ...jobRows.map((r) => [r.job, item(r.itemId)?.name ?? "", item(r.itemId)?.code ?? "", r.issued, r.returned, r.issued - r.returned, item(r.itemId)?.unit ?? "", ...(showValue ? [(r.issued - r.returned) * (item(r.itemId)?.rate ?? 0)] : [])])]} /></div>
        {jobRows.length === 0 ? <p className="muted">No job-wise issue yet.</p> :
        <div className="table-wrap mt"><table>
          <thead><tr><th>Job / Machine</th><th>Item</th><th>Issued</th><th>Returned</th><th>Net Consumed</th>{showValue && <th>Value</th>}</tr></thead>
          <tbody>{jobRows.map((r, i) => <tr key={i}><td><strong>{r.job}</strong></td>
            <td>{item(r.itemId)?.name}<div className="muted">{item(r.itemId)?.code}</div></td>
            <td>{r.issued}</td><td>{r.returned}</td><td><strong>{r.issued - r.returned} {item(r.itemId)?.unit}</strong></td>
            {showValue && <td>{inr((r.issued - r.returned) * (item(r.itemId)?.rate ?? 0))}</td>}</tr>)}</tbody>
        </table></div>}
      </div>
      <div className="grid-2">
        <div className="card">
          <div className="flex" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Pending Debit Notes (Accounts)</h2>
            <ExportButtons name="pending-debit-notes.csv" rows={() => [["Document", "Date", "Supplier", "Material", "Return Challan"],
              ...pendingDebit.map((r) => [r.doc, r.date, r.party, r.detail, r.challan ?? "Pending"])]} /></div>
          {pendingDebit.length === 0 ? <p className="muted">All debit notes have been created.</p> :
          <div className="table-wrap mt"><table>
            <thead><tr><th>Document</th><th>Supplier</th><th>Material</th><th>Challan</th></tr></thead>
            <tbody>{pendingDebit.map((r, i) => <tr key={i}><td>{r.doc}<div className="muted">{fmtDate(r.date)}</div></td>
              <td>{r.party}</td><td>{r.detail}</td><td>{r.challan}</td></tr>)}</tbody>
          </table></div>}
        </div>
        <div className="card">
          <div className="flex" style={{ justifyContent: "space-between" }}><h2 style={{ margin: 0 }}>Pending Machining Bills (Job Work)</h2>
            <ExportButtons name="pending-machining-bills.csv" rows={() => [["Challan", "Date", "Job Worker", "Material", "Status"],
              ...pendingMachining.map((c) => [c.number, c.date, c.partyName, c.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", "), c.status])]} /></div>
          {pendingMachining.length === 0 ? <p className="muted">All machining bills have been received.</p> :
          <div className="table-wrap mt"><table>
            <thead><tr><th>Challan</th><th>Job Worker</th><th>Material</th><th>Status</th></tr></thead>
            <tbody>{pendingMachining.map((c) => <tr key={c.id}><td>{c.number}<div className="muted">{fmtDate(c.date)}</div></td>
              <td>{c.partyName}</td><td>{c.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", ")}</td><td>{c.status}</td></tr>)}</tbody>
          </table></div>}
        </div>
      </div>
    </>
  );
}
