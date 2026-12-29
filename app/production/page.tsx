"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore, uid, nextNumber, addLedger, stockOf } from "@/lib/store";
import { issuedToAssembly } from "@/lib/phase2";
import { fmtDate, todayISO } from "@/lib/types";
import { Badge, Field, statusTone } from "@/components/ui";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";
import { useFilterParam, scrollToId } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";

export default function Production() {
  const { db, act, role, saving } = useStore();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useFilterParam();
  useEffect(() => { if (filter === "open-jobs") scrollToId("assembly-jobs"); }, [filter]);
  const item = (id: string) => db.items.find((i) => i.id === id);
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const madeItems = db.items.filter((i) => i.category === "Semi-Finished" || i.category === "Finished Good");

  /* BOM */
  const [bomItem, setBomItem] = useState("");
  const [bomLines, setBomLines] = useState([{ itemId: "", qty: "", kind: "Consumption" }]);
  const existingBom = db.boms.find((b) => b.itemId === bomItem);
  const loadBom = (itemId: string) => {
    setBomItem(itemId);
    const b = db.boms.find((x) => x.itemId === itemId);
    setBomLines(b ? b.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qtyPerUnit), kind: l.kind ?? "Consumption" })) : [{ itemId: "", qty: "", kind: "Consumption" }]);
  };
  const saveBom = () => done(act((d) => {
    if (!bomItem) return "Select the semi-finished / finished item first.";
    const lines = bomLines.filter((l) => l.itemId && +l.qty > 0)
      .map((l) => ({ itemId: l.itemId, qtyPerUnit: +l.qty, kind: l.kind as "Consumption" | "Byproduct" | "Packing" }));
    if (!lines.length) return "Add at least one component with quantity per unit.";
    if (lines.some((l) => l.itemId === bomItem)) return "An item cannot be its own component.";
    const b = d.boms.find((x) => x.itemId === bomItem);
    if (b) b.lines = lines; else d.boms.push({ id: uid(), itemId: bomItem, lines });
  }), "BOM saved. Production receipt will now check issue against this BOM.");

  /* Assembly job */
  const [aj, setAj] = useState({ itemId: "", qty: "", firmId: "" });
  const createAssembly = () => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot create assembly jobs.";
    const it = d.items.find((i) => i.id === aj.itemId);
    if (!it || +aj.qty <= 0) return "Select item and enter batch quantity.";
    const number = nextNumber(d, "ASM");
    const assembly = { id: uid(), number, date: todayISO(), itemId: it.id, qty: +aj.qty, status: "Open" as const };
    const stampedAssembly = stampFirm(d, assembly, aj.firmId || undefined);
    d.assemblyJobs.unshift(stampedAssembly);
    d.jobs.unshift({ id: uid(), code: number, name: `${it.name} — batch of ${aj.qty}`, customer: "Internal", status: "Open", firmId: stampedAssembly.firmId });
  }), "Assembly job created. Issue components against this job number from Issue page.");

  /* Production receipt */
  const openJobs = db.assemblyJobs.filter((a) => a.status !== "Completed");
  const shownJobs = filter === "open-jobs" ? openJobs : db.assemblyJobs;
  const [rc, setRc] = useState({ jobId: "", qty: "", confirmVariance: false });
  const [rcQty, setRcQty] = useState<Record<string, string>>({});
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideComp, setOverrideComp] = useState({ itemId: "", qty: "" });
  const rcJob = db.assemblyJobs.find((a) => a.id === (rc.jobId || openJobs[0]?.id));
  const rcBom = rcJob ? db.boms.find((b) => b.itemId === rcJob.itemId) : undefined;
  const producedOf = (jobId: string) =>
    db.productionReceipts.filter((r) => r.assemblyJobId === jobId).reduce((s, r) => s + r.qty, 0);
  const receipt = () => done(act((d) => {
    if (role === "purchase") return "Purchase role cannot create production receipts.";
    const job = d.assemblyJobs.find((a) => a.id === rcJob?.id);
    if (!job) return "Select an open assembly job.";
    const qty = +rc.qty;
    if (qty <= 0) return "Enter produced quantity.";
    const already = d.productionReceipts.filter((r) => r.assemblyJobId === job.id)
      .reduce((s, r) => s + r.qty, 0);
    if (already + qty > job.qty)
      return `${job.number}: already produced ${already}, batch is ${job.qty}. Receipt of ${qty} is more than the batch.`;
    const bom = d.boms.find((b) => b.itemId === job.itemId);
    const made = d.items.find((i) => i.id === job.itemId);
    if (made?.category === "Finished Good")
      return "A finished machine cannot be added to stock through a production receipt — enter it on the Finished Goods page with serial number + final testing.";
    if (!bom && (role !== "manager" || !overrideReason.trim()))
      return "This item has no BOM. Save the BOM first — or the Manager can record the receipt with an override reason.";
    if (!bom && (!overrideComp.itemId || +overrideComp.qty <= 0))
      return "Component consumption is compulsory even in an override receipt — enter the component and quantity used.";
    const lines = bom ? bom.lines.filter((l) => (l.kind ?? "Consumption") === "Consumption").map((l) => {
      const bomQty = l.qtyPerUnit * qty;
      const used = rcQty[l.itemId] === undefined ? bomQty : +rcQty[l.itemId] || 0;
      return { itemId: l.itemId, qtyUsed: used, bomQty, issuedQty: issuedToAssembly(d, job.id, l.itemId) };
    }) : [{ itemId: overrideComp.itemId, qtyUsed: +overrideComp.qty, bomQty: 0, issuedQty: issuedToAssembly(d, job.id, overrideComp.itemId) }];
    const variance = lines.filter((l) => Math.abs(l.qtyUsed - l.bomQty) > 1e-9);
    if (variance.length && !rc.confirmVariance)
      return "WARNING — component use differs from BOM: " + variance.map((l) =>
        `${item(l.itemId)?.name} used ${l.qtyUsed}, BOM says ${l.bomQty}`).join("; ") +
        ". Tick 'I confirm the variance' and save again if this is correct.";
    // Net stock effect: components already issued to this job reduced stock
    // at issue time, so receipt only moves the difference. Total component
    // reduction always equals qtyUsed — never double-counted.
    const number = nextNumber(d, "PRD");
    for (const l of lines) {
      const net = l.qtyUsed - l.issuedQty;
      const comp = d.items.find((i) => i.id === l.itemId);
      if (net > 0 && stockOf(d, l.itemId) < net)
        return `Not enough stock of ${comp?.name}: need ${net} more ${comp?.unit}, available ${stockOf(d, l.itemId)}. Receipt blocked.`;
    }
    for (const l of lines) {
      const net = l.qtyUsed - l.issuedQty;
      if (net > 0) addLedger(d, l.itemId, number, "Production Receipt", 0, net, `${job.number} component consumption`);
      if (net < 0) addLedger(d, l.itemId, number, "Production Receipt", -net, 0, `${job.number} unused component returned`);
    }
    addLedger(d, job.itemId, number, "Production Receipt", qty, 0, `${job.number} sub-assembly produced`);
    d.productionReceipts.unshift({
      id: uid(), number, date: todayISO(), assemblyJobId: job.id, itemId: job.itemId, qty, lines,
      varianceNote: variance.length ? variance.map((l) => `${item(l.itemId)?.name}: used ${l.qtyUsed} vs BOM ${l.bomQty}`).join("; ") : undefined,
      overrideReason: bom ? undefined : overrideReason.trim(),
    });
    job.status = already + qty >= job.qty ? "Completed" : "In Progress";
    const linked = d.jobs.find((j) => j.code === job.number);
    if (linked) linked.status = job.status === "Completed" ? "Completed" : "In Progress";
  }), "Production receipt saved — component stock reduced, sub-assemblies added to semi-finished stock.");

  return (
    <>
      <h1>Production — BOM, Assembly &amp; Receipt</h1>
      <p className="sub">Enter the BOM once (what one sub-assembly / machine needs). Each batch gets an assembly job number,
        components are issued against it, and the production receipt adds sub-assemblies to stock.
        If component use differs from BOM, the system warns before saving.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      <div className="alert alert-info">
        <strong>Factory Board + Yield/Leakage:</strong> which job is stuck where, machine target vs
        actual, operator figures and material issued above BOM in ₹ —{" "}
        <a href="/control#factory">View in Owner Control →</a>
      </div>
      {filter === "open-jobs" && <FilterBanner title="Assembly Jobs Open" count={shownJobs.length} onClear={() => setFilter("")} />}

      <div className="grid grid-2">
        <section className="card">
          <h2>1. Bill of Material (BOM)</h2>
          <div className="form-grid">
            <Field label="Semi-finished / Finished Item"><select value={bomItem} onChange={(e) => loadBom(e.target.value)}>
              <option value="">Select item…</option>
              {madeItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.category})</option>)}</select></Field>
          </div>
          {existingBom && <p className="muted">BOM exists — saving will update it.</p>}
          {bomLines.map((l, idx) => (
            <div className="form-grid" key={idx}>
              <Field label={`Component ${idx + 1}`}><select value={l.itemId} onChange={(e) => { const c = [...bomLines]; c[idx].itemId = e.target.value; setBomLines(c); }}>
                <option value="">Select component…</option>
                {db.items.filter((i) => i.id !== bomItem).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
              <Field label={`Qty per 1 unit${l.itemId ? ` (${item(l.itemId)?.unit})` : ""}`}>
                <input type="number" inputMode="decimal" min="0" step="any" value={l.qty} onChange={(e) => { const c = [...bomLines]; c[idx].qty = e.target.value; setBomLines(c); }} /></Field>
              <Field label="Type — raw consumed / scrap added / bags consumed">
                <select value={l.kind} onChange={(e) => { const c = [...bomLines]; c[idx].kind = e.target.value; setBomLines(c); }}>
                  <option value="Consumption">Consumption — raw material deducted automatically</option>
                  <option value="Byproduct">Byproduct — scrap/dust added automatically</option>
                  <option value="Packing">Packing — bags deducted automatically</option>
                </select></Field>
            </div>))}
          <div className="flex">
            <button className="btn btn-ghost" onClick={() => setBomLines([...bomLines, { itemId: "", qty: "", kind: "Consumption" }])}>+ Add component</button>
            <button className="btn" disabled={saving} onClick={saveBom}>{saving ? "Please wait…" : "Save BOM"}</button>
          </div>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>BOM — components per unit</th></tr></thead>
            <tbody>{db.boms.map((b) => (
              <tr key={b.id}><td><strong>{item(b.itemId)?.name}</strong></td>
                <td>{b.lines.map((l) => `${item(l.itemId)?.name} × ${l.qtyPerUnit} ${item(l.itemId)?.unit}${l.kind === "Byproduct" ? " (byproduct added)" : l.kind === "Packing" ? " (packing deducted)" : ""}`).join(" · ")}</td></tr>))}
            </tbody></table></div>
          {db.boms.length === 0 && <p className="muted">No BOM yet.</p>}
        </section>

        <section className="card" id="assembly-jobs">
          <h2>2. Assembly Job (batch){filter === "open-jobs" ? ` — open (${shownJobs.length})` : ""}</h2>
          <div className="form-grid">
            <Field label="Item to make"><select value={aj.itemId} onChange={(e) => setAj({ ...aj, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {madeItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
            <FirmSelect value={aj.firmId} onChange={(firmId) => setAj({ ...aj, firmId })} />
            <Field label="Batch Quantity"><input type="number" inputMode="decimal" min="0" value={aj.qty} onChange={(e) => setAj({ ...aj, qty: e.target.value })} placeholder="e.g. 10" /></Field>
          </div>
          <button className="btn" disabled={saving} onClick={createAssembly}>{saving ? "Please wait…" : "Create Assembly Job"}</button>
          <p className="muted">Then issue bearings / seals / shaft etc. from <Link href="/issue">Issue page</Link> against this job number.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Assembly Job</th><th>Item</th><th>Batch</th><th>Produced</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{shownJobs.map((a) => (
              <tr key={a.id}><td><strong>{a.number}</strong><div className="muted">{fmtDate(a.date)}{a.createdBy ? ` · @${a.createdBy}` : ""}</div></td>
                <td>{item(a.itemId)?.name}</td><td>{a.qty}</td><td>{producedOf(a.id)}</td>
                <td><Badge tone={statusTone(a.status)}>{a.status}</Badge></td>
                <td>{a.status !== "Completed" && <span className="flex">
                  <Link className="btn btn-sm btn-ghost" href={`/issue?job=${encodeURIComponent(a.id)}`}>Issue Components</Link>
                  {role !== "purchase" && <button className="btn btn-sm" onClick={() => { setRc({ ...rc, jobId: a.id }); setRcQty({}); scrollToId("production-receipt"); setMsg(`${a.number} selected — enter the produced quantity in Production Receipt below.`); }}>Production Receipt</button>}
                </span>}</td></tr>))}
            </tbody></table></div>
          {shownJobs.length === 0 && <p className="muted mt">{filter === "open-jobs" ? "No assembly job is open — all are complete. Create a new batch above." : "No assembly job yet."}</p>}
        </section>

        <section className="card" id="production-receipt">
          <h2>3. Production Receipt (fitting done)</h2>
          {openJobs.length === 0 ? <p className="muted">No open assembly job. Create one first.</p> : (<>
            <div className="form-grid">
              <Field label="Assembly Job"><select value={rc.jobId} onChange={(e) => { setRc({ ...rc, jobId: e.target.value }); setRcQty({}); }}>
                <option value="">Select assembly job…</option>
                {openJobs.map((a) => <option key={a.id} value={a.id}>{a.number} — {item(a.itemId)?.name} (batch {a.qty}, produced {producedOf(a.id)})</option>)}</select></Field>
              <Field label="Produced Quantity"><input type="number" inputMode="decimal" min="0" value={rc.qty}
                onChange={(e) => setRc({ ...rc, qty: e.target.value })} /></Field>
            </div>
            {rcJob && item(rcJob.itemId)?.category === "Finished Good" && <div className="alert alert-error">This is a finished machine — stock entry is done from the Finished Goods page with serial number + final testing, not through a production receipt.</div>}
            {rcJob && !rcBom && <><div className="alert alert-error">No BOM for {item(rcJob.itemId)?.name}. Receipt is blocked — save the BOM first{role === "manager" ? ", or enter the Manager override reason + component consumption below" : " (the Manager can override)"}.</div>
              {role === "manager" && <div className="form-grid">
                <Field label="Manager Override Reason *"><input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Why receipt without BOM?" /></Field>
                <Field label="Component Consumed *"><select value={overrideComp.itemId} onChange={(e) => setOverrideComp({ ...overrideComp, itemId: e.target.value })}>
                  <option value="">Select component…</option>
                  {db.items.filter((i) => !i.deleted && i.id !== rcJob.itemId).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}</select></Field>
                <Field label="Component Qty Used *"><input type="number" inputMode="decimal" min="0" step="any" value={overrideComp.qty} onChange={(e) => setOverrideComp({ ...overrideComp, qty: e.target.value })} /></Field>
              </div>}</>}
            {rcJob && rcBom && (+rc.qty > 0) && rcBom.lines.filter((l) => (l.kind ?? "Consumption") === "Consumption").map((l) => {
              const bomQty = l.qtyPerUnit * +rc.qty;
              const issued = issuedToAssembly(db, rcJob.id, l.itemId);
              return (
                <div className="form-grid" key={l.itemId}>
                  <Field label={`${item(l.itemId)?.name} — BOM needs ${bomQty} ${item(l.itemId)?.unit}, issued to job ${issued}`}>
                    <input type="number" inputMode="decimal" min="0" step="any" value={rcQty[l.itemId] ?? String(bomQty)}
                      onChange={(e) => setRcQty({ ...rcQty, [l.itemId]: e.target.value })} /></Field>
                </div>);
            })}
            <label className="flex" style={{ alignItems: "center", gap: 8 }}>
              <input type="checkbox" style={{ width: "auto" }} checked={rc.confirmVariance}
                onChange={(e) => setRc({ ...rc, confirmVariance: e.target.checked })} />
              I confirm the variance (component use differs from BOM)
            </label>
            <p className="mt"><button className="btn" disabled={saving} onClick={receipt}>{saving ? "Please wait…" : "Save Production Receipt"}</button></p>
          </>)}
          <div className="table-wrap mt"><table>
            <thead><tr><th>Receipt</th><th>Assembly Job</th><th>Produced</th><th>Components Used</th></tr></thead>
            <tbody>{db.productionReceipts.map((r) => (
              <tr key={r.id}><td><strong>{r.number}</strong><div className="muted">{fmtDate(r.date)}{r.createdBy ? ` · @${r.createdBy}` : ""}</div></td>
                <td>{db.assemblyJobs.find((a) => a.id === r.assemblyJobId)?.number}</td>
                <td>{item(r.itemId)?.name} × {r.qty}</td>
                <td>{r.lines.map((l) => `${item(l.itemId)?.name} ${l.qtyUsed}/${l.bomQty}`).join(" · ")}
                  {r.varianceNote && <div className="stock-low">Variance: {r.varianceNote}</div>}</td></tr>))}
            </tbody></table></div>
          {db.productionReceipts.length === 0 && <p className="muted">No production receipt yet.</p>}
        </section>
      </div>
    </>
  );
}
