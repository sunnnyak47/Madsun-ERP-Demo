"use client";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO } from "@/lib/types";
import { Badge, Field } from "@/components/ui";
import ForgingModules from "@/components/ForgingModules";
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
  }), "Batch save ho gaya — raw kam, grade stock plus, scrap/dust stock mein, bori kam, accounting journal draft Accounts mein approve karo.");

  /* ---- Grade sale / return / transfer ---- */
  const [s, setS] = useState({
    customerId: "", itemId: "", gradeId: "", qty: "", rate: "",
    vehicle: "", transporter: "",
  });
  const saleGrade = grades.find((g) => g.id === s.gradeId);
  const saveSale = () => done(act((d) => {
    if (!isManager) return "Grade sale Manager hi karta hai (customer select Manager karta hai).";
    const r = recordGradeSale(d, {
      customerId: s.customerId, itemId: s.itemId, gradeId: s.gradeId,
      qty: +s.qty, rate: s.rate === "" ? undefined : +s.rate,
      vehicle: s.vehicle, transporter: s.transporter, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Sale ho gayi — dispatch bana, usi grade se stock kata, bori counting dispatch par, sales invoice draft Accounts mein.");
  const [ret, setRet] = useState({ qty: "", reason: "" });
  const saveReturn = () => done(act((d) => {
    if (!isManager) return "Sales return Manager hi record karta hai.";
    const r = recordGradeReturn(d, {
      customerId: s.customerId, itemId: s.itemId, gradeId: s.gradeId,
      qty: +ret.qty, rate: s.rate === "" ? undefined : +s.rate,
      reason: ret.reason, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Maal wapas stock mein plus ho gaya, credit note draft Accounts mein approve karo.");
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
  }), "Quality transfer ho gaya — rejection grade mein stock chala gaya, downgrade loss draft Accounts mein.");
  const saveScrap = () => done(act((d) => {
    const r = transferGradeToScrap(d, {
      itemId: tr.itemId, gradeId: tr.fromGradeId, qty: +tr.qty,
      scrapItemId: tr.scrapItemId,
      scrapRatePerKg: tr.scrapRate === "" ? undefined : +tr.scrapRate,
      reason: tr.reason, createdBy: user?.username,
    });
    if ("error" in r) return r.error;
  }), "Maal scrap mein chala gaya — scrap kg stock plus, accounting adjustment draft bana.");

  /* ---- Grade + packing config (Manager) ---- */
  const [g, setG] = useState({ code: "", name: "", valueRate: "", saleRate: "", isRejection: true });
  const saveGrade = () => done(act((d) => {
    if (!isManager) return "Grade category Manager set karta hai.";
    const r = addGrade(d, g.code, g.name, +g.valueRate || 0, +g.saleRate || 0, g.isRejection);
    if ("error" in r) return r.error;
  }), "Nayi grade category ban gayi — production mein ab ye grade bhi milega.");
  const [pk, setPk] = useState({ itemId: "", packingItemId: "", piecesPerPack: "100", ratePerPack: "" });
  const savePacking = () => done(act((d) => {
    if (!isManager) return "Packing rule Manager set karta hai.";
    if (!pk.itemId || !pk.packingItemId) return "Item aur bori/box dono select karo.";
    if (!(+pk.piecesPerPack > 0)) return "Kitne piece par 1 bori — ye daalo (jaise 100).";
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
  }), "Packing rule set ho gaya — production/dispatch par bori apne aap kategi, kharcha accounting mein jayega.");

  /* ---- Bill correction (Manager-only) ---- */
  const [bc, setBc] = useState({
    dispatchId: "", itemId: "", fromGradeId: "", toGradeId: "", qty: "", reason: "",
  });
  const bcDispatch = db.dispatches.find((d) => d.id === bc.dispatchId);
  const saveCorrection = () => done(act((d) => {
    if (!isManager) return "Bill correction sirf Manager kar sakta hai.";
    const r = correctBillGrade(d, {
      dispatchId: bc.dispatchId, itemId: bc.itemId,
      fromGradeId: bc.fromGradeId, toGradeId: bc.toGradeId,
      qty: +bc.qty, reason: bc.reason, correctedBy: user?.username ?? "Manager",
    });
    if ("error" in r) return r.error;
  }), "Bill correction ho gaya — record A/B sahi ho gaya, grade stock + accounting adjust, audit mein purana + naya dono hai.");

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
      if (!lines.length) { setErr("File mein 2B line nahi mili — portal se download ki Excel/JSON hi daalo (GSTIN + invoice number wali)."); return; }
      done(act((d) => {
        if (!isManager) return "GSTR-2B import Manager hi karta hai.";
        importGstr2b(d, lines);
      }), `${lines.length} 2B line import ho gayi — neeche match/mismatch dekho.`);
    } catch {
      setErr("File padh nahi payi — portal wali Excel (.xlsx), CSV ya JSON daalo.");
    }
  };

  const summary = gradeStockSummary(db);
  const rejectionValue = summary.filter((r) => r.isRejection)
    .reduce((sum, r) => sum + r.value, 0);

  return (
    <div>
      <h1>🔥 Forging Pack — Batch, Grade, Rejection</h1>
      <p className="sub">
        Ek production entry: raw kg issue, A/B/C/D/E grade piece, scrap + iron dust
        apne aap stock mein. Har entry accounting se judi hai — journal/invoice
        draft banta hai, Manager Accounts mein approve karta hai.
      </p>
      {err && <div className="alert alert-error mt">{err}</div>}
      {msg && <div className="alert alert-ok mt">{msg}</div>}

      <div className="grid grid-4 mt">
        <div className="card"><div className="stat-label">Grade stock value</div>
          <div className="stat-num">{isManager || role === "purchase" ? inr(summary.reduce((s2, r) => s2 + r.value, 0)) : "—"}</div>
          <div className="muted">{summary.length} item-grade</div></div>
        <div className="card"><div className="stat-label">Rejection (B/C) stock value</div>
          <div className="stat-num">{isManager || role === "purchase" ? inr(rejectionValue) : "—"}</div>
          <div className="muted">resale ya scrap — dono yahin se</div></div>
        <div className="card"><div className="stat-label">Forging batch</div>
          <div className="stat-num">{(db.forgingBatches ?? []).length}</div>
          <div className="muted">aakhri: {(db.forgingBatches ?? [])[0]?.number ?? "-"}</div></div>
        <div className="card"><div className="stat-label">GSTR-2B match</div>
          <div className="stat-num">{isManager ? `${match.matched} ✓` : "—"}</div>
          <div className="muted">{isManager
            ? `${match.mismatch} amount farak · ${match.onlyIn2b} sirf 2B · ${match.onlyInBook} sirf book`
            : "Manager-only"}</div></div>
      </div>

      {/* ---------- 1+2 Production ek entry ---------- */}
      <div className="card mt">
        <h2>1. Production ek entry — batch grade-wise</h2>
        <p className="muted">
          Jaise 700 kg iron issue, usmein se A/B/C piece bane, scrap nikla, iron
          dust nikli — sab ek entry mein, byproduct apne aap stock mein.
          Weight balance: issue = piece weight + scrap + dust + burning loss.
        </p>
        <div className="form-grid mt">
          <Field label="Raw material (kg wala)">
            <select value={p.rawItemId} onChange={(e) => setP({ ...p, rawItemId: e.target.value })}>
              <option value="">Select karo</option>
              {rawItems.map((i) => <option key={i.id} value={i.id}>
                {i.code} — {i.name} (stock {itemStockOf(db, i.id)} {i.unit})</option>)}
            </select></Field>
          <Field label="Issue weight (kg)">
            <input type="number" value={p.issueKg}
              onChange={(e) => setP({ ...p, issueKg: e.target.value })} /></Field>
          <Field label="Output item (piece banta hai)">
            <select value={p.outputItemId} onChange={(e) => setP({ ...p, outputItemId: e.target.value })}>
              <option value="">Select karo</option>
              {outputItems.map((i) => <option key={i.id} value={i.id}>
                {i.code} — {i.name}{i.weightPerPieceKg ? ` (${i.weightPerPieceKg} kg/pc)` : " (kg/pc master mein daalo)"}</option>)}
            </select></Field>
          {grades.map((gr) => (
            <Field key={gr.id} label={`${gr.name} — piece qty`}>
              <input type="number" value={gradeQty[gr.id] ?? ""}
                onChange={(e) => setGradeQty({ ...gradeQty, [gr.id]: e.target.value })} />
            </Field>))}
          <Field label="Scrap item">
            <select value={p.scrapItemId} onChange={(e) => setP({ ...p, scrapItemId: e.target.value })}>
              <option value="">Select karo</option>
              {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
            </select></Field>
          <Field label="Scrap nikla (kg)">
            <input type="number" value={p.scrapKg}
              onChange={(e) => setP({ ...p, scrapKg: e.target.value })} /></Field>
          <Field label="Iron dust item">
            <select value={p.dustItemId} onChange={(e) => setP({ ...p, dustItemId: e.target.value })}>
              <option value="">Select karo</option>
              {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
            </select></Field>
          <Field label="Iron dust nikli (kg)">
            <input type="number" value={p.dustKg}
              onChange={(e) => setP({ ...p, dustKg: e.target.value })} /></Field>
          <Field label="Burning loss (kg) — khaali chhodo to apne aap">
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
          <Field label="Die code (shots auto badhenge)">
            <input value={p.dieId} placeholder="DIE-01"
              onChange={(e) => setP({ ...p, dieId: e.target.value })} /></Field>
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
          {" "}= {bal.accounted} kg · farak {bal.varianceKg} kg ({bal.variancePct}%)
          {bal.variancePct > 2 ? " — WARNING farak zyada hai, weight check karo" : " ✓"}
          {bomCalc.consumption.length > 0 && <>
            <br />BOM auto: {bomCalc.consumption.map((c) => `${c.itemName} ${c.qty} ${c.unit} kam`).join(", ")}
            {bomCalc.byproducts.length > 0 && ` · byproduct plus: ${bomCalc.byproducts.map((c) => `${c.itemName} ${c.qty} ${c.unit}`).join(", ")}`}
            {bomCalc.packing.length > 0 && ` · packing: ${bomCalc.packing.map((c) => `${c.qty} ${c.unit} ${c.itemName}`).join(", ")}`}
          </>}
        </div>
        <label className="mt" style={{ display: "block" }}>
          <input type="checkbox" checked={p.confirmVariance}
            onChange={(e) => setP({ ...p, confirmVariance: e.target.checked })} />
          {" "}Weight farak sahi hai, confirm karke save karo
        </label>
        <button className="btn mt" disabled={saving} onClick={saveBatch}>
          Batch save karo (stock + accounting draft)
        </button>

        {(db.forgingBatches ?? []).length > 0 && (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Batch</th><th>Date</th><th>Raw issue</th><th>Output grade-wise</th>
              <th>Scrap / Dust</th><th>Burning</th><th>Bori</th></tr></thead>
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
        <p className="muted">Har category ka alag stock, alag rate. B bika to B se katega,
          A bika to A se — stock aur accounting dono sahi grade se.</p>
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
            {summary.length === 0 && <tr><td colSpan={6}>Abhi grade stock nahi — pehle batch production daalo.</td></tr>}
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
                <option value="">Select karo</option>
                {db.customers.filter((c) => !c.deleted).map((c) =>
                  <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></Field>
            <Field label="Item">
              <select value={s.itemId} onChange={(e) => setS({ ...s, itemId: e.target.value })}>
                <option value="">Select karo</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Grade">
              <select value={s.gradeId} onChange={(e) => setS({ ...s, gradeId: e.target.value })}>
                <option value="">Select karo</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>
                  {gr.name}{s.itemId ? ` (stock ${gradeStockOf(db, s.itemId, gr.id).qty})` : ""}</option>)}
              </select></Field>
            <Field label="Qty (piece)">
              <input type="number" value={s.qty} onChange={(e) => setS({ ...s, qty: e.target.value })} /></Field>
            <Field label={`Rate ₹/piece (khaali = grade rate${saleGrade?.saleRate ? ` ${saleGrade.saleRate}` : ""})`}>
              <input type="number" value={s.rate} onChange={(e) => setS({ ...s, rate: e.target.value })} /></Field>
            <Field label="Vehicle">
              <input value={s.vehicle} onChange={(e) => setS({ ...s, vehicle: e.target.value })} /></Field>
            <Field label="Transporter">
              <input value={s.transporter} onChange={(e) => setS({ ...s, transporter: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving || !isManager} onClick={saveSale}>
            {saleGrade?.isRejection ? "Rejection resale karo" : "Grade sale karo"}
          </button>
          <h3 className="mt">Maal wapas aaya (sales return)</h3>
          <div className="form-grid mt">
            <Field label="Return qty">
              <input type="number" value={ret.qty}
                onChange={(e) => setRet({ ...ret, qty: e.target.value })} /></Field>
            <Field label="Reason (compulsory)">
              <input value={ret.reason} onChange={(e) => setRet({ ...ret, reason: e.target.value })} /></Field>
          </div>
          <button className="btn btn-ghost mt" disabled={saving || !isManager} onClick={saveReturn}>
            Return stock mein plus karo
          </button>
        </div>

        <div className="card">
          <h2>4. Rejection quality / scrap transfer</h2>
          <p className="muted">A se B/C quality mein bhejo, ya jo bilkul nahi bik raha
            use scrap mein — scrap ka alag rate, accounting adjustment auto.
            Repair wala kuch nahi hota, grade-wise hi chalta hai.</p>
          <div className="form-grid mt">
            <Field label="Item">
              <select value={tr.itemId} onChange={(e) => setTr({ ...tr, itemId: e.target.value })}>
                <option value="">Select karo</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Kis grade se">
              <select value={tr.fromGradeId} onChange={(e) => setTr({ ...tr, fromGradeId: e.target.value })}>
                <option value="">Select karo</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>
                  {gr.name}{tr.itemId ? ` (stock ${gradeStockOf(db, tr.itemId, gr.id).qty})` : ""}</option>)}
              </select></Field>
            <Field label="Kis grade mein (quality transfer)">
              <select value={tr.toGradeId} onChange={(e) => setTr({ ...tr, toGradeId: e.target.value })}>
                <option value="">Select karo</option>
                {grades.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
              </select></Field>
            <Field label="Qty (piece)">
              <input type="number" value={tr.qty} onChange={(e) => setTr({ ...tr, qty: e.target.value })} /></Field>
            <Field label="Reason (compulsory)">
              <input value={tr.reason} onChange={(e) => setTr({ ...tr, reason: e.target.value })} /></Field>
            <Field label="Scrap item (scrap transfer ke liye)">
              <select value={tr.scrapItemId} onChange={(e) => setTr({ ...tr, scrapItemId: e.target.value })}>
                <option value="">Select karo</option>
                {scrapItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Scrap rate ₹/kg">
              <input type="number" value={tr.scrapRate}
                onChange={(e) => setTr({ ...tr, scrapRate: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={saveQuality}>Quality transfer karo</button>
          <button className="btn btn-ghost mt" disabled={saving} onClick={saveScrap}
            style={{ marginLeft: 8 }}>Scrap mein bhejo</button>
        </div>
      </div>

      {/* ---------- Config ---------- */}
      <div className="grid grid-2 mt">
        <div className="card">
          <h2>5. Grade category set karo {isManager ? "" : "(Manager)"}</h2>
          <p className="muted">Kitni category banani hain ye aapke haath mein hai —
            A first quality, B rejected, C/D/E jitni chahiye banao.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Code</th><th>Naam</th><th>Stock value rate</th><th>Sale rate</th><th>Type</th></tr></thead>
            <tbody>{grades.map((gr) => (
              <tr key={gr.id}><td>{gr.code}</td><td>{gr.name}</td>
                <td>{isManager || role === "purchase" ? inr(gr.valueRate) : "—"}</td>
                <td>{isManager || role === "purchase" ? inr(gr.saleRate) : "—"}</td>
                <td>{gr.isRejection ? "Rejection" : "First quality"}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Naya grade code (D / E…)">
              <input value={g.code} onChange={(e) => setG({ ...g, code: e.target.value })} /></Field>
            <Field label="Naam">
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
            {" "}Ye rejection grade hai
          </label>
          <button className="btn mt" disabled={saving || !isManager} onClick={saveGrade}>
            Grade banao</button>
        </div>

        <div className="card">
          <h2>6. Packing / bori rule {isManager ? "" : "(Manager)"}</h2>
          <p className="muted">Rule aap apne end se daalo — jaise 100 piece = 1 bori.
            Production/dispatch par bori apne aap kategi, kharcha accounting
            expense mein jayega, counting dispatch par dikhegi.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>Rule</th><th>Bori</th><th>Rate</th></tr></thead>
            <tbody>{(db.packingRules ?? []).filter((r) => r.active).map((r) => (
              <tr key={r.id}><td>{item(r.itemId)?.name}</td>
                <td>{r.piecesPerPack} piece = 1 bori</td>
                <td>{item(r.packingItemId)?.name}</td>
                <td>{isManager || role === "purchase" ? inr(r.ratePerPack) : "—"}</td></tr>))}
              {(db.packingRules ?? []).filter((r) => r.active).length === 0 &&
                <tr><td colSpan={4}>Abhi koi packing rule nahi.</td></tr>}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Item">
              <select value={pk.itemId} onChange={(e) => setPk({ ...pk, itemId: e.target.value })}>
                <option value="">Select karo</option>
                {outputItems.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
              </select></Field>
            <Field label="Bori / box item">
              <select value={pk.packingItemId}
                onChange={(e) => setPk({ ...pk, packingItemId: e.target.value })}>
                <option value="">Select karo</option>
                {packingItems.map((i) => <option key={i.id} value={i.id}>
                  {i.code} — {i.name} (stock {itemStockOf(db, i.id)})</option>)}
              </select></Field>
            <Field label="Kitne piece = 1 bori">
              <input type="number" value={pk.piecesPerPack}
                onChange={(e) => setPk({ ...pk, piecesPerPack: e.target.value })} /></Field>
            <Field label="Bori rate ₹">
              <input type="number" value={pk.ratePerPack}
                onChange={(e) => setPk({ ...pk, ratePerPack: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving || !isManager} onClick={savePacking}>
            Packing rule set karo</button>
        </div>
      </div>

      {/* ---------- Bill correction ---------- */}
      <div className="card mt">
        <h2>7. Bill correction — A ki jagah B ka bill kat gaya {isManager ? "" : "(Manager-only)"}</h2>
        <p className="muted">
          Bill client ko chala gaya, accept bhi ho gaya, lekin galti se grade
          galat kat gaya — yahan record adjust karo. Grade stock aur accounting
          dono theek ho jayenge, audit mein purana aur naya dono rahega,
          reason compulsory hai.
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
              <option value="">Select karo</option>
              {db.dispatches.slice(0, 30).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.number} · {fmtDate(d.date)} · {d.lines.map((l) =>
                    `${item(l.itemId)?.name ?? ""} ${l.gradeId ? gradeLabel(db, l.gradeId) : ""} × ${l.qty}`).join(", ")}
                </option>))}
            </select></Field>
          <Field label="Item">
            <select value={bc.itemId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, itemId: e.target.value })}>
              <option value="">Select karo</option>
              {(bcDispatch?.lines ?? []).map((l, i) => (
                <option key={i} value={l.itemId}>{item(l.itemId)?.name} × {l.qty}</option>))}
            </select></Field>
          <Field label="Galat grade (bill par kata)">
            <select value={bc.fromGradeId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, fromGradeId: e.target.value })}>
              <option value="">Select karo</option>
              {grades.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
            </select></Field>
          <Field label="Sahi grade (asli maal)">
            <select value={bc.toGradeId} disabled={!isManager}
              onChange={(e) => setBc({ ...bc, toGradeId: e.target.value })}>
              <option value="">Select karo</option>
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
          Bill correction karo</button>
        {(db.billCorrections ?? []).length > 0 && (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Correction</th><th>Date</th><th>Item</th><th>Purana → Naya</th>
              <th>Qty</th><th>Rate farak</th><th>Kisne</th><th>Reason</th></tr></thead>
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
          GST portal se download ki hui 2B Excel/JSON file yahan import karo —
          purchase bills se GSTIN + invoice number + amount auto match hoga,
          mismatch list alag dikhegi. <b>Sach ye hai:</b> portal se software
          khud 2B download kare, iske liye GST API/GSP lagega — wo custom
          mein hoga. Abhi file import wala route hai, kharcha zero.
        </p>
        {isManager && (
          <div className="form-grid mt">
            <Field label="Period (jaise Dec-2026)">
              <input value={period} onChange={(e) => setPeriod(e.target.value)} /></Field>
            <Field label="2B file (Excel / CSV / JSON)">
              <input type="file" accept=".xlsx,.csv,.json,.txt"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void on2bFile(f); }} />
            </Field>
          </div>)}
        {isManager && (
          <>
            <div className="alert alert-info mt">
              Match {match.matched} · Amount farak {match.mismatch} · Sirf 2B mein {match.onlyIn2b}
              {" "}· Sirf book mein {match.onlyInBook} · 2B input credit {inr(match.inputCredit2b)}
              {" "}· Book input credit {inr(match.inputCreditBook)}
            </div>
            <div className="table-wrap mt"><table>
              <thead><tr><th>Status</th><th>Supplier</th><th>GSTIN</th><th>Invoice</th>
                <th>2B amount</th><th>Book amount</th><th>Farak</th><th>Voucher</th></tr></thead>
              <tbody>{match.rows.map((r, i) => (
                <tr key={i}>
                  <td><Badge tone={r.status === "Matched" ? "green" : "red"}>{r.status}</Badge></td>
                  <td>{r.supplierName}</td><td>{r.supplierGstin}</td>
                  <td>{r.invoiceNumber}</td><td>{inr(r.twoBTotal)}</td>
                  <td>{inr(r.bookTotal)}</td><td>{inr(r.difference)}</td>
                  <td>{r.voucherNumber ?? "-"}</td>
                </tr>))}
                {match.rows.length === 0 &&
                  <tr><td colSpan={8}>Abhi 2B import nahi hua.</td></tr>}
              </tbody></table></div>
          </>)}
      </div>
      <ForgingModules />
      <p className="muted mt">Aaj: {fmtDate(todayISO())} · Cheque print aur saare
        voucher print Accounts screen par hain (item/account code ke saath).</p>
    </div>
  );
}
