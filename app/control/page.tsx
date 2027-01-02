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
  const { db, act, role, user, saving, offline } = useStore();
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
    if (!it) return "Item not found.";
    const openPo = d.pos.filter((p) => isOpenPO(p))
      .flatMap((p) => p.lines).filter((l) => l.itemId === it.id)
      .reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);
    if (openPo > 0)
      return `Duplicate purchase blocked — ${openPo} ${it.unit} of ${it.name} is already in transit on an open PO. No new PR was created.`;
    const pendingPr = d.prs.some((r) => r.itemId === it.id &&
      (r.status === "Pending Approval" || r.status === "Approved"));
    if (pendingPr)
      return `Duplicate blocked — a PR for ${it.name} is already pending approval / PO creation.`;
    d.prs.unshift({
      id: uid(), number: nextNumber(d, "PR"), date: todayISO(), itemId: it.id,
      qty: it.reorderQty, requestedBy: user ? `${user.displayName} (@${user.username})` : "System",
      reason: "Stockout Shield: low days of cover — order before production stops",
      status: "Pending Approval", auto: true,
    });
  }), "Auto PR draft created — sent to the Purchase page for Manager approval.");

  /* ---- Factory Board: roz ki floor entry (3 number) ---- */
  const machines = db.machines ?? [];
  const operators = db.operators ?? [];
  const [newMachine, setNewMachine] = useState("");
  const [newOperator, setNewOperator] = useState("");
  const addMaster = (kind: "machines" | "operators", raw: string) => {
    const name = raw.trim();
    const e = act((d) => {
      if (role !== "manager") return "Only the Manager can add a new machine/operator.";
      if (!name) return kind === "machines" ? "Enter the machine name." : "Enter the operator name.";
      if (name.length > 60) return "Keep the name under 60 characters.";
      d[kind] = d[kind] ?? [];
      if (d[kind].some((x) => x.toLowerCase() === name.toLowerCase()))
        return `"${name}" is already in the list.`;
      d[kind] = [...d[kind], name].sort((a, b) => a.localeCompare(b));
    });
    done(e, kind === "machines"
      ? `Machine "${name}" added — it can now be selected in floor entries.`
      : `Operator "${name}" added — they can now be selected in floor entries.`);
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
    if (role === "purchase") return "The Purchase role cannot add floor entries. Please log in as Store Keeper or Manager.";
    const machine = fe.machine || machines[0];
    const operator = fe.operator || operators[0];
    if (!machine || !operator) return "Select a machine and an operator.";
    if (+fe.good < 0 || +fe.reject < 0 || (+fe.good === 0 && +fe.reject === 0 && +fe.downtime === 0))
      return "Enter at least one of: good qty, reject qty, or downtime.";
    if (+fe.downtime > 0 && !fe.reason.trim())
      return "If the machine was down, a downtime reason is required.";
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
  }), "Floor entry saved — Factory Board and operator accounts updated.");

  return (
    <>
      <h1>Owner Control — Factory at a Glance</h1>
      <p className="sub">
        Where money is stuck, where it is leaking, and which machine/job is held up —
        all on one screen{showMoney ? ", with ₹ values" : ""}.
      </p>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}
      <div className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
        <a className="btn btn-sm btn-ghost" href="#bahar">Money Stuck Outside</a>
        <a className="btn btn-sm btn-ghost" href="#yield">Yield / Leakage</a>
        <a className="btn btn-sm btn-ghost" href="#rate">Rate Hikes</a>
        <a className="btn btn-sm btn-ghost" href="#factory">Factory Board</a>
        <a className="btn btn-sm btn-ghost" href="#dead">Idle Money (Dead Stock)</a>
        <a className="btn btn-sm btn-ghost" href="#stockout">Stockout Shield</a>
      </div>

      <div className="mt"><ControlTower db={db} showMoney={showMoney} /></div>
      <div className="mt"><DailySummary db={db} showMoney={showMoney} /></div>

      {/* ---------- 2. Bahar Kitna Paisa Phansa ---------- */}
      <section className="card mt" id="bahar">
        <h2>Money Stuck Outside — Job-Worker Ageing</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <><strong>{money(bahar.totalValue)}</strong> worth of material is outside
              {bahar.overdueCount > 0 && <> — <span className="stock-low"><strong>{money(bahar.overdueValue)} overdue</strong></span></>}</>
            : <>{bahar.rows.length} challans outside — {bahar.overdueCount} overdue</>}
        </p>
        {bahar.rows.length === 0 ? <p className="muted">No material is currently with job-workers.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Challan / Party</th><th>Material Pending</th>{showMoney && <th className="right">₹ Value</th>}
              <th>Days Outside</th><th>Expected Return</th><th></th></tr></thead>
            <tbody>{bahar.rows.map((r) => (
              <tr key={r.challanId} className={r.daysOverdue >= 15 ? "row-zero" : r.daysOverdue > 0 ? "row-low" : ""}>
                <td><strong>{r.number}</strong> · {r.party}
                  <div className="muted">Sent {fmtDate(r.date)}</div>
                  {r.varianceFlag && <Badge tone="red">Alert: Scrap above allowed loss</Badge>}</td>
                <td>{r.lines.map((l) => (
                  <div key={l.itemId}>{l.itemName}: <strong>{l.pendingQty} {l.unit}</strong> pending
                    <div className="muted">Sent {l.sentQty} · returned {l.returnedQty} · scrap {l.scrappedQty}
                      {" "}(allowed {l.allowedLossPct}% = {l.allowedLossQty}) · expected back {l.expectedBackQty} {l.unit}</div>
                  </div>))}</td>
                {showMoney && <td className="right"><strong>{money(r.value)}</strong></td>}
                <td><Badge tone={r.daysOut >= 30 ? "red" : r.daysOut >= 15 ? "amber" : "green"}>{r.daysOut} days</Badge></td>
                <td>{fmtDate(r.expectedReturnDate)}
                  {r.daysOverdue > 0 && <div className="stock-low">{r.daysOverdue} days OVERDUE</div>}</td>
                <td>{!offline && <a className="btn btn-sm" href={r.reminderLink} target="_blank" rel="noreferrer">
                  WhatsApp Reminder</a>}</td>
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">The expected return date and allowed loss % are recorded when the challan is created —
          any variance is flagged automatically on return. <Link href="/challans">Challans page →</Link></p>
      </section>

      {/* ---------- 3. Yield / Leakage ---------- */}
      <section className="card mt" id="yield">
        <h2>Yield / Leakage Variance Board</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <>This month, <span className="stock-low"><strong>{money(yield_.monthExtraValue)} of extra material</strong></span> was consumed above BOM</>
            : <>Material consumed above BOM is flagged here in red</>}
        </p>
        {yield_.byMachine.length > 0 && (
          <div className="grid grid-4">
            {yield_.byMachine.map((m) => (
              <div key={m.machine} className={`card stat-card ${m.redFlag ? "stat-red" : "stat-green"}`}>
                <div className="stat-label">{m.machine} {m.redFlag ? <Badge tone="red">Alert</Badge> : <Badge tone="green">OK</Badge>}</div>
                <div className="stat-num" style={{ fontSize: 22 }}>{showMoney ? money(m.extraValue) : `${m.receipts} batches`}</div>
                <div className="muted">extra material · {m.receipts} production batches</div>
              </div>))}
          </div>)}
        {yield_.rows.length === 0 ? <p className="muted mt">No production receipts yet — yield will appear here as soon as a receipt is created on the Production page.</p> : (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Batch / Machine</th><th>Expected (BOM) vs Actual</th><th>Scrap %</th>{showMoney && <th className="right">Extra ₹ Loss</th>}</tr></thead>
            <tbody>{yield_.rows.map((r) => (
              <tr key={r.receiptNumber} className={r.redFlag ? "row-zero" : ""}>
                <td><strong>{r.assemblyNumber}</strong> · {r.madeItem} × {r.producedQty}
                  <div className="muted">{r.receiptNumber} · {fmtDate(r.date)} · {r.machine} · {r.operator}</div></td>
                <td>{r.lines.map((l, i) => (
                  <div key={i}>{l.itemName}: expected {l.expectedQty} {l.unit}, actual {l.actualQty} {l.unit}
                    {l.extraQty > 0 && <span className="stock-low"> (+{l.extraQty} extra, +{l.extraPct}%)</span>}</div>))}</td>
                <td><Badge tone={r.redFlag ? "red" : "green"}>{r.scrapPct}%{r.redFlag ? " — Alert" : ""}</Badge></td>
                {showMoney && <td className="right"><strong>{money(r.extraValue)}</strong></td>}
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">Every completed job is reconciled: how much material the BOM required versus
          how much was actually consumed. Worn dies, operator error or leakage — caught within the first month.</p>
      </section>

      {/* ---------- 4. Rate Badha ---------- */}
      <section className="card mt" id="rate">
        <h2>Supplier Rate Hike Alert</h2>
        {!showMoney
          ? <p className="muted">Rate information is visible to Manager/Purchase roles.</p>
          : hikes.length === 0
            ? <p className="muted">No item rate has increased in the last 60 days.</p>
            : <div className="table-wrap"><table>
              <thead><tr><th>Item / Supplier</th><th>Previous Rate</th><th>New Rate</th><th>Increase</th><th className="right">Annual Impact (est.)</th></tr></thead>
              <tbody>{hikes.map((h) => (
                <tr key={h.itemId} className="row-low">
                  <td><strong>{h.itemName}</strong><div className="muted">{h.supplierName}</div></td>
                  <td>{inr(h.prevRate)}/{h.unit}<div className="muted">{fmtDate(h.prevDate)}</div></td>
                  <td><strong>{inr(h.newRate)}/{h.unit}</strong><div className="muted">{fmtDate(h.newDate)}</div></td>
                  <td><Badge tone="red">+{h.hikePct}%</Badge></td>
                  <td className="right"><strong>{inr(h.annualImpact)}/year</strong></td>
                </tr>))}
              </tbody>
            </table></div>}
        <p className="muted mt">A warning also appears while creating a PO — if the new rate is above the previous one,
          the screen shows the extra cost upfront. <Link href="/purchase">Try it on the Purchase page →</Link></p>
      </section>

      {/* ---------- 5. Factory Board ---------- */}
      <section className="card mt" id="factory">
        <h2>Factory Board — Production Surveillance</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          Today's target <strong>{board.todayTarget}</strong> pieces, QC-passed <strong>{board.todayGood}</strong>
          {" "}({board.todayPct}%){board.downtimeToday > 0 && <> · total machine downtime <strong>{board.downtimeToday} min</strong></>}
        </p>

        <h3>Where Jobs Are Held Up</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Job</th><th>Stage</th><th>Machine / Operator</th><th>Progress</th><th>Held Up</th></tr></thead>
          <tbody>{board.stuckJobs.map(({ job, stuckDays }) => (
            <tr key={job.id} className={stuckDays >= 3 ? "row-zero" : stuckDays >= 2 ? "row-low" : ""}>
              <td><strong>{job.code}</strong> · {job.name}</td>
              <td><Badge tone={stuckDays >= 2 ? "red" : "amber"}>{job.stage}</Badge></td>
              <td>{job.machine ?? "—"}<div className="muted">{job.operator ?? ""}</div></td>
              <td>{job.doneQty ?? 0} / {job.targetQty ?? "—"} pieces</td>
              <td>{stuckDays >= 2
                ? <><span className="stock-low"><strong>Stuck here for {stuckDays} days</strong></span> <Badge tone="red">Alert</Badge></>
                : `${stuckDays} days`}</td>
            </tr>))}
          </tbody>
        </table></div>

        <h3 className="mt">Machine-wise Today: Target vs Actual</h3>
        {board.machines.length === 0 ? <p className="muted">No floor entry for today yet — add the first entry below.</p> : (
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

        <h3 className="mt">Operator Accounts — Last 7 Days (piece rate on QC-passed pieces only)</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Operator</th><th>QC-Pass Piece</th><th>Reject (unpaid)</th>
            {showMoney && <><th className="right">Earned</th><th className="right">Advance Deducted</th><th className="right">Net Payable</th></>}</tr></thead>
          <tbody>{board.operators.map((o) => (
            <tr key={o.operator}>
              <td><strong>{o.operator}</strong></td><td>{o.good}</td><td>{o.reject}</td>
              {showMoney && <><td className="right">{money(o.earned)}</td>
                <td className="right">{o.advance > 0 ? money(o.advance) : "—"}</td>
                <td className="right"><strong>{money(o.net)}</strong></td></>}
            </tr>))}
          </tbody>
        </table></div>
        <p className="muted">Rejected pieces are not paid — no payday disputes.
          Advances are deducted in the same account.</p>

        <h3 className="mt">Machine / Operator Master</h3>
        <p className="muted">Factory machines and operators are added here — when a new machine arrives
          or a new operator joins, the Manager adds the name and floor entries work immediately.
          Currently listed: {machines.length} machines, {operators.length} operators.</p>
        {role === "manager" ? (
          <div className="form-grid">
            <Field label="New Machine Name">
              <span className="flex" style={{ gap: 6 }}>
                <input value={newMachine} onChange={(e) => setNewMachine(e.target.value)}
                  placeholder="e.g. CNC Turning-2" maxLength={60}
                  onKeyDown={(e) => { if (e.key === "Enter") addMaster("machines", newMachine); }} />
                <button type="button" className="btn btn-sm" disabled={saving}
                  onClick={() => addMaster("machines", newMachine)}>+ Add Machine</button>
              </span></Field>
            <Field label="New Operator Name">
              <span className="flex" style={{ gap: 6 }}>
                <input value={newOperator} onChange={(e) => setNewOperator(e.target.value)}
                  placeholder="e.g. Ramesh Kumar" maxLength={60}
                  onKeyDown={(e) => { if (e.key === "Enter") addMaster("operators", newOperator); }} />
                <button type="button" className="btn btn-sm" disabled={saving}
                  onClick={() => addMaster("operators", newOperator)}>+ Add Operator</button>
              </span></Field>
          </div>
        ) : <p className="muted">New machines/operators are added from the Manager login.</p>}
        {(machines.length === 0 || operators.length === 0) && (
          <div className="alert alert-error" role="alert">
            {machines.length === 0 && "No machine has been added. "}
            {operators.length === 0 && "No operator has been added. "}
            The Manager must add names above before floor entries can be made.
          </div>)}

        <h3 className="mt">Daily Floor Entry — Just 3 Numbers</h3>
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
          <Field label="Stage (if changed)"><input value={fe.stage} onChange={(e) => setFe({ ...fe, stage: e.target.value })} placeholder="e.g. Grinding" /></Field>
          <Field label="Target Qty"><input type="number" inputMode="decimal" min="0" value={fe.target} onChange={(e) => setFe({ ...fe, target: e.target.value })} /></Field>
          <Field label="Good Qty (QC-pass)"><input type="number" inputMode="decimal" min="0" value={fe.good} onChange={(e) => setFe({ ...fe, good: e.target.value })} /></Field>
          <Field label="Reject Qty"><input type="number" inputMode="decimal" min="0" value={fe.reject} onChange={(e) => setFe({ ...fe, reject: e.target.value })} /></Field>
          <Field label="Downtime (minutes)"><input type="number" inputMode="decimal" min="0" value={fe.downtime} onChange={(e) => setFe({ ...fe, downtime: e.target.value })} /></Field>
          <Field label="Downtime Reason"><select value={fe.reason} onChange={(e) => setFe({ ...fe, reason: e.target.value })}>
            <option value="">—</option>
            {[["Material nahi tha", "Material not available"], ["Operator absent", "Operator absent"], ["Breakdown", "Breakdown"], ["Setting change", "Setting change"], ["Power cut", "Power cut"], ["Tool / die problem", "Tool / die problem"]].map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select></Field>
          {showMoney && <Field label="Piece Rate (₹/QC-pass piece)"><input type="number" inputMode="decimal" min="0" value={fe.pieceRate} onChange={(e) => setFe({ ...fe, pieceRate: e.target.value })} /></Field>}
          {showMoney && <Field label="Advance Paid (₹, optional)"><input type="number" inputMode="decimal" min="0" value={fe.advance} onChange={(e) => setFe({ ...fe, advance: e.target.value })} /></Field>}
        </div>
        <button className="btn" disabled={saving || role === "purchase"} onClick={addFloorEntry}>
          {saving ? "Please wait…" : "Save Floor Entry"}
        </button>
        {role === "purchase" && <p className="muted">Floor entries are made by the Store Keeper / Manager.</p>}
      </section>

      {/* ---------- 6. Soya Hua Paisa ---------- */}
      <section className="card mt" id="dead">
        <h2>Idle Money — Dead Stock</h2>
        <p className="sub" style={{ fontSize: 20 }}>
          {showMoney
            ? <><strong>{money(dead.totalValue)}</strong> worth of material in the store has not moved in 30+ days
              {dead.value90 > 0 && <> — <span className="stock-low"><strong>{money(dead.value90)} has been idle for 90+ days</strong></span></>}</>
            : <>{dead.rows.length} items have had no movement for 30+ days</>}
        </p>
        <div className="grid grid-4">
          {dead.buckets.map((b) => (
            <div key={b.label} className={`card stat-card ${b.label.startsWith("90") ? "stat-red" : "stat-amber"}`}>
              <div className="stat-label">{b.label.replace(" din", " days")} idle</div>
              <div className="stat-num" style={{ fontSize: 22 }}>{showMoney ? money(b.value) : `${b.count} item`}</div>
              <div className="muted">{b.count} items{showMoney && b.value > 0 ? ` · holding cost ~${money(b.value * 0.18)}/year` : ""}</div>
            </div>))}
        </div>
        {dead.rows.length === 0 ? <p className="muted mt">There is no dead stock.</p> : (
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>Stock</th>{showMoney && <th className="right">₹ Value</th>}<th>Last Movement</th><th>Idle For</th></tr></thead>
            <tbody>{dead.rows.map((r) => (
              <tr key={r.item.id} className={r.bucket === "90+" ? "row-zero" : "row-low"}>
                <td><Link href={`/items/${r.item.id}`}>{r.item.name}</Link>
                  <div className="muted">{r.item.code} · Bin {r.item.binLocation}</div></td>
                <td>{r.stock} {r.item.unit}</td>
                {showMoney && <td className="right"><strong>{money(r.value)}</strong></td>}
                <td>{fmtDate(r.lastMovement)}</td>
                <td><Badge tone={r.bucket === "90+" ? "red" : "amber"}>{r.idleDays} days</Badge></td>
              </tr>))}
            </tbody>
          </table></div>)}
        <p className="muted mt">A warning also appears while creating a PR — before re-ordering an item
          that is already lying idle, the screen will stop and ask.</p>
      </section>

      {/* ---------- 7. Stockout Shield ---------- */}
      <section className="card mt" id="stockout">
        <h2>Stockout Shield — Before Production Stops</h2>
        <p className="muted">Not just quantity — this shows <strong>how many days of stock remain</strong>.
          One click for a PR draft, one tap for a WhatsApp PO message to the supplier.
          If an open PO already exists, duplicate purchase is blocked.</p>
        {shield.length === 0 ? <p className="muted">No item is about to run out.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Item</th><th>Stock Remaining</th><th>Days of Stock</th><th>In Transit / Pending</th><th>Action</th></tr></thead>
            <tbody>{shield.map((r) => (
              <tr key={r.item.id} className={r.daysCover !== null && r.daysCover <= 3 ? "row-zero" : "row-low"}>
                <td><Link href={`/items/${r.item.id}`}>{r.item.name}</Link>
                  <div className="muted">{r.item.code} · supplier: {r.supplierName}</div></td>
                <td>{r.stock} {r.item.unit}<div className="muted">reorder at {r.item.reorderLevel}</div></td>
                <td>{r.daysCover !== null
                  ? <Badge tone={r.daysCover <= 3 ? "red" : "amber"}>only {r.daysCover} days</Badge>
                  : "—"}</td>
                <td>{r.openPoQty > 0
                  ? <span className="stock-low">Alert: Open PO {r.openPoNumbers.join(", ")} — {r.openPoQty} {r.item.unit} in transit</span>
                  : r.pendingPrQty > 0
                    ? `PR pending ${r.pendingPrQty} ${r.item.unit}`
                    : "Nothing ordered yet"}</td>
                <td><span className="flex" style={{ flexWrap: "wrap", gap: 6 }}>
                  <button type="button" className="btn btn-sm" disabled={saving}
                    onClick={() => createAutoPR(r.item.id)}>
                    {saving ? "Please wait…" : "Create Auto PR"}</button>
                  {!offline && <a className="btn btn-sm btn-ghost" href={r.poLink} target="_blank" rel="noreferrer">
                    PO Message to Supplier</a>}
                </span></td>
              </tr>))}
            </tbody>
          </table></div>)}
      </section>

      <p className="muted mt">
        All of this is included for ₹9,999 the first time (EMI ₹834/month), then ₹4,999/year —
        with setup, data import, training and customisation to your factory's needs.
        Keep Tally/Marg for billing/accounts; this is the control layer on top of it.
      </p>
    </>
  );
}
