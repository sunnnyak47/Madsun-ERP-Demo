"use client";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO } from "@/lib/types";
import { Badge, Field } from "@/components/ui";
import ForgingModules from "@/components/ForgingModules";
import { diesFor } from "@/lib/shop-floor";
import {
  addGrade, bomForgingCalc, correctBillGrade, gradeLabel, gradeStockOf,
  gradeStockSummary, gstr2bMatch, importGstr2b, itemStockOf,
  parseGstr2bCsv, parseGstr2bJson, parseGstr2bRows, postForgingBatch,
  recordGradeReturn, recordGradeSale, transferGradeQuality,
  transferGradeToScrap, weightBalance,
} from "@/lib/forging";

/**
 * Forging Pack — ek production entry (700 kg wala), batch A/B/C/D/E
 * grade, rejection resale/return, packing bori, bill correction,
 * GSTR-2B match. Sab accounting se interconnected: har entry par
 * journal/invoice draft banta hai, Manager Accounts mein approve karta hai.
 */
export default function ForgingPage() {
  const { db, act, role, saving, user } = useStore();
  const isManager = role === "manager";
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const item = (id: string) => db.items.find((i) => i.id === id);
  const grades = (db.grades ?? []).filter((g) => !g.deleted);
  const rawItems = db.items.filter((i) => !i.deleted && /kg/i.test(i.unit));
  const outputItems = db.items.filter((i) => !i.deleted &&
    (i.category === "Semi-Finished" || i.category === "Finished Good"));
  const scrapItems = db.items.filter((i) => !i.deleted && /kg/i.test(i.unit));
  const packingItems = db.items.filter((i) => !i.deleted && i.category === "Bought-Out");

  /* ---- Production ek entry ---- */
  const [p, setP] = useState({
    rawItemId: "", issueKg: "700", outputItemId: "",
    scrapItemId: "", scrapKg: "", dustItemId: "", dustKg: "",
    burningLossKg: "", machine: "", operator: "", confirmVariance: false,
    heatNumber: "", dieId: "", shift: "Day",
  });
  const [gradeQty, setGradeQty] = useState<Record<string, string>>({});
  const outputItem = item(p.outputItemId);
  const outputs = grades
    .map((g) => ({ gradeId: g.id, qty: +(gradeQty[g.id] || 0) }))
    .filter((o) => o.qty > 0);
  const bal = weightBalance({
    rawItemId: p.rawItemId, issueKg: +p.issueKg || 0,
    outputItemId: p.outputItemId, outputs,
    scrapKg: +p.scrapKg || 0, dustKg: +p.dustKg || 0,
    burningLossKg: p.burningLossKg === "" ? undefined : +p.burningLossKg,
  }, outputItem?.weightPerPieceKg ?? 0);
  const totalPieces = outputs.reduce((s, o) => s + o.qty, 0);
  const bomCalc = useMemo(
    () => bomForgingCalc(db, p.outputItemId, totalPieces),
    [db, p.outputItemId, totalPieces]);
  const saveBatch = () => done(act((d) => {
    const r = postForgingBatch(d, {
      rawItemId: p.rawItemId, issueKg: +p.issueKg, outputItemId: p.outputItemId,
      outputs,
      scrapItemId: p.scrapItemId || undefined, scrapKg: +p.scrapKg || 0,
      dustItemId: p.dustItemId || undefined, dustKg: +p.dustKg || 0,
      burningLossKg: p.burningLossKg === "" ? undefined : +p.burningLossKg,
      confirmVariance: p.confirmVariance,
      machine: p.machine || undefined, operator: p.operator || undefined,
      heatNumber: p.heatNumber || undefined, dieId: p.dieId || undefined,
      shift: p.shift || undefined,
      createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Batch saved — raw material deducted, grade stock added, scrap/dust in stock, bags deducted; approve the accounting journal draft in Accounts.");

  /* ---- Grade sale / return / transfer ---- */
  const [s, setS] = useState({
    customerId: "", itemId: "", gradeId: "", qty: "", rate: "",
    vehicle: "", transporter: "",
  });
  const saleGrade = grades.find((g) => g.id === s.gradeId);
  const saveSale = () => done(act((d) => {
    if (!isManager) return "Only the Manager records grade sales (the Manager selects the customer).";
    const r = recordGradeSale(d, {
      customerId: s.customerId, itemId: s.itemId, gradeId: s.gradeId,
      qty: +s.qty, rate: s.rate === "" ? undefined : +s.rate,
      vehicle: s.vehicle, transporter: s.transporter, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Sale recorded — dispatch created, stock deducted from the same grade, bag counting on the dispatch, tax invoice created (print it from the Dispatch page), voucher draft in Accounts.");
  const [ret, setRet] = useState({ qty: "", reason: "" });
  const saveReturn = () => done(act((d) => {
    if (!isManager) return "Only the Manager records sales returns.";
    const r = recordGradeReturn(d, {
      customerId: s.customerId, itemId: s.itemId, gradeId: s.gradeId,
      qty: +ret.qty, rate: s.rate === "" ? undefined : +s.rate,
      reason: ret.reason, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Material added back to stock; approve the credit note draft in Accounts.");
  const [tr, setTr] = useState({
    itemId: "", fromGradeId: "", toGradeId: "", qty: "", reason: "",
    scrapItemId: "", scrapRate: "",
  });
  const saveQuality = () => done(act((d) => {
    const r = transferGradeQuality(d, {
      itemId: tr.itemId, fromGradeId: tr.fromGradeId, toGradeId: tr.toGradeId,
      qty: +tr.qty, reason: tr.reason, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Quality transfer done — stock moved to the rejection grade; downgrade loss draft in Accounts.");
  const saveScrap = () => done(act((d) => {
    const r = transferGradeToScrap(d, {
      itemId: tr.itemId, gradeId: tr.fromGradeId, qty: +tr.qty,
      scrapItemId: tr.scrapItemId,
      scrapRatePerKg: tr.scrapRate === "" ? undefined : +tr.scrapRate,
      reason: tr.reason, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Material moved to scrap — scrap kg stock added, accounting adjustment draft created.");

  /* ---- Grade + packing config (Manager) ---- */
  const [g, setG] = useState({ code: "", name: "", valueRate: "", saleRate: "", isRejection: true });
  const saveGrade = () => done(act((d) => {
    if (!isManager) return "Only the Manager sets grade categories.";
    const r = addGrade(d, g.code, g.name, +g.valueRate || 0, +g.saleRate || 0, g.isRejection);
    if ("error" in r) return r.error;
  }), "New grade category created — this grade will now be available in production.");
  const [pk, setPk] = useState({ itemId: "", packingItemId: "", piecesPerPack: "100", ratePerPack: "" });
  const savePacking = () => done(act((d) => {
    if (!isManager) return "Only the Manager sets packing rules.";
    if (!pk.itemId || !pk.packingItemId) return "Select both the item and the bag/box.";
    if (!(+pk.piecesPerPack > 0)) return "Enter pieces per bag (e.g. 100).";
    for (const r of d.packingRules ?? [])
      if (r.itemId === pk.itemId) r.active = false;
    d.packingRules = d.packingRules ?? [];
    d.packingRules.push({
      id: "pack-" + Math.random().toString(36).slice(2, 10),
      itemId: pk.itemId, packingItemId: pk.packingItemId,
      piecesPerPack: +pk.piecesPerPack,
      ratePerPack: +pk.ratePerPack || (d.items.find((i) => i.id === pk.packingItemId)?.rate ?? 0),
      active: true,
    });
  }), "Packing rule set — bags will be deducted automatically on production/dispatch and the cost will go into accounting.");

  /* ---- Bill correction (Manager-only) ---- */
  const [bc, setBc] = useState({
    dispatchId: "", itemId: "", fromGradeId: "", toGradeId: "", qty: "", reason: "",
  });
  const bcDispatch = db.dispatches.find((d) => d.id === bc.dispatchId);
  const saveCorrection = () => done(act((d) => {
    if (!isManager) return "Only the Manager can make bill corrections.";
    const r = correctBillGrade(d, {
      dispatchId: bc.dispatchId, itemId: bc.itemId,
      fromGradeId: bc.fromGradeId, toGradeId: bc.toGradeId,
      qty: +bc.qty, reason: bc.reason, correctedBy: user?.username ?? "Manager",
    });
    if ("error" in r) return r.error;
  }), "Bill correction done — the A/B record is corrected, grade stock + accounting adjusted, and both old and new values are in the audit trail.");

  /* ---- GSTR-2B ---- */
  const [period, setPeriod] = useState("");
  const match = useMemo(() => gstr2bMatch(db), [db]);
  const on2bFile = async (file: File) => {
    try {
      const name = file.name.toLowerCase();
      let lines;
      if (name.endsWith(".json")) lines = parseGstr2bJson(await file.text(), period || undefined);
      else if (name.endsWith(".csv") || name.endsWith(".txt"))
        lines = parseGstr2bCsv(await file.text(), period || undefined);
      else {
        const readXlsx = (await import("read-excel-file/browser")).default;
        const sheets = await readXlsx(file) as unknown as { data: unknown[][] }[];
        const rows = (sheets[0]?.data ?? sheets) as unknown[][];
        lines = parseGstr2bRows(rows, period || undefined);
      }
      if (!lines.length) { setErr("No 2B lines found in the file — upload the Excel/JSON downloaded from the portal (with GSTIN + invoice number)."); return; }
      done(act((d) => {
        if (!isManager) return "Only the Manager imports GSTR-2B.";
        importGstr2b(d, lines);
      }), `${lines.length} 2B lines imported — see matches/mismatches below.`);
    } catch {
      setErr("Could not read the file — upload the portal Excel (.xlsx), CSV or JSON.");
    }
  };

  const summary = gradeStockSummary(db);
  const rejectionValue = summary.filter((r) => r.isRejection)
    .reduce((sum, r) => sum + r.value, 0);

  return (
    <div>
      <h1>Forging Pack — Batch, Grade, Rejection</h1>
      <p className="sub">
        One production entry: raw kg issued, A/B/C/D/E grade pieces, scrap + iron dust
        added to stock automatically. Every entry is linked to accounting — a journal/invoice
        draft is created and the Manager approves it in Accounts.
      </p>
      {err && <div className="alert alert-error mt">{err}</div>}
      {msg && <div className="alert alert-ok mt">{msg}</div>}

      <div className="grid grid-4 mt">
        <div className="card"><div className="stat-label">Grade stock value</div>
          <div className="stat-num">{isManager || role === "purchase" ? inr(summary.reduce((s2, r) => s2 + r.value, 0)) : "—"}</div>
          <div className="muted">{summary.length} item-grade</div></div>
        <div className="card"><div className="stat-label">Rejection (B/C) stock value</div>
          <div className="stat-num">{isManager || role === "purchase" ? inr(rejectionValue) : "—"}</div>
          <div className="muted">resale or scrap — both from here</div></div>
        <div className="card"><div className="stat-label">Forging batch</div>
          <div className="stat-num">{(db.forgingBatches ?? []).length}</div>
          <div className="muted">last: {(db.forgingBatches ?? [])[0]?.number ?? "-"}</div></div>
        <div className="card"><div className="stat-label">GSTR-2B match</div>
          <div className="stat-num">{isManager ? `${match.matched}` : "—"}</div>
          <div className="muted">{isManager
            ? `${match.mismatch} amount difference · ${match.onlyIn2b} only in 2B · ${match.onlyInBook} only in books`
            : "Manager-only"}</div></div>
      </div>

      {/* ---------- 1+2 Production ek entry ---------- */}
      <div className="card mt">
        <h2>1. Production in one entry — batch grade-wise</h2>
        <p className="muted">
          For example, 700 kg iron issued, A/B/C pieces produced from it, scrap and iron
          dust generated — all in one entry, byproducts added to stock automatically.
          Weight balance: issue = piece weight + scrap + dust + burning loss.
        </p>
        <div className="form-grid mt">
          <Field label="Raw material (in kg)">
            <select value={p.rawItemId} onChange={(e) => setP({ ...p, rawItemId: e.target.value })}>
              <option value="">Select</option>
              {rawItems.map((i) => <option key={i.id} value={i.id}>
                {i.code} — {i.name} (stock {itemStockOf(db, i.id)} {i.unit})</option>)}
            </select></Field>
          <Field label="Issue weight (kg)">
            <input type="number" value={p.issueKg}
              onChange={(e) => setP({ ...p, issueKg: e.target.value })} /></Field>
          <Field label="Output item (pieces produced)">
            <select value={p.outputItemId} onChange={(e) => setP({ ...p, outputItemId: e.target.value, dieId: "" })}>
              <option value="">Select</option>
              {outputItems.map((i) => <option key={i.id} value={i.id}>
                {i.code} — {i.name}{i.weightPerPieceKg ? ` (${i.weightPerPieceKg} kg/pc)` : " (enter kg/pc in item master)"}</option>)}
            </select></Field>
          {grades.map((gr) => (
            <Field key={gr.id} label={`${gr.name} — piece qty`}>
              <input type="number" value={gradeQty[gr.id] ?? ""}
                onChange={(e) => setGradeQty({ ...gradeQty, [gr.id]: e.target.value })} />
            </Field>))}
          <Field label="Scrap item">
            <select value={p.scrapItemId} onChange={(e) => setP({ ...p, scrapItemId: e.target.value })}>
              <option value="">Select</option>
              {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
            </select></Field>
          <Field label="Scrap generated (kg)">
            <input type="number" value={p.scrapKg}
              onChange={(e) => setP({ ...p, scrapKg: e.target.value })} /></Field>
          <Field label="Iron dust item">
            <select value={p.dustItemId} onChange={(e) => setP({ ...p, dustItemId: e.target.value })}>
              <option value="">Select</option>
              {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
            </select></Field>
          <Field label="Iron dust generated (kg)">
            <input type="number" value={p.dustKg}
              onChange={(e) => setP({ ...p, dustKg: e.target.value })} /></Field>
          <Field label="Burning loss (kg) — leave blank to calculate automatically">
            <input type="number" value={p.burningLossKg}
              onChange={(e) => setP({ ...p, burningLossKg: e.target.value })} /></Field>
          <Field label="Machine">
            <select value={p.machine} onChange={(e) => setP({ ...p, machine: e.target.value })}>
              <option value="">—</option>
              {(db.machines ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
            </select></Field>
          <Field label="Heat number (traceability)">
            <input value={p.heatNumber} placeholder="H-2481"
              onChange={(e) => setP({ ...p, heatNumber: e.target.value })} /></Field>
          <Field label="Die code (shots increase automatically)">
            <select value={p.dieId} onChange={(e) => setP({ ...p, dieId: e.target.value })}><option value="">No die</option>
              {diesFor(db, p.outputItemId).map((o) => <option key={o.id} value={o.dieId}>{o.dieId}, {String(o.data.name)}</option>)}</select></Field>
          <Field label="Shift">
            <select value={p.shift} onChange={(e) => setP({ ...p, shift: e.target.value })}>
              <option>Day</option><option>Night</option>
            </select></Field>
          <Field label="Operator">
            <select value={p.operator} onChange={(e) => setP({ ...p, operator: e.target.value })}>
              <option value="">—</option>
              {(db.operators ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select></Field>
        </div>
        <div className={bal.variancePct > 2 ? "alert alert-error mt" : "alert alert-info mt"}>
          Weight balance: issue <b>{p.issueKg || 0} kg</b> = piece {bal.outputKg} kg
          ({totalPieces} pc) + scrap {bal.scrapKg} + dust {bal.dustKg} + burning {bal.burningKg}
          {" "}= {bal.accounted} kg · difference {bal.varianceKg} kg ({bal.variancePct}%)
          {bal.variancePct > 2 ? " — WARNING: difference is high, check the weights" : " — within limit"}
          {bomCalc.consumption.length > 0 && <>
            <br />BOM auto: {bomCalc.consumption.map((c) => `${c.itemName} ${c.qty} ${c.unit} deducted`).join(", ")}
            {bomCalc.byproducts.length > 0 && ` · byproduct added: ${bomCalc.byproducts.map((c) => `${c.itemName} ${c.qty} ${c.unit}`).join(", ")}`}
            {bomCalc.packing.length > 0 && ` · packing: ${bomCalc.packing.map((c) => `${c.qty} ${c.unit} ${c.itemName}`).join(", ")}`}
          </>}
        </div>
        <label className="mt" style={{ display: "block" }}>
          <input type="checkbox" checked={p.confirmVariance}
            onChange={(e) => setP({ ...p, confirmVariance: e.target.checked })} />
          {" "}The weight difference is correct; confirm and save
        </label>
        <button className="btn mt" disabled={saving} onClick={saveBatch}>
          Save Batch (stock + accounting draft)
        </button>

        {(db.forgingBatches ?? []).length > 0 && (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Batch</th><th>Date</th><th>Raw issue</th><th>Output grade-wise</th>
              <th>Scrap / Dust</th><th>Burning</th><th>Bags</th></tr></thead>
            <tbody>{(db.forgingBatches ?? []).slice(0, 10).map((b) => (
              <tr key={b.id}>
                <td>{b.number}</td><td>{fmtDate(b.date)}</td>
                <td>{item(b.rawItemId)?.name} {b.issueKg} kg</td>
                <td>{b.outputs.map((o) =>
                  `${gradeLabel(db, o.gradeId)}: ${o.qty} pc`).join(" · ")}</td>
                <td>{b.scrapKg} kg / {b.dustKg} kg</td>
                <td>{b.burningLossKg} kg</td>
                <td>{b.packingQty || "-"}</td>
              </tr>))}</tbody>
          </table></div>)}
      </div>

      {/* ---------- Grade stock ---------- */}
      <div className="card mt">
        <h2>2. Grade-wise stock (A / B / C…)</h2>
        <p className="muted">Each category has separate stock and a separate rate. If B is sold it is deducted from B,
          if A is sold from A — stock and accounting both use the correct grade.</p>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Item code</th><th>Item</th><th>Grade</th><th>Qty</th>
            <th>Weight</th><th>Value</th></tr></thead>
          <tbody>{summary.map((r) => (
            <tr key={r.itemId + r.gradeId}>
              <td>{r.itemCode}</td><td>{r.itemName}</td>
              <td><Badge tone={r.isRejection ? "red" : "green"}>{r.gradeName}</Badge></td>
              <td>{r.qty} {r.unit}</td><td>{r.weightKg} kg</td>
              <td>{isManager || role === "purchase" ? inr(r.value) : "—"}</td>
            </tr>))}
            {summary.length === 0 && <tr><td colSpan={6}>No grade stock yet — record batch production first.</td></tr>}
          </tbody>
        </table></div>
      </div>

      {/* ---------- Sale / return / transfer ---------- */}
      <div className="grid grid-2 mt">
        <div className="card">
          <h2>3. Grade sale / rejection resale {isManager ? "" : "(Manager)"}</h2>
          <div className="form-grid mt">
            <Field label="Customer">
              <select value={s.customerId} disabled={!isManager}
                onChange={(e) => setS({ ...s, customerId: e.target.value })}>
                <option value="">Select</option>
                {db.customers.filter((c) => !c.deleted).map((c) =>
                  <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></Field>
            <Field label="Item">
              <select value={s.itemId} onChange={(e) => setS({ ...s, itemId: e.target.value })}>
                <option value="">Select</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Grade">
              <select value={s.gradeId} onChange={(e) => setS({ ...s, gradeId: e.target.value })}>
                <option value="">Select</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>
                  {gr.name}{s.itemId ? ` (stock ${gradeStockOf(db, s.itemId, gr.id).qty})` : ""}</option>)}
              </select></Field>
            <Field label="Qty (piece)">
              <input type="number" value={s.qty} onChange={(e) => setS({ ...s, qty: e.target.value })} /></Field>
            <Field label={`Rate ₹/piece (blank = grade rate${saleGrade?.saleRate ? ` ${saleGrade.saleRate}` : ""})`}>
              <input type="number" value={s.rate} onChange={(e) => setS({ ...s, rate: e.target.value })} /></Field>
            <Field label="Vehicle">
              <input value={s.vehicle} onChange={(e) => setS({ ...s, vehicle: e.target.value })} /></Field>
            <Field label="Transporter">
              <input value={s.transporter} onChange={(e) => setS({ ...s, transporter: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving || !isManager} onClick={saveSale}>
            {saleGrade?.isRejection ? "Record Rejection Resale" : "Record Grade Sale"}
          </button>
          <h3 className="mt">Material returned (sales return)</h3>
          <div className="form-grid mt">
            <Field label="Return qty">
              <input type="number" value={ret.qty}
                onChange={(e) => setRet({ ...ret, qty: e.target.value })} /></Field>
            <Field label="Reason (compulsory)">
              <input value={ret.reason} onChange={(e) => setRet({ ...ret, reason: e.target.value })} /></Field>
          </div>
          <button className="btn btn-ghost mt" disabled={saving || !isManager} onClick={saveReturn}>
            Add Return to Stock
          </button>
        </div>

        <div className="card">
          <h2>4. Rejection quality / scrap transfer</h2>
          <p className="muted">Move stock from A to B/C quality, or move what is not selling at all
            to scrap — scrap has a separate rate and the accounting adjustment is automatic.
            There is no repair route; everything moves grade-wise.</p>
          <div className="form-grid mt">
            <Field label="Item">
              <select value={tr.itemId} onChange={(e) => setTr({ ...tr, itemId: e.target.value })}>
                <option value="">Select</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="From grade">
              <select value={tr.fromGradeId} onChange={(e) => setTr({ ...tr, fromGradeId: e.target.value })}>
                <option value="">Select</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>
                  {gr.name}{tr.itemId ? ` (stock ${gradeStockOf(db, tr.itemId, gr.id).qty})` : ""}</option>)}
              </select></Field>
            <Field label="To grade (quality transfer)">
              <select value={tr.toGradeId} onChange={(e) => setTr({ ...tr, toGradeId: e.target.value })}>
                <option value="">Select</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
              </select></Field>
            <Field label="Qty (piece)">
              <input type="number" value={tr.qty} onChange={(e) => setTr({ ...tr, qty: e.target.value })} /></Field>
            <Field label="Reason (compulsory)">
              <input value={tr.reason} onChange={(e) => setTr({ ...tr, reason: e.target.value })} /></Field>
            <Field label="Scrap item (for scrap transfer)">
              <select value={tr.scrapItemId} onChange={(e) => setTr({ ...tr, scrapItemId: e.target.value })}>
                <option value="">Select</option>
                {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Scrap rate ₹/kg">
              <input type="number" value={tr.scrapRate}
                onChange={(e) => setTr({ ...tr, scrapRate: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={saveQuality}>Transfer Quality</button>
          <button className="btn btn-ghost mt" disabled={saving} onClick={saveScrap}
            style={{ marginLeft: 8 }}>Move to Scrap</button>
        </div>
      </div>

      {/* ---------- Config ---------- */}
      <div className="grid grid-2 mt">
        <div className="card">
          <h2>5. Set Grade Categories {isManager ? "" : "(Manager)"}</h2>
          <p className="muted">You decide how many categories to create —
            A first quality, B rejected, and C/D/E as needed.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Code</th><th>Name</th><th>Stock value rate</th><th>Sale rate</th><th>Type</th></tr></thead>
            <tbody>{grades.map((gr) => (
              <tr key={gr.id}><td>{gr.code}</td><td>{gr.name}</td>
                <td>{isManager || role === "purchase" ? inr(gr.valueRate) : "—"}</td>
                <td>{isManager || role === "purchase" ? inr(gr.saleRate) : "—"}</td>
                <td>{gr.isRejection ? "Rejection" : "First quality"}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="New grade code (D / E…)">
              <input value={g.code} onChange={(e) => setG({ ...g, code: e.target.value })} /></Field>
            <Field label="Name">
              <input value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} /></Field>
            <Field label="Stock value rate ₹/piece">
              <input type="number" value={g.valueRate}
                onChange={(e) => setG({ ...g, valueRate: e.target.value })} /></Field>
            <Field label="Sale rate ₹/piece">
              <input type="number" value={g.saleRate}
                onChange={(e) => setG({ ...g, saleRate: e.target.value })} /></Field>
          </div>
          <label className="mt" style={{ display: "block" }}>
            <input type="checkbox" checked={g.isRejection}
              onChange={(e) => setG({ ...g, isRejection: e.target.checked })} />
            {" "}This is a rejection grade
          </label>
          <button className="btn mt" disabled={saving || !isManager} onClick={saveGrade}>
            Create Grade</button>
        </div>

        <div className="card">
          <h2>6. Packing / Bag Rule {isManager ? "" : "(Manager)"}</h2>
          <p className="muted">Set the rule at your end — e.g. 100 pieces = 1 bag.
            Bags are deducted automatically on production/dispatch, the cost goes to accounting
            expense, and the count shows on the dispatch.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>Rule</th><th>Bag</th><th>Rate</th></tr></thead>
            <tbody>{(db.packingRules ?? []).filter((r) => r.active).map((r) => (
              <tr key={r.id}><td>{item(r.itemId)?.name}</td>
                <td>{r.piecesPerPack} pieces = 1 bag</td>
                <td>{item(r.packingItemId)?.name}</td>
                <td>{isManager || role === "purchase" ? inr(r.ratePerPack) : "—"}</td></tr>))}
              {(db.packingRules ?? []).filter((r) => r.active).length === 0 &&
                <tr><td colSpan={4}>No packing rule yet.</td></tr>}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Item">
              <select value={pk.itemId} onChange={(e) => setPk({ ...pk, itemId: e.target.value })}>
                <option value="">Select</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Bag / box item">
              <select value={pk.packingItemId}
                onChange={(e) => setPk({ ...pk, packingItemId: e.target.value })}>
                <option value="">Select</option>
                {packingItems.map((i) => <option key={i.id} value={i.id}>
                  {i.code} — {i.name} (stock {itemStockOf(db, i.id)})</option>)}
              </select></Field>
            <Field label="Pieces per bag">
              <input type="number" value={pk.piecesPerPack}
                onChange={(e) => setPk({ ...pk, piecesPerPack: e.target.value })} /></Field>
            <Field label="Bag rate ₹">
              <input type="number" value={pk.ratePerPack}
                onChange={(e) => setPk({ ...pk, ratePerPack: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving || !isManager} onClick={savePacking}>
            Set Packing Rule</button>
        </div>
      </div>

      {/* ---------- Bill correction ---------- */}
      <div className="card mt">
        <h2>7. Bill Correction — billed as B instead of A {isManager ? "" : "(Manager-only)"}</h2>
        <p className="muted">
          The bill has gone to the client and been accepted, but the wrong grade was
          billed by mistake — adjust the record here. Grade stock and accounting
          will both be corrected, old and new values will remain in the audit trail,
          and a reason is compulsory.
        </p>
        <div className="form-grid mt">
          <Field label="Dispatch / bill">
            <select value={bc.dispatchId} disabled={!isManager}
              onChange={(e) => {
                const d = db.dispatches.find((x) => x.id === e.target.value);
                setBc({ ...bc, dispatchId: e.target.value,
                  itemId: d?.lines[0]?.itemId ?? "",
                  fromGradeId: d?.lines[0]?.gradeId ?? "" });
              }}>
              <option value="">Select</option>
              {db.dispatches.slice(0, 30).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.number} · {fmtDate(d.date)} · {d.lines.map((l) =>
                    `${item(l.itemId)?.name ?? ""} ${l.gradeId ? gradeLabel(db, l.gradeId) : ""} × ${l.qty}`).join(", ")}
                </option>))}
            </select></Field>
          <Field label="Item">
            <select value={bc.itemId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, itemId: e.target.value })}>
              <option value="">Select</option>
              {(bcDispatch?.lines ?? []).map((l, i) => (
                <option key={i} value={l.itemId}>{item(l.itemId)?.name} × {l.qty}</option>))}
            </select></Field>
          <Field label="Wrong grade (billed)">
            <select value={bc.fromGradeId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, fromGradeId: e.target.value })}>
              <option value="">Select</option>
              {grades.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
            </select></Field>
          <Field label="Correct grade (actual material)">
            <select value={bc.toGradeId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, toGradeId: e.target.value })}>
              <option value="">Select</option>
              {grades.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
            </select></Field>
          <Field label="Qty (piece)">
            <input type="number" value={bc.qty} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, qty: e.target.value })} /></Field>
          <Field label="Reason (compulsory)">
            <input value={bc.reason} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, reason: e.target.value })} /></Field>
        </div>
        <button className="btn mt" disabled={saving || !isManager} onClick={saveCorrection}>
          Apply Bill Correction</button>
        {(db.billCorrections ?? []).length > 0 && (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Correction</th><th>Date</th><th>Item</th><th>Old → New</th>
              <th>Qty</th><th>Rate Difference</th><th>By</th><th>Reason</th></tr></thead>
            <tbody>{(db.billCorrections ?? []).map((c) => (
              <tr key={c.id}><td>{c.number}</td><td>{fmtDate(c.date)}</td>
                <td>{item(c.itemId)?.name}</td>
                <td>{gradeLabel(db, c.fromGradeId)} → {gradeLabel(db, c.toGradeId)}</td>
                <td>{c.qty}</td><td>{inr(c.valueDifference)}</td>
                <td>{c.correctedBy}</td><td>{c.reason}</td></tr>))}
            </tbody></table></div>)}
      </div>

      {/* ---------- GSTR-2B ---------- */}
      <div className="card mt">
        <h2>8. GSTR-2B match {isManager ? "" : "(Manager-only)"}</h2>
        <p className="muted">
          Import the 2B Excel/JSON file downloaded from the GST portal here —
          GSTIN + invoice number + amount will auto-match against purchase bills,
          and mismatches will be listed separately. <b>To be clear:</b> for the software to
          download 2B from the portal itself, a GST API/GSP is required — that is a custom
          feature. For now the route is file import, at zero cost.
        </p>
        {isManager && (
          <div className="form-grid mt">
            <Field label="Period (e.g. Dec-2026)">
              <input value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
            <Field label="2B file (Excel / CSV / JSON)">
              <input type="file" accept=".xlsx,.csv,.json,.txt"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void on2bFile(f); }} />
            </Field>
          </div>)}
        {isManager && (
          <>
            <div className="alert alert-info mt">
              Matched {match.matched} · Amount difference {match.mismatch} · Only in 2B {match.onlyIn2b}
              {" "}· Only in books {match.onlyInBook} · 2B input credit {inr(match.inputCredit2b)}
              {" "}· Book input credit {inr(match.inputCreditBook)}
            </div>
            <div className="table-wrap mt"><table>
              <thead><tr><th>Status</th><th>Supplier</th><th>GSTIN</th><th>Invoice</th>
                <th>2B amount</th><th>Book amount</th><th>Difference</th><th>Voucher</th></tr></thead>
              <tbody>{match.rows.map((r, i) => (
                <tr key={i}>
                  <td><Badge tone={r.status === "Matched" ? "green" : "red"}>{r.status}</Badge></td>
                  <td>{r.supplierName}</td><td>{r.supplierGstin}</td>
                  <td>{r.invoiceNumber}</td><td>{inr(r.twoBTotal)}</td>
                  <td>{inr(r.bookTotal)}</td><td>{inr(r.difference)}</td>
                  <td>{r.voucherNumber ?? "-"}</td>
                </tr>))}
                {match.rows.length === 0 &&
                  <tr><td colSpan={8}>2B has not been imported yet.</td></tr>}
              </tbody></table></div>
          </>)}
      </div>
      <ForgingModules />
      <p className="muted mt">Today: {fmtDate(todayISO())} · Cheque printing and all
        voucher prints are on the Accounts screen (with item/account codes).</p>
    </div>
  );
}
