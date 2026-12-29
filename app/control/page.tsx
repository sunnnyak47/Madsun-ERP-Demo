"use client";
import Link from "next/link";
import { useState } from "react";
import { useStore, uid, nextNumber } from "@/lib/store";
import { fmtDate, inr, isOpenPO, todayISO } from "@/lib/types";
import {
  jobWorkerAgeing, yieldBoard, rateHikes, factoryBoard, deadStock, stockoutShield,
} from "@/lib/owner-control";
import { Badge, Field } from "@/components/ui";
import { ControlTower, DailySummary } from "@/components/ControlTower";

/**
 * Owner Control — research ke top 7 feature ek hi demo flow mein:
 * Aaj Kya Atka Hai → Bahar Phansa Paisa → Yield/Leakage → Rate Badha →
 * Factory Board → Soya Hua Paisa → Stockout Shield.
 * Store Keeper ko ₹ values nahi dikhte (server rates mask karke bhejta hai).
 */
export default function OwnerControl() {
  const { db, act, role, user, saving } = useStore();
  const showMoney = role !== "store_keeper";
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const done = (e: string | null, ok: string) => { setErr(e); setMsg(e ? null : ok); };
  const money = (n: number) => (showMoney ? inr(Math.round(n)) : "—");

  const bahar = jobWorkerAgeing(db);
  const yield_ = yieldBoard(db);
  const hikes = rateHikes(db);
  const board = factoryBoard(db);
  const dead = deadStock(db);
  const shield = stockoutShield(db);

  /* ---- Stockout Shield: ek click auto PR draft ---- */
  const createAutoPR = (itemId: string) => done(act((d) => {
    const it = d.items.find((i) => i.id === itemId);
    if (!it) return "Item nahi mila.";
    const openPo = d.pos.filter((p) => isOpenPO(p))
      .flatMap((p) => p.lines).filter((l) => l.itemId === it.id)
      .reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);
    if (openPo > 0)
      return `Duplicate purchase roka gaya — ${it.name} ka ${openPo} ${it.unit} open PO par pehle se raaste mein hai. Naya PR nahi bana.`;
    const pendingPr = d.prs.some((r) => r.itemId === it.id &&
      (r.status === "Pending Approval" || r.status === "Approved"));
    if (pendingPr)
      return `Duplicate roka gaya — ${it.name} ka PR pehle se approval/PO ke liye pending hai.`;
    d.prs.unshift({
      id: uid(), number: nextNumber(d, "PR"), date: todayISO(), itemId: it.id,
      qty: it.reorderQty, requestedBy: user ? `${user.displayName} (@${user.username})` : "System",
      reason: "Stockout Shield: days-cover kam hai, production rukne se pehle order",
      status: "Pending Approval", auto: true,
    });
  }), "Auto PR draft ban gaya — Manager approval ke liye Purchase page par gaya.");

  /* ---- Factory Board: roz ki floor entry (3 number) ---- */
  const machines = db.machines ?? [];
  const operators = db.operators ?? [];
  const [newMachine, setNewMachine] = useState("");
  const [newOperator, setNewOperator] = useState("");
  const addMaster = (kind: "machines" | "operators", raw: string) => {
    const name = raw.trim();
    const e = act((d) => {
      if (role !== "manager") return "Nayi machine/operator sirf Manager add kar sakta hai.";
      if (!name) return kind === "machines" ? "Machine ka naam likho." : "Operator ka naam likho.";
      if (name.length > 60) return "Naam 60 character se chhota rakho.";
      d[kind] = d[kind] ?? [];
      if (d[kind].some((x) => x.toLowerCase() === name.toLowerCase()))
        return `"${name}" pehle se list mein hai.`;
      d[kind] = [...d[kind], name].sort((a, b) => a.localeCompare(b));
    });
    done(e, kind === "machines"
      ? `Machine "${name}" add ho gayi — ab floor entry mein select ho sakti hai.`
      : `Operator "${name}" add ho gaya — ab floor entry mein select ho sakta hai.`);
    if (!e) {
      if (kind === "machines") { setNewMachine(""); setFe((f) => ({ ...f, machine: name })); }
      else { setNewOperator(""); setFe((f) => ({ ...f, operator: name })); }
    }
  };
  const [fe, setFe] = useState({
    machine: "", operator: "", jobId: "", stage: "",
    target: "", good: "", reject: "", downtime: "", reason: "", pieceRate: "", advance: "",
  });
  const addFloorEntry = () => done(act((d) => {
    if (role === "purchase") return "Purchase role floor entry nahi kar sakta. Store Keeper ya Manager login chahiye.";
    const machine = fe.machine || machines[0];
    const operator = fe.operator || operators[0];
    if (!machine || !operator) return "Machine aur operator chuno.";
    if (+fe.good < 0 || +fe.reject < 0 || (+fe.good === 0 && +fe.reject === 0 && +fe.downtime === 0))
      return "Good qty, reject qty ya downtime — kuch to bharo.";
    if (+fe.downtime > 0 && !fe.reason.trim())
      return "Machine band rahi to downtime ka reason compulsory hai.";
    const job = d.jobs.find((j) => j.id === fe.jobId);
    d.floorEntries = d.floorEntries ?? [];
    d.floorEntries.unshift({
      id: uid(), date: todayISO(), jobId: job?.id, machine, operator,
      stage: fe.stage.trim() || job?.stage,
      targetQty: +fe.target || 0, goodQty: +fe.good || 0, rejectQty: +fe.reject || 0,
      downtimeMins: +fe.downtime || 0, downtimeReason: fe.reason.trim() || undefined,
      pieceRate: showMoney ? (+fe.pieceRate || 0) : 0,
      advance: showMoney && +fe.advance > 0 ? +fe.advance : undefined,
      createdBy: user?.username,
    });
    if (job) {
      if (fe.stage.trim() && fe.stage.trim() !== job.stage) {
        job.stage = fe.stage.trim(); job.stageSince = todayISO();
      }
      job.machine = machine; job.operator = operator;
      job.doneQty = (job.doneQty ?? 0) + (+fe.good || 0);
    }
  }), "Floor entry save ho gayi — Factory Board aur operator hisaab update ho gaya.");

  return (
    <>
      <h1>🎯 Owner Control — Factory Jeb Mein</h1>
      <p className="sub">
        Paisa kahan phansa hai, kahan leak ho raha hai, kaunsi machine/job atki hai —
        sab ek screen par{showMoney ? ", ₹ ke saath" : ""}. DEMO data hai.
      </p>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}
      <div className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
        <a className="btn btn-sm btn-ghost" href="#bahar">🏭 Bahar Phansa Paisa</a>
        <a className="btn btn-sm btn-ghost" href="#yield">📉 Yield / Leakage</a>
        <a className="btn btn-sm btn-ghost" href="#rate">📈 Rate Badha</a>
        <a className="btn btn-sm btn-ghost" href="#factory">🔧 Factory Board</a>
        <a className="btn btn-sm btn-ghost" href="#dead">💤 Soya Hua Paisa</a>
        <a className="btn btn-sm btn-ghost" href="#stockout">🛡️ Stockout Shield</a>
      </div>

      <div className="mt"><ControlTower db={db} showMoney={showMoney} /></div>
      <div className="mt"><DailySummary db={db} showMoney={showMoney} /></div>

      {/* ---------- 2. Bahar Kitna Paisa Phansa ---------- */}
      <section className="card mt" id="bahar">
        <h2>🏭 Bahar Kitna Paisa Phansa Hai — Job-Worker Ageing</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <><strong>{money(bahar.totalValue)}</strong> ka maal bahar hai
              {bahar.overdueCount > 0 && <> — <span className="stock-low"><strong>{money(bahar.overdueValue)} overdue</strong></span></>}</>
            : <>{bahar.rows.length} challan bahar hain — {bahar.overdueCount} overdue</>}
        </p>
        {bahar.rows.length === 0 ? <p className="muted">Abhi koi maal job-worker ke paas nahi hai.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Challan / Party</th><th>Maal Pending</th>{showMoney && <th className="right">₹ Value</th>}
              <th>Kitne Din Se</th><th>Expected Wapsi</th><th></th></tr></thead>
            <tbody>{bahar.rows.map((r) => (
              <tr key={r.challanId} className={r.daysOverdue >= 15 ? "row-zero" : r.daysOverdue > 0 ? "row-low" : ""}>
                <td><strong>{r.number}</strong> · {r.party}
                  <div className="muted">{fmtDate(r.date)} ko gaya</div>
                  {r.varianceFlag && <Badge tone="red">⚠ Allowed loss se zyada scrap</Badge>}</td>
                <td>{r.lines.map((l) => (
                  <div key={l.itemId}>{l.itemName}: <strong>{l.pendingQty} {l.unit}</strong> pending
                    <div className="muted">Gaya {l.sentQty} · wapas {l.returnedQty} · scrap {l.scrappedQty}
                      {" "}(allowed {l.allowedLossPct}% = {l.allowedLossQty}) · expected wapsi {l.expectedBackQty} {l.unit}</div>
                  </div>))}</td>
                {showMoney && <td className="right"><strong>{money(r.value)}</strong></td>}
                <td><Badge tone={r.daysOut >= 30 ? "red" : r.daysOut >= 15 ? "amber" : "green"}>{r.daysOut} din</Badge></td>
                <td>{fmtDate(r.expectedReturnDate)}
                  {r.daysOverdue > 0 && <div className="stock-low">{r.daysOverdue} din OVERDUE</div>}</td>
                <td><a className="btn btn-sm" href={r.reminderLink} target="_blank" rel="noreferrer">
                  💬 WhatsApp Reminder</a></td>
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">Challan banate time expected return date aur allowed loss % likha jata hai —
          return par variance khud pakda jata hai. <Link href="/challans">Challans page →</Link></p>
      </section>

      {/* ---------- 3. Yield / Leakage ---------- */}
      <section className="card mt" id="yield">
        <h2>📉 Yield / Leakage Variance Board</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <>Is mahine <span className="stock-low"><strong>{money(yield_.monthExtraValue)} ka extra material</strong></span> BOM se zyada gaya</>
            : <>BOM se zyada material jaane par yahan laal flag aata hai</>}
        </p>
        {yield_.byMachine.length > 0 && (
          <div className="grid grid-4">
            {yield_.byMachine.map((m) => (
              <div key={m.machine} className={`card stat-card ${m.redFlag ? "stat-red" : "stat-green"}`}>
                <div className="stat-label">{m.machine} {m.redFlag ? "🔴" : "✅"}</div>
                <div className="stat-num" style={{ fontSize: 22 }}>{showMoney ? money(m.extraValue) : `${m.receipts} batch`}</div>
                <div className="muted">extra material · {m.receipts} production batch</div>
              </div>))}
          </div>)}
        {yield_.rows.length === 0 ? <p className="muted mt">Abhi koi production receipt nahi hai — Production page se receipt bante hi yield yahan dikhega.</p> : (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Batch / Machine</th><th>Expected (BOM) vs Actual</th><th>Scrap %</th>{showMoney && <th className="right">Extra ₹ Loss</th>}</tr></thead>
            <tbody>{yield_.rows.map((r) => (
              <tr key={r.receiptNumber} className={r.redFlag ? "row-zero" : ""}>
                <td><strong>{r.assemblyNumber}</strong> · {r.madeItem} × {r.producedQty}
                  <div className="muted">{r.receiptNumber} · {fmtDate(r.date)} · {r.machine} · {r.operator}</div></td>
                <td>{r.lines.map((l, i) => (
                  <div key={i}>{l.itemName}: expected {l.expectedQty} {l.unit}, actual {l.actualQty} {l.unit}
                    {l.extraQty > 0 && <span className="stock-low"> (+{l.extraQty} extra, +{l.extraPct}%)</span>}</div>))}</td>
                <td><Badge tone={r.redFlag ? "red" : "green"}>{r.scrapPct}%{r.redFlag ? " 🔴" : ""}</Badge></td>
                {showMoney && <td className="right"><strong>{money(r.extraValue)}</strong></td>}
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">Har job band hote hi hisaab: BOM ke hisaab se kitna lagna chahiye tha,
          asal mein kitna gaya. Die ghisi, operator ki galti ya leakage — pehle mahine mein pakda jayega.</p>
      </section>

      {/* ---------- 4. Rate Badha ---------- */}
      <section className="card mt" id="rate">
        <h2>📈 Rate Badha! — Supplier Rate Hike Alert</h2>
        {!showMoney
          ? <p className="muted">Rate ki jaankari Manager/Purchase ko dikhti hai.</p>
          : hikes.length === 0
            ? <p className="muted">Pichle 60 din mein kisi item ka rate nahi badha. ✅</p>
            : <div className="table-wrap"><table>
              <thead><tr><th>Item / Supplier</th><th>Purana Rate</th><th>Naya Rate</th><th>Badha</th><th className="right">Saal Ka Asar (est.)</th></tr></thead>
              <tbody>{hikes.map((h) => (
                <tr key={h.itemId} className="row-low">
                  <td><strong>{h.itemName}</strong><div className="muted">{h.supplierName}</div></td>
                  <td>{inr(h.prevRate)}/{h.unit}<div className="muted">{fmtDate(h.prevDate)}</div></td>
                  <td><strong>{inr(h.newRate)}/{h.unit}</strong><div className="muted">{fmtDate(h.newDate)}</div></td>
                  <td><Badge tone="red">+{h.hikePct}%</Badge></td>
                  <td className="right"><strong>{inr(h.annualImpact)}/saal</strong></td>
                </tr>))}
              </tbody>
            </table></div>}
        <p className="muted mt">PO banate time bhi warning aati hai — naya rate purane se upar daala to
          screen pehle hi bata degi kitna extra ja raha hai. <Link href="/purchase">Purchase page par try karo →</Link></p>
      </section>

      {/* ---------- 5. Factory Board ---------- */}
      <section className="card mt" id="factory">
        <h2>🔧 Factory Board — Production Surveillance</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          Aaj ka target <strong>{board.todayTarget}</strong> piece, QC-pass <strong>{board.todayGood}</strong>
          {" "}({board.todayPct}%){board.downtimeToday > 0 && <> · machine band kul <strong>{board.downtimeToday} min</strong></>}
        </p>

        <h3>Job kahan atka hai</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Job</th><th>Stage</th><th>Machine / Operator</th><th>Progress</th><th>Atka</th></tr></thead>
          <tbody>{board.stuckJobs.map(({ job, stuckDays }) => (
            <tr key={job.id} className={stuckDays >= 3 ? "row-zero" : stuckDays >= 2 ? "row-low" : ""}>
              <td><strong>{job.code}</strong> · {job.name}</td>
              <td><Badge tone={stuckDays >= 2 ? "red" : "amber"}>{job.stage}</Badge></td>
              <td>{job.machine ?? "—"}<div className="muted">{job.operator ?? ""}</div></td>
              <td>{job.doneQty ?? 0} / {job.targetQty ?? "—"} piece</td>
              <td>{stuckDays >= 2
                ? <span className="stock-low"><strong>{stuckDays} din se yahi atka 🔴</strong></span>
                : `${stuckDays} din`}</td>
            </tr>))}
          </tbody>
        </table></div>

        <h3 className="mt">Machine-wise aaj: target vs actual</h3>
        {board.machines.length === 0 ? <p className="muted">Aaj ki floor entry abhi nahi hui — neeche se pehli entry karo.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Machine</th><th>Operator</th><th>Target</th><th>QC-Pass</th><th>Reject</th><th>Downtime</th></tr></thead>
            <tbody>{board.machines.map((m) => (
              <tr key={m.machine} className={m.target > 0 && m.good / m.target < 0.8 ? "row-low" : ""}>
                <td><strong>{m.machine}</strong></td>
                <td>{m.operators.join(", ")}</td>
                <td>{m.target}</td>
                <td><strong>{m.good}</strong> ({m.target > 0 ? Math.round((m.good / m.target) * 100) : 0}%)</td>
                <td>{m.reject}</td>
                <td>{m.downtimeMins > 0
                  ? <span className="stock-low">{m.downtimeMins} min — {m.reasons.join("; ")}</span>
                  : "—"}</td>
              </tr>))}
            </tbody>
          </table></div>)}

        <h3 className="mt">Operator hisaab — pichle 7 din (piece-rate sirf QC-pass par)</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Operator</th><th>QC-Pass Piece</th><th>Reject (paise nahi)</th>
            {showMoney && <><th className="right">Kamaya</th><th className="right">Advance Kata</th><th className="right">Net Dena Hai</th></>}</tr></thead>
          <tbody>{board.operators.map((o) => (
            <tr key={o.operator}>
              <td><strong>{o.operator}</strong></td><td>{o.good}</td><td>{o.reject}</td>
              {showMoney && <><td className="right">{money(o.earned)}</td>
                <td className="right">{o.advance > 0 ? money(o.advance) : "—"}</td>
                <td className="right"><strong>{money(o.net)}</strong></td></>}
            </tr>))}
          </tbody>
        </table></div>
        <p className="muted">Reject piece ke paise nahi bante — payday ka jhagda khatam.
          Advance usi hisaab mein kat jata hai.</p>

        <h3 className="mt">Machine / Operator Master</h3>
        <p className="muted">Factory ki machine aur operator yahan add hote hain — nayi machine
          aaye ya naya operator join kare, Manager naam add kare, floor entry turant chalegi.
          Abhi list mein: {machines.length} machine, {operators.length} operator.</p>
        {role === "manager" ? (
          <div className="form-grid">
            <Field label="Nayi Machine ka Naam">
              <span className="flex" style={{ gap: 6 }}>
                <input value={newMachine} onChange={(e) => setNewMachine(e.target.value)}
                  placeholder="e.g. CNC Turning-2" maxLength={60}
                  onKeyDown={(e) => { if (e.key === "Enter") addMaster("machines", newMachine); }} />
                <button type="button" className="btn btn-sm" disabled={saving}
                  onClick={() => addMaster("machines", newMachine)}>+ Machine Add</button>
              </span></Field>
            <Field label="Naye Operator ka Naam">
              <span className="flex" style={{ gap: 6 }}>
                <input value={newOperator} onChange={(e) => setNewOperator(e.target.value)}
                  placeholder="e.g. Ramesh Kumar" maxLength={60}
                  onKeyDown={(e) => { if (e.key === "Enter") addMaster("operators", newOperator); }} />
                <button type="button" className="btn btn-sm" disabled={saving}
                  onClick={() => addMaster("operators", newOperator)}>+ Operator Add</button>
              </span></Field>
          </div>
        ) : <p className="muted">Nayi machine/operator Manager login se add hoti hai.</p>}
        {(machines.length === 0 || operators.length === 0) && (
          <div className="alert alert-error" role="alert">
            {machines.length === 0 && "Koi machine add nahi hai. "}
            {operators.length === 0 && "Koi operator add nahi hai. "}
            Floor entry se pehle Manager upar naam add kare.
          </div>)}

        <h3 className="mt">Roz ki floor entry — sirf 3 number</h3>
        <div className="form-grid">
          <Field label="Machine"><select value={fe.machine} onChange={(e) => setFe({ ...fe, machine: e.target.value })}>
            <option value="">Select machine…</option>
            {machines.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Operator"><select value={fe.operator} onChange={(e) => setFe({ ...fe, operator: e.target.value })}>
            <option value="">Select operator…</option>
            {operators.map((o) => <option key={o}>{o}</option>)}</select></Field>
          <Field label="Job (optional)"><select value={fe.jobId} onChange={(e) => setFe({ ...fe, jobId: e.target.value })}>
            <option value="">Select job…</option>
            {db.jobs.filter((j) => !j.deleted && j.status !== "Completed")
              .map((j) => <option key={j.id} value={j.id}>{j.code} — {j.name}</option>)}</select></Field>
          <Field label="Stage (badla ho to)"><input value={fe.stage} onChange={(e) => setFe({ ...fe, stage: e.target.value })} placeholder="e.g. Grinding" /></Field>
          <Field label="Target Qty"><input type="number" inputMode="decimal" min="0" value={fe.target} onChange={(e) => setFe({ ...fe, target: e.target.value })} /></Field>
          <Field label="Good Qty (QC-pass)"><input type="number" inputMode="decimal" min="0" value={fe.good} onChange={(e) => setFe({ ...fe, good: e.target.value })} /></Field>
          <Field label="Reject Qty"><input type="number" inputMode="decimal" min="0" value={fe.reject} onChange={(e) => setFe({ ...fe, reject: e.target.value })} /></Field>
          <Field label="Downtime (minutes)"><input type="number" inputMode="decimal" min="0" value={fe.downtime} onChange={(e) => setFe({ ...fe, downtime: e.target.value })} /></Field>
          <Field label="Downtime Reason"><select value={fe.reason} onChange={(e) => setFe({ ...fe, reason: e.target.value })}>
            <option value="">—</option>
            {["Material nahi tha", "Operator absent", "Breakdown", "Setting change", "Power cut", "Tool / die problem"].map((r) => <option key={r}>{r}</option>)}
          </select></Field>
          {showMoney && <Field label="Piece Rate (₹/QC-pass piece)"><input type="number" inputMode="decimal" min="0" value={fe.pieceRate} onChange={(e) => setFe({ ...fe, pieceRate: e.target.value })} /></Field>}
          {showMoney && <Field label="Advance Diya (₹, optional)"><input type="number" inputMode="decimal" min="0" value={fe.advance} onChange={(e) => setFe({ ...fe, advance: e.target.value })} /></Field>}
        </div>
        <button className="btn" disabled={saving || role === "purchase"} onClick={addFloorEntry}>
          {saving ? "Please wait…" : "Floor Entry Save Karo"}
        </button>
        {role === "purchase" && <p className="muted">Floor entry Store Keeper / Manager karta hai.</p>}
      </section>

      {/* ---------- 6. Soya Hua Paisa ---------- */}
      <section className="card mt" id="dead">
        <h2>💤 Soya Hua Paisa — Dead Stock</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <>Godown mein <strong>{money(dead.totalValue)}</strong> ka maal 30+ din se nahi chala
              {dead.value90 > 0 && <> — <span className="stock-low"><strong>{money(dead.value90)} to 90+ din se pada hai</strong></span></>}</>
            : <>{dead.rows.length} item 30+ din se bina movement pade hain</>}
        </p>
        <div className="grid grid-4">
          {dead.buckets.map((b) => (
            <div key={b.label} className={`card stat-card ${b.label.startsWith("90") ? "stat-red" : "stat-amber"}`}>
              <div className="stat-label">{b.label} se pada</div>
              <div className="stat-num" style={{ fontSize: 22 }}>{showMoney ? money(b.value) : `${b.count} item`}</div>
              <div className="muted">{b.count} item{showMoney && b.value > 0 ? ` · rakhne ki cost ~${money(b.value * 0.18)}/saal` : ""}</div>
            </div>))}
        </div>
        {dead.rows.length === 0 ? <p className="muted mt">Koi dead stock nahi hai. ✅</p> : (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>Stock</th>{showMoney && <th className="right">₹ Value</th>}<th>Last Movement</th><th>Pada Hai</th></tr></thead>
            <tbody>{dead.rows.map((r) => (
              <tr key={r.item.id} className={r.bucket === "90+" ? "row-zero" : "row-low"}>
                <td><Link href={`/items/${r.item.id}`}>{r.item.name}</Link>
                  <div className="muted">{r.item.code} · Bin {r.item.binLocation}</div></td>
                <td>{r.stock} {r.item.unit}</td>
                {showMoney && <td className="right"><strong>{money(r.value)}</strong></td>}
                <td>{fmtDate(r.lastMovement)}</td>
                <td><Badge tone={r.bucket === "90+" ? "red" : "amber"}>{r.idleDays} din</Badge></td>
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">PR banate time warning bhi aati hai — jo item pehle se pada hai,
          woh dobara kharidne se pehle screen rok kar puchegi.</p>
      </section>

      {/* ---------- 7. Stockout Shield ---------- */}
      <section className="card mt" id="stockout">
        <h2>🛡️ Stockout Shield — Production Rukne Se Pehle</h2>
        <p className="muted">Sirf qty nahi, <strong>kitne din ka stock bacha hai</strong> ye dikhta hai.
          Ek click mein PR draft, ek tap mein supplier ko WhatsApp PO message.
          Open PO pehle se hai to duplicate purchase ruk jata hai.</p>
        {shield.length === 0 ? <p className="muted">Koi item khatam hone wala nahi hai. ✅</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Item</th><th>Stock Bacha</th><th>Din Ka Stock</th><th>Raaste Mein / Pending</th><th>Action</th></tr></thead>
            <tbody>{shield.map((r) => (
              <tr key={r.item.id} className={r.daysCover !== null && r.daysCover <= 3 ? "row-zero" : "row-low"}>
                <td><Link href={`/items/${r.item.id}`}>{r.item.name}</Link>
                  <div className="muted">{r.item.code} · supplier: {r.supplierName}</div></td>
                <td>{r.stock} {r.item.unit}<div className="muted">reorder at {r.item.reorderLevel}</div></td>
                <td>{r.daysCover !== null
                  ? <Badge tone={r.daysCover <= 3 ? "red" : "amber"}>sirf {r.daysCover} din</Badge>
                  : "—"}</td>
                <td>{r.openPoQty > 0
                  ? <span className="stock-low">⚠ Open PO {r.openPoNumbers.join(", ")} — {r.openPoQty} {r.item.unit} raaste mein</span>
                  : r.pendingPrQty > 0
                    ? `PR pending ${r.pendingPrQty} ${r.item.unit}`
                    : "Kuch order nahi hua"}</td>
                <td><span className="flex" style={{ flexWrap: "wrap", gap: 6 }}>
                  <button type="button" className="btn btn-sm" disabled={saving}
                    onClick={() => createAutoPR(r.item.id)}>
                    {saving ? "Please wait…" : "⚡ Auto PR Banao"}</button>
                  <a className="btn btn-sm btn-ghost" href={r.poLink} target="_blank" rel="noreferrer">
                    💬 Supplier ko PO Message</a>
                </span></td>
              </tr>))}
            </tbody>
          </table></div>)}
      </section>

      <p className="muted mt">
        Ye sab ₹9,999 pehli baar (EMI ₹834/month), phir ₹4,999/year mein milta hai —
        setup, data import, training aur factory ke hisaab se customisation ke saath.
        Billing/accounts ke liye Tally/Marg rakho, ye uske upar ka control layer hai.
      </p>
    </>
  );
}
