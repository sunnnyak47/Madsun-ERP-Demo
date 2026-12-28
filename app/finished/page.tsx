"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore, uid, addLedger, stockOf } from "@/lib/store";
import { fmtDate, todayISO } from "@/lib/types";
import { Badge, Field, statusTone } from "@/components/ui";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";
import { useFilterParam } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";

export default function Finished() {
  const { db, act, role, saving } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useFilterParam();
  const item = (id: string) => db.items.find((i) => i.id === id);
  const customer = (id?: string) => db.customers.find((c) => c.id === id)?.name ?? "-";
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const fgItems = db.items.filter((i) => i.category === "Finished Good" || i.category === "Semi-Finished");

  const [f, setF] = useState({
    itemId: "", serial: "", testReport: "", testDate: todayISO(),
    warrantyStart: todayISO(), result: "Passed", alreadyInStock: false, firmId: "",
  });

  const add = () => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot add finished goods.";
    const it = d.items.find((i) => i.id === f.itemId);
    if (!it) return "Select the machine / item.";
    if (!f.serial.trim()) return "Serial number is compulsory.";
    if (!f.testReport.trim()) return "Test report number compulsory hai — bina test report machine Ready nahi hogi.";
    if (d.finishedUnits.some((u) => u.serial.toLowerCase() === f.serial.trim().toLowerCase()))
      return `Serial ${f.serial} already exists. Serial number must be unique.`;
    const passed = f.result === "Passed";
    const unit = {
      id: uid(), itemId: it.id, serial: f.serial.trim().toUpperCase(),
      testReport: f.testReport.trim(), testDate: f.testDate,
      warrantyStart: f.warrantyStart, status: (passed ? "In Stock" : "Rework") as "In Stock" | "Rework",
    };
    stampFirm(d, unit, f.firmId || undefined);
    d.finishedUnits.unshift(unit);
    if (passed && !f.alreadyInStock)
      addLedger(d, it.id, f.serial.trim().toUpperCase(), "Finished Goods", 1, 0,
        `Final testing passed, test report ${f.testReport || "-"}`);
  }), f.result === "Passed"
    ? "Machine added to finished-goods stock with serial number."
    : "Testing failed — machine sent to REWORK, not added to finished stock.");

  const reworkPass = (id: string) => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot update finished goods.";
    const u = d.finishedUnits.find((x) => x.id === id);
    if (!u || u.status !== "Rework") return "This unit is not in rework.";
    u.status = "In Stock"; u.testDate = todayISO(); u.warrantyStart = todayISO();
    addLedger(d, u.itemId, u.serial, "Finished Goods", 1, 0, "Rework completed, final testing passed");
  }), "Rework passed — machine is now in finished-goods stock.");

  const inStock = db.finishedUnits.filter((u) => u.status === "In Stock");
  const rework = db.finishedUnits.filter((u) => u.status === "Rework");
  const dispatchedUnits = db.finishedUnits.filter((u) => u.status === "Dispatched");
  const filterStatus = filter === "in-stock" ? "In Stock" : filter === "rework" ? "Rework" : filter === "dispatched" ? "Dispatched" : "";
  const shownUnits = filterStatus ? db.finishedUnits.filter((u) => u.status === filterStatus) : db.finishedUnits;

  return (
    <>
      <h1>Finished Goods — Serial Numbers</h1>
      <p className="sub">After final testing, every machine enters finished stock with its serial number, test report and warranty start.
        Failed testing goes to rework — it does not enter finished stock.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {filterStatus && <FilterBanner title={filter === "in-stock" ? "Machines In Finished Stock" : filter === "rework" ? "Machines In Rework" : "Dispatched Machines"} count={shownUnits.length} onClear={() => setFilter("")} />}

      <div className="grid grid-4">
        <Link className="card stat-card stat-green" href="/finished?filter=in-stock"><div className="stat-label">Machines In Stock</div><div className="stat-num">{inStock.length}</div><div className="stat-open">Serial list kholo →</div></Link>
        <Link className="card stat-card stat-red" href="/finished?filter=rework"><div className="stat-label">In Rework</div><div className="stat-num">{rework.length}</div><div className="stat-open">Rework list kholo →</div></Link>
        <Link className="card stat-card" href="/finished?filter=dispatched"><div className="stat-label">Dispatched</div><div className="stat-num">{dispatchedUnits.length}</div><div className="stat-open">Dispatched list kholo →</div></Link>
        <div className="card"><div className="stat-label">Finished Stock (ledger)</div>
          <div className="stat-num">{fgItems.filter((i) => i.category === "Finished Good")
            .reduce((s, i) => s + stockOf(db, i.id), 0)}</div></div>
      </div>

      <section className="card mt">
        <h2>Add machine after final testing</h2>
        <div className="form-grid">
          <Field label="Machine / Item"><select value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}>
            <option value="">Select item…</option>
            {fgItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.category})</option>)}</select></Field>
          <FirmSelect value={f.firmId} onChange={(firmId) => setF({ ...f, firmId })} label="Company / Firm (machine is company ki hai)" />
          <Field label="Serial Number *"><input value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} placeholder="e.g. HM100-2602" /></Field>
          <Field label="Test Report No. *"><input value={f.testReport} onChange={(e) => setF({ ...f, testReport: e.target.value })} /></Field>
          <Field label="Test Date"><input type="date" value={f.testDate} onChange={(e) => setF({ ...f, testDate: e.target.value })} /></Field>
          <Field label="Warranty Start"><input type="date" value={f.warrantyStart} onChange={(e) => setF({ ...f, warrantyStart: e.target.value })} /></Field>
          <Field label="Final Testing Result"><select value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}>
            <option>Passed</option><option>Failed — Rework</option></select></Field>
        </div>
        <label className="flex" style={{ alignItems: "center", gap: 8 }}>
          <input type="checkbox" style={{ width: "auto" }} checked={f.alreadyInStock}
            onChange={(e) => setF({ ...f, alreadyInStock: e.target.checked })} />
          This machine is already counted in opening stock (record serial only, do not add stock again)
        </label>
        <p className="mt"><button className="btn" disabled={saving} onClick={add}>{saving ? "Please wait…" : "Save Machine"}</button></p>
      </section>

      <section className="card mt">
        <h2>Finished goods list — by serial number{filterStatus ? ` (${filterStatus}: ${shownUnits.length})` : ""}</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Serial Number</th><th>Machine</th><th>Status</th><th>Test Report / Date</th><th>Warranty Start</th>{role === "manager" && <th>Customer</th>}<th>Dispatch Date</th><th></th></tr></thead>
          <tbody>{shownUnits.map((u) => (
            <tr key={u.id} className={u.status === "Rework" ? "row-low" : ""}>
              <td><strong>{u.serial}</strong>{u.createdBy && <div className="muted">@{u.createdBy}</div>}</td>
              <td>{item(u.itemId)?.name}</td>
              <td><Badge tone={u.status === "In Stock" ? "green" : u.status === "Rework" ? "red" : statusTone(u.status)}>{u.status}</Badge></td>
              <td>{u.testReport}<div className="muted">{fmtDate(u.testDate)}</div></td>
              <td>{fmtDate(u.warrantyStart)}</td>
              {role === "manager" && <td>{customer(u.customerId)}</td>}
              <td>{u.dispatchDate ? fmtDate(u.dispatchDate) : "-"}</td>
              <td><span className="flex">
                {u.status === "In Stock" && role === "manager" &&
                  <Link className="btn btn-sm" href={`/dispatch?serial=${encodeURIComponent(u.serial)}`}>Dispatch</Link>}
                {u.status === "Rework" &&
                  <button className="btn btn-sm" onClick={() => reworkPass(u.id)}>Rework Passed</button>}
                </span></td></tr>))}
          </tbody></table></div>
        {shownUnits.length === 0 && <p className="muted mt">{filterStatus ? `Is filter mein koi machine nahi hai (${filterStatus}).` : "No serial-numbered machine recorded yet."} Upar se final testing ke baad machine add karo.</p>}
      </section>
    </>
  );
}
