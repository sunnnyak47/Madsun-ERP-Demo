"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr, todayISO, type Item } from "@/lib/types";
import { Badge, Field } from "@/components/ui";
import {
  addPpapDoc, addTool,
  burningLossReport,
  dualUnitSummary, energyAudit, exportPackingCalc,
  freightReport, fuelReport,
  heatLotSummary, heatTraceability, issueTool, itc04Report,
  opsOf, packingList,
  pieceRateMonthly, pieceRateWagesDraft, powerReport, ppapChecklist,
  recordExportPacking,
  recordFreight, recordFuelEntry, recordHeatLot,
  recordHeatTreatment, recordPowerEntry, recordScrapSale,
  recordWeighbridge, returnHeatTreatment, returnTool, scrapSaleReport,
  setDualUnit, toolRoomReport,
} from "@/lib/forging-modules";
import { itemStockOf } from "@/lib/forging";

/**
 * Forging ke chhote register. Har ek apne page par ek tab hai: heat Items par,
 * scrap aur freight Dispatch par, fuel Reports par. Yahan sirf form aur list hai.
 */
function useSection() {
  const { db, act, role, saving, user } = useStore();
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const isManager = role === "manager", canSeeRate = role !== "store_keeper", live = db.items.filter((i) => !i.deleted);
  return {
    db, act, role, saving, user, isManager,
    done: (e: string | null, ok: string) => setNote({ bad: !!e, text: e ?? ok }),
    money: (v: number) => (canSeeRate ? inr(v) : "-"),
    note: <div aria-live="polite">{note && <div className={`alert ${note.bad ? "alert-error" : "alert-ok"}`} role={note.bad ? "alert" : "status"}>{note.text}</div>}</div>,
    item: (id?: string) => db.items.find((i) => i.id === id), allItems: live,
    rawItems: live.filter((i) => /kg/i.test(i.unit)),
    outputItems: live.filter((i) => i.category === "Semi-Finished" || i.category === "Finished Good"),
    itemOptions: (list: Item[]) => list.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>),
    customers: db.customers.filter((c) => !c.deleted),
  };
}

export function BurningLoss() {
  const { db, money, note } = useSection();
  const burning = useMemo(() => burningLossReport(db), [db]);
  return (
    <section className="card mt">
          <h2>Burning loss</h2>
            <p className="muted">Red means above {burning.targetPct}%. For job cards the limit is {burning.jobTargetPct}%, because saw loss is included.</p>
          <div className="alert alert-info mt">
            Total issued {burning.totalIssueKg} kg · burning {burning.totalBurningKg} kg
            ({burning.overallPct}%) · loss {money(burning.totalLossValue)} ·
            {burning.overTargetCount} batches above target
          </div>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Batch</th><th>Machine</th><th>Operator</th><th>Shift</th>
              <th>Issue kg</th><th>Burning kg</th><th>%</th><th>Loss</th></tr></thead>
            <tbody>{burning.rows.slice(0, 12).map((r) => (
              <tr key={r.batchNumber}><td>{r.batchNumber}</td><td>{r.machine}</td>
                <td>{r.operator}</td><td>{r.shift}</td><td>{r.issueKg}</td>
                <td>{r.burningKg}</td>
                <td><Badge tone={r.overTarget ? "red" : "green"}>{r.burningPct}%</Badge></td>
                <td>{money(r.lossValue)}</td></tr>))}
            </tbody></table></div>
          <p className="muted">Machine-wise: {burning.byMachine.map((g) =>
            `${g.name} ${g.burningPct}%`).join(" · ") || "-"} ·
            Operator-wise: {burning.byOperator.map((g) =>
            `${g.name} ${g.burningPct}%`).join(" · ") || "-"}</p>
          {note}
    </section>);
}

export function HeatNumbers() {
  const { db, act, saving, user, done, rawItems, itemOptions, note } = useSection();
  const heats = useMemo(() => heatLotSummary(db), [db]);
  const [heat, setHeat] = useState({ heatNumber: "", itemId: "", qtyKg: "", cert: "", trace: "" });
  const trace = useMemo(() => heat.trace ? heatTraceability(db, heat.trace) : null, [db, heat.trace]);
  return (
    <section className="card mt">
          <h2>Heat numbers</h2>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Heat</th><th>Received kg</th><th>Issue kg</th><th>Balance</th>
              <th>Yield %</th><th>Rejection %</th><th>Dispatch pc</th></tr></thead>
            <tbody>{heats.map((h) => (
              <tr key={h.heatNumber}><td><b>{h.heatNumber}</b></td><td>{h.receivedKg}</td>
                <td>{h.issueKg}</td><td>{h.balanceKg}</td><td>{h.yieldPct}%</td>
                <td>{h.rejectionPct}%</td><td>{h.dispatchedQty}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="New heat number"><input value={heat.heatNumber}
              onChange={(e) => setHeat({ ...heat, heatNumber: e.target.value })} /></Field>
            <Field label="Raw item"><select value={heat.itemId}
              onChange={(e) => setHeat({ ...heat, itemId: e.target.value })}>
              <option value="">Select</option>{itemOptions(rawItems)}</select></Field>
            <Field label="Weight (kg)"><input type="number" value={heat.qtyKg}
              onChange={(e) => setHeat({ ...heat, qtyKg: e.target.value })} /></Field>
            <Field label="Mill certificate"><input value={heat.cert}
              onChange={(e) => setHeat({ ...heat, cert: e.target.value })} /></Field>
            <Field label="Heat trace / lot recall lookup"><input value={heat.trace}
              onChange={(e) => setHeat({ ...heat, trace: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordHeatLot(d, {
              heatNumber: heat.heatNumber, itemId: heat.itemId,
              qtyKg: +heat.qtyKg, millCertificate: heat.cert,
              createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Heat lot recorded — it will be traceable from GRN to dispatch.")}>
            Save Heat Lot</button>
          {trace && <div className="alert alert-info mt">
            Heat <b>{trace.heatNumber}</b>: received {trace.receivedKg} kg · issued {trace.issueKg} kg ·
            balance {trace.balanceKg} kg · batch {trace.batches.map((b) => b.number).join(", ") || "-"} ·
            cutting {trace.cuttings.length} · dispatch: {trace.dispatches.map((d) =>
              `${d.dispatchNumber} ${d.customerName} × ${d.qty}`).join(" · ") || "none yet"}
          </div>}
          {note}
    </section>);
}

export function DualUnit() {
  const { db, act, saving, isManager, done, money, allItems, itemOptions, note } = useSection();
  const dual = useMemo(() => dualUnitSummary(db), [db]);
  const [dualF, setDualF] = useState({ itemId: "", secondaryUnit: "Kg", weightPerPieceKg: "", theoretical: "" });
  return (
    <section className="card mt">
          <h2>Kg and pieces of one item</h2>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Item</th><th>Stock</th><th>Kg</th><th>Piece</th>
              <th>Theoretical kg</th><th>Difference</th><th>Rate/kg</th><th>Rate/pc</th></tr></thead>
            <tbody>{dual.map((d) => (
              <tr key={d.itemId}><td>{d.itemCode} {d.itemName}</td>
                <td>{d.stockQty} {d.primaryUnit}</td><td>{d.stockKg} kg</td>
                <td>{d.stockPieces} pc</td><td>{d.theoreticalKg} kg</td>
                <td>{d.weightDifferenceKg} kg</td>
                <td>{money(d.ratePerKg)}</td><td>{money(d.ratePerPiece)}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Item"><select value={dualF.itemId}
              onChange={(e) => setDualF({ ...dualF, itemId: e.target.value })}>
              <option value="">Select</option>{itemOptions(allItems)}</select></Field>
            <Field label="Secondary unit"><input value={dualF.secondaryUnit}
              onChange={(e) => setDualF({ ...dualF, secondaryUnit: e.target.value })} /></Field>
            <Field label="Weight per piece (kg)"><input type="number" value={dualF.weightPerPieceKg}
              onChange={(e) => setDualF({ ...dualF, weightPerPieceKg: e.target.value })} /></Field>
            <Field label="Theoretical weight (kg)"><input type="number" value={dualF.theoretical}
              onChange={(e) => setDualF({ ...dualF, theoretical: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving || !isManager} onClick={() => done(act((d) => {
            if (!isManager) return "Only the Manager sets dual units.";
            const r = setDualUnit(d, dualF.itemId, {
              secondaryUnit: dualF.secondaryUnit,
              weightPerPieceKg: +dualF.weightPerPieceKg,
              theoreticalWeightKg: +dualF.theoretical || undefined,
            });
            if ("error" in r) return r.error;
          }), "Dual unit set — stock will show in both kg and pieces.")}>
            Set Dual Unit {isManager ? "" : "(Manager)"}</button>
          {note}
    </section>);
}

export function Energy() {
  const { db, act, saving, user, isManager, done, money, note } = useSection();
  const fuel = useMemo(() => fuelReport(db), [db]);
  const power = useMemo(() => powerReport(db), [db]);
  const energy = useMemo(() => energyAudit(db), [db]);
  const [en, setEn] = useState({ fuelType: "PNG Gas", litres: "", fuelRate: "52", batchNumber: "", productionKg: "700", meterStart: "", meterEnd: "", powerRate: "8.5" });
  return (
    <section className="card mt">
          <h2>Furnace fuel and power</h2>
          <div className="alert alert-info mt">
            Fuel: {fuel.totalLitres} litre / {fuel.totalKg} kg = {fuel.fuelPerKg} litre/kg
            ({money(fuel.costPerKg)}/kg) · {fuel.overLimitCount} entries above limit ·
            Power: {power.totalUnits} unit / {power.totalKg} kg = {power.unitPerKg} unit/kg
          </div>
          <div className="form-grid mt">
            <Field label="Fuel type"><input value={en.fuelType}
              onChange={(e) => setEn({ ...en, fuelType: e.target.value })} /></Field>
            <Field label="Fuel (litre)"><input type="number" value={en.litres}
              onChange={(e) => setEn({ ...en, litres: e.target.value })} /></Field>
            <Field label="Fuel rate ₹/litre"><input type="number" value={en.fuelRate}
              onChange={(e) => setEn({ ...en, fuelRate: e.target.value })} /></Field>
            <Field label="Batch number"><input value={en.batchNumber}
              onChange={(e) => setEn({ ...en, batchNumber: e.target.value })} /></Field>
            <Field label="Production (kg)"><input type="number" value={en.productionKg}
              onChange={(e) => setEn({ ...en, productionKg: e.target.value })} /></Field>
            <Field label="Meter start"><input type="number" value={en.meterStart}
              onChange={(e) => setEn({ ...en, meterStart: e.target.value })} /></Field>
            <Field label="Meter end"><input type="number" value={en.meterEnd}
              onChange={(e) => setEn({ ...en, meterEnd: e.target.value })} /></Field>
            <Field label="Power rate ₹/unit"><input type="number" value={en.powerRate}
              onChange={(e) => setEn({ ...en, powerRate: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordFuelEntry(d, {
              fuelType: en.fuelType, litres: +en.litres,
              ratePerLitre: +en.fuelRate, batchNumber: en.batchNumber || undefined,
              productionKg: +en.productionKg, createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Fuel entry saved for cost per kg.")}>
            Record Fuel Entry</button>
          <button className="btn btn-ghost mt" disabled={saving} style={{ marginLeft: 8 }}
            onClick={() => done(act((d) => {
              const r = recordPowerEntry(d, {
                meterStart: +en.meterStart, meterEnd: +en.meterEnd,
                ratePerUnit: +en.powerRate, batchNumber: en.batchNumber || undefined,
                productionKg: +en.productionKg, createdBy: user?.username,
              });
              if ("error" in r) return r.error;
            }), "Meter reading saved for cost per kg.")}>
            Record Power Entry</button>
          <p className="muted">These entries only work out the cost per kg. The monthly bill goes into accounts once,
            {isManager ? <> from <Link href="/accounts?tab=Bills">Accounts, Bills</Link>.</> : " entered by the Manager."}</p>
          <h3 className="mt">Month by month</h3>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Month</th><th>Fuel ₹</th><th>Power ₹</th><th>Production kg</th>
              <th>Energy ₹/kg</th><th>Vs Previous Month</th></tr></thead>
            <tbody>{energy.rows.map((r) => (
              <tr key={r.month}><td>{r.month}</td><td>{money(r.fuelCost)}</td>
                <td>{money(r.powerCost)}</td><td>{r.kg}</td>
                <td>{money(r.energyCostPerKg)}</td>
                <td><Badge tone={r.changePct > 0 ? "red" : "green"}>{r.changePct}%</Badge></td></tr>))}
            </tbody></table></div>
          {energy.costliestBatch && <p className="muted">Most expensive batch (energy):
            {energy.costliestBatch.batchNumber} — {money(energy.costliestBatch.energyCost)}</p>}
          {note}
    </section>);
}

export function Wages() {
  const { db, act, saving, user, isManager, done, money, note } = useSection();
  const month = todayISO().slice(0, 7);
  const wages = useMemo(() => pieceRateMonthly(db, month), [db, month]);
  return (
    <section className="card mt">
          <h2>Piece-rate wages, {month}</h2>
            <p className="muted">Only pieces that passed quality are counted.</p>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Operator</th><th>Good pc</th><th>Reject</th><th>Days</th>
              <th>Amount</th><th>Advance</th><th>Payable</th></tr></thead>
            <tbody>{wages.rows.map((r) => (
              <tr key={r.operator}><td>{r.operator}</td><td>{r.goodQty}</td>
                <td>{r.rejectQty}</td><td>{r.days}</td><td>{money(r.amount)}</td>
                <td>{money(r.advance)}</td><td><b>{money(r.payable)}</b></td></tr>))}
              {wages.rows.length === 0 && <tr><td colSpan={7}>No floor entries this month.</td></tr>}
            </tbody></table></div>
          <button className="btn mt" disabled={saving || !isManager} onClick={() => done(act((d) => {
            if (!isManager) return "Only the Manager creates the wages draft.";
            const r = pieceRateWagesDraft(d, month, user?.username);
            if ("error" in r) return r.error;
          }), "Wages draft created — approve it in Accounts to make payment.")}>
            Create Monthly Wages Draft {isManager ? "" : "(Manager)"}</button>
          {note}
    </section>);
}

export function ScrapSale() {
  const { db, act, saving, user, isManager, done, money, note } = useSection();
  const scrap = useMemo(() => scrapSaleReport(db), [db]);
  const [ss, setSs] = useState({ scrapItemId: "", customerId: "", qtyKg: "", ratePerKg: "", vehicle: "", km: "" });
  return (
    <section className="card mt">
          <h2>Scrap</h2>
          <dl className="job-facts">
            <div><dt>Made in production</dt><dd>{scrap.generatedKg} kg</dd></div>
            <div><dt>Sold</dt><dd>{scrap.soldKg} kg{isManager ? `, ${money(scrap.income)}` : ""}</dd></div>
            <div><dt>In stock now</dt><dd>{scrap.stockKg} kg</dd></div>
          </dl>
          {scrap.theftFlag && <div className="job-warn">{scrap.theftFlag}</div>}
          {!isManager ? <p className="muted">The Manager sells scrap and makes the invoice.</p> : <>
            <div className="form-grid mt">
              <Field label="Scrap"><select value={ss.scrapItemId}
                onChange={(e) => setSs({ ...ss, scrapItemId: e.target.value })}>
                <option value="">Select</option>
                {db.items.filter((i) => !i.deleted && (i.forgingKind === "Scrap" || i.forgingKind === "Iron Dust")).map((i) =>
                  <option key={i.id} value={i.id}>{i.name}, {itemStockOf(db, i.id)} kg in stock</option>)}</select></Field>
              <Field label="Buyer"><select value={ss.customerId}
                onChange={(e) => setSs({ ...ss, customerId: e.target.value })}>
                <option value="">Select</option>
                {db.customers.filter((c) => !c.deleted).map((c) =>
                  <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
              <Field label="Weight (kg)"><input type="number" min="0" step="any" inputMode="decimal" value={ss.qtyKg}
                onChange={(e) => setSs({ ...ss, qtyKg: e.target.value })} /></Field>
              <Field label="Rate per kg (₹, before GST)"><input type="number" min="0" step="any" inputMode="decimal" value={ss.ratePerKg}
                onChange={(e) => setSs({ ...ss, ratePerKg: e.target.value })} /></Field>
              <Field label="Vehicle number"><input value={ss.vehicle}
                onChange={(e) => setSs({ ...ss, vehicle: e.target.value })} /></Field>
              <Field label="Distance (km)"><input type="number" min="0" inputMode="numeric" value={ss.km}
                onChange={(e) => setSs({ ...ss, km: e.target.value })} /></Field>
            </div>
            {+ss.qtyKg > 0 && +ss.ratePerKg > 0 && <p>Value before GST: <strong>{inr(+ss.qtyKg * +ss.ratePerKg)}</strong></p>}
            <button className="btn" disabled={saving} onClick={() => {
              let made = "";
              const e = act((d) => {
                const r = recordScrapSale(d, {
                  scrapItemId: ss.scrapItemId, customerId: ss.customerId, qtyKg: +ss.qtyKg, ratePerKg: +ss.ratePerKg,
                  vehicle: ss.vehicle, distanceKm: +ss.km || undefined, createdBy: user?.username,
                });
                if ("error" in r) return r.error;
                made = r.dispatch.invoiceNumber ?? "";
              });
              done(e, `Invoice ${made} is made and the scrap is out of stock. Print it from the list below. The e-way file is on the Dispatch page.`);
              if (!e) setSs({ ...ss, customerId: "", qtyKg: "", ratePerKg: "", vehicle: "", km: "" });
            }}>Sell scrap and make invoice</button>
          </>}
          {isManager && scrap.sales.length > 0 && <div className="table-wrap mt"><table>
            <thead><tr><th>Date</th><th>Buyer</th><th>Weight</th><th>Value</th><th>Invoice</th></tr></thead>
            <tbody>{scrap.sales.slice(0, 20).map((x, i) => (
              <tr key={x.number + i}><td>{fmtDate(x.date)}</td><td data-no-translate>{db.customers.find((c) => c.id === x.customerId)?.name ?? "-"}</td>
                <td>{x.kg} kg</td><td>{money(x.amount)}</td>
                <td>{x.dispatchId && x.invoiceNumber ? <Link href={`/print/invoice/${x.dispatchId}`}>{x.invoiceNumber}</Link> : x.number}</td></tr>))}</tbody>
          </table></div>}
          {note}
    </section>);
}

export function HeatTreatmentWork() {
  const { db, act, saving, user, done, money, outputItems, itemOptions, note } = useSection();
  const itc = useMemo(() => itc04Report(db), [db]);
  const [ht, setHt] = useState({ partyName: "", itemId: "", qty: "", weightKg: "", process: "Hardening + Tempering", ratePerKg: "14", expected: "", returnId: "", returnQty: "", returnKg: "" });
  return (
    <section className="card mt">
          <h2>Heat treatment outside</h2>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Challan</th><th>Party</th><th>Process</th><th>Sent</th>
              <th>Returned</th><th>Pending</th><th>Overdue Days</th><th>Charges</th></tr></thead>
            <tbody>{itc.rows.slice(0, 10).map((r) => (
              <tr key={r.challan}><td>{r.challan}</td><td>{r.party}</td>
                <td>{r.process}</td><td>{r.sentQty} pc</td><td>{r.returnedQty}</td>
                <td>{r.pendingQty}</td>
                <td>{r.overdueDays > 0
                  ? <Badge tone="red">{r.overdueDays} days</Badge> : "-"}</td>
                <td>{money(r.charges)}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Party name"><input value={ht.partyName}
              onChange={(e) => setHt({ ...ht, partyName: e.target.value })} /></Field>
            <Field label="Item"><select value={ht.itemId}
              onChange={(e) => setHt({ ...ht, itemId: e.target.value })}>
              <option value="">Select</option>{itemOptions(outputItems)}</select></Field>
            <Field label="Qty (pc)"><input type="number" value={ht.qty}
              onChange={(e) => setHt({ ...ht, qty: e.target.value })} /></Field>
            <Field label="Weight (kg)"><input type="number" value={ht.weightKg}
              onChange={(e) => setHt({ ...ht, weightKg: e.target.value })} /></Field>
            <Field label="Process"><input value={ht.process}
              onChange={(e) => setHt({ ...ht, process: e.target.value })} /></Field>
            <Field label="Rate ₹/kg"><input type="number" value={ht.ratePerKg}
              onChange={(e) => setHt({ ...ht, ratePerKg: e.target.value })} /></Field>
            <Field label="Expected return date"><input type="date" value={ht.expected}
              onChange={(e) => setHt({ ...ht, expected: e.target.value })} /></Field>
            <Field label="Return challan"><select value={ht.returnId}
              onChange={(e) => setHt({ ...ht, returnId: e.target.value })}>
              <option value="">Select</option>
              {opsOf(db, "HeatTreatment").filter((o) => o.status !== "Closed")
                .map((o) => <option key={o.id} value={o.id}>{o.number} — {String(o.data.partyName ?? "")}</option>)}
              </select></Field>
            <Field label="Returned qty"><input type="number" value={ht.returnQty}
              onChange={(e) => setHt({ ...ht, returnQty: e.target.value })} /></Field>
            <Field label="Returned kg"><input type="number" value={ht.returnKg}
              onChange={(e) => setHt({ ...ht, returnKg: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordHeatTreatment(d, {
              partyName: ht.partyName, itemId: ht.itemId, qty: +ht.qty,
              weightKg: +ht.weightKg, process: ht.process,
              ratePerKg: +ht.ratePerKg,
              expectedReturnDate: ht.expected || todayISO(),
              createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Heat treatment challan created. It will appear in ITC-04. Enter the party's bill in Accounts when it comes.")}>
            Send for Heat Treatment</button>
          <button className="btn btn-ghost mt" disabled={saving} style={{ marginLeft: 8 }}
            onClick={() => done(act((d) => {
              const r = returnHeatTreatment(d, {
                opId: ht.returnId, returnedQty: +ht.returnQty,
                returnedWeightKg: +ht.returnKg,
              });
              if ("error" in r) return r.error;
            }), "Return recorded — pending figures updated.")}>
            Record Return</button>
          
          {note}
    </section>);
}

export function Ppap() {
  const { db, act, saving, user, done, outputItems, itemOptions, customers, note } = useSection();
  const [ops, setOps] = useState({ customerId: "", ppapItemId: "", ppapDoc: "Control Plan", ppapStatus: "Ready" });
  const ppap = ops.ppapItemId ? ppapChecklist(db, ops.ppapItemId, ops.customerId || undefined) : null;
  return (
    <section className="card mt">
          <h2>PPAP documents</h2>
          <div className="form-grid mt">
            {customers.length > 0 && <Field label="Customer"><select value={ops.customerId}
              onChange={(e) => setOps({ ...ops, customerId: e.target.value })}>
              <option value="">Select</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
            <Field label="Part / item"><select value={ops.ppapItemId}
              onChange={(e) => setOps({ ...ops, ppapItemId: e.target.value })}>
              <option value="">Select</option>{itemOptions(outputItems)}</select></Field>
            <Field label="Document"><input value={ops.ppapDoc}
              onChange={(e) => setOps({ ...ops, ppapDoc: e.target.value })} /></Field>
            <Field label="Status"><select value={ops.ppapStatus}
              onChange={(e) => setOps({ ...ops, ppapStatus: e.target.value })}>
              <option>Pending</option><option>Ready</option>
              <option>Submitted</option><option>Approved</option></select></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = addPpapDoc(d, {
              itemId: ops.ppapItemId, customerId: ops.customerId || undefined,
              docType: ops.ppapDoc,
              status: ops.ppapStatus as "Pending" | "Ready" | "Submitted" | "Approved",
              createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "PPAP document recorded.")}>Save PPAP Doc</button>
          {ppap && <div className="table-wrap mt"><table>
            <thead><tr><th>Document</th><th>Status</th><th>Expiry</th></tr></thead>
            <tbody>{ppap.rows.map((r) => (
              <tr key={r.docType}><td>{r.docType}</td>
                <td><Badge tone={r.status === "Pending" ? "red" : "green"}>{r.status}</Badge></td>
                <td>{r.expired ? <Badge tone="red">Expired {r.expiryDate}</Badge>
                  : r.expiryDate || "-"}</td></tr>))}
            </tbody></table>
            <p className="muted">PPAP {ppap.ready}/{ppap.total} ready ({ppap.completePct}%)</p></div>}
          {note}
    </section>);
}

export function Weighbridge() {
  const { db, act, saving, user, done, note } = useSection();
  const [ops, setOps] = useState({ vehicle: "", grossKg: "", tareKg: "", invoiceKg: "" });
  return (
    <section className="card mt">
          <h2>Weighbridge slip</h2>
          <div className="form-grid mt">
            <Field label="Vehicle"><input value={ops.vehicle}
              onChange={(e) => setOps({ ...ops, vehicle: e.target.value })} /></Field>
            <Field label="Gross kg"><input type="number" value={ops.grossKg}
              onChange={(e) => setOps({ ...ops, grossKg: e.target.value })} /></Field>
            <Field label="Tare kg"><input type="number" value={ops.tareKg}
              onChange={(e) => setOps({ ...ops, tareKg: e.target.value })} /></Field>
            <Field label="Bill weight kg"><input type="number" value={ops.invoiceKg}
              onChange={(e) => setOps({ ...ops, invoiceKg: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordWeighbridge(d, {
              vehicle: ops.vehicle, grossKg: +ops.grossKg, tareKg: +ops.tareKg,
              invoiceWeightKg: +ops.invoiceKg, createdBy: user?.username,
            });
            if ("error" in r) return r.error;
            if (r.flag) return r.flag;
          }), "Weighbridge slip saved — weight matches the bill.")}>
            Save Slip</button>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Slip</th><th>Vehicle</th><th>Net kg</th><th>Bill kg</th><th>Difference</th></tr></thead>
            <tbody>{opsOf(db, "Weighbridge").slice(0, 6).map((o) => (
              <tr key={o.id}><td>{o.number}</td><td>{String(o.data.vehicle ?? "")}</td>
                <td>{o.weightKg}</td><td>{String(o.data.invoiceWeightKg ?? "")}</td>
                <td><Badge tone={o.status === "Matched" ? "green" : "red"}>
                  {String(o.data.differenceKg ?? 0)} kg</Badge></td></tr>))}
            </tbody></table></div>
          {note}
    </section>);
}

export function Freight() {
  const { db, act, saving, user, done, money, note } = useSection();
  const freight = useMemo(() => freightReport(db), [db]);
  const [ops, setOps] = useState({ dispatch: "", transporter: "", freightKg: "", freightAmount: "", tdsRate: "1" });
  return (
    <section className="card mt">
          <h2>Freight, {money(freight.totalPayable)} to pay</h2>
          <div className="form-grid mt">
            <Field label="Dispatch note"><select value={ops.dispatch}
              onChange={(e) => setOps({ ...ops, dispatch: e.target.value })}>
              <option value="">Select</option>{db.dispatches.slice(0, 50).map((d) => <option key={d.id} value={d.number}>{d.number}, {d.vehicle}</option>)}</select></Field>
            <Field label="Transporter"><input value={ops.transporter}
              onChange={(e) => setOps({ ...ops, transporter: e.target.value })} /></Field>
            <Field label="Weight kg"><input type="number" value={ops.freightKg}
              onChange={(e) => setOps({ ...ops, freightKg: e.target.value })} /></Field>
            <Field label="Freight ₹"><input type="number" value={ops.freightAmount}
              onChange={(e) => setOps({ ...ops, freightAmount: e.target.value })} /></Field>
            <Field label="TDS %"><input type="number" value={ops.tdsRate}
              onChange={(e) => setOps({ ...ops, tdsRate: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordFreight(d, {
              transporter: ops.transporter, weightKg: +ops.freightKg,
              freightAmount: +ops.freightAmount, tdsRate: +ops.tdsRate,
              paidBy: "Us", dispatchNumber: ops.dispatch || undefined, createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Freight recorded — payable after TDS deduction is in the accounting draft.")}>
            Record Freight</button>
          <p className="muted">{freight.byTransporter.map((t) =>
            `${t.transporter}: ${t.trips} trips, payable ${money(t.payable)}`).join(" · ")}</p>
          {note}
    </section>);
}

export function ToolRoom() {
  const { db, act, saving, user, done, note } = useSection();
  const tools = useMemo(() => toolRoomReport(db), [db]);
  const [ops, setOps] = useState({ toolCode: "", toolName: "", rack: "", issueTo: "" });
  return (
    <section className="card mt">
          <h2>Tool room — issued {tools.issued.length} ·
            calibration due {tools.calibrationDue.length}</h2>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Tool</th><th>Rack</th><th>Status</th><th>Issued To</th><th>Use count</th></tr></thead>
            <tbody>{tools.tools.map((t) => (
              <tr key={t.id}><td>{String(t.data.code ?? "")} {String(t.data.name ?? "")}</td>
                <td>{String(t.data.rackLocation ?? "")}</td>
                <td><Badge tone={t.status === "Issued" ? "red" : "green"}>{t.status}</Badge></td>
                <td>{String(t.data.issuedTo ?? "") || "-"}</td><td>{t.qty2}</td></tr>))}
            </tbody></table></div>
          <div className="form-grid mt">
            <Field label="Tool code"><input value={ops.toolCode}
              onChange={(e) => setOps({ ...ops, toolCode: e.target.value })} /></Field>
            <Field label="Tool name (if new)"><input value={ops.toolName}
              onChange={(e) => setOps({ ...ops, toolName: e.target.value })} /></Field>
            <Field label="Rack"><input value={ops.rack}
              onChange={(e) => setOps({ ...ops, rack: e.target.value })} /></Field>
            <Field label="Issued to"><input value={ops.issueTo}
              onChange={(e) => setOps({ ...ops, issueTo: e.target.value })} /></Field>
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = addTool(d, {
              code: ops.toolCode, name: ops.toolName, rackLocation: ops.rack,
              createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Tool added to the tool room.")}>Add Tool</button>
          <button className="btn btn-ghost mt" disabled={saving} style={{ marginLeft: 8 }}
            onClick={() => done(act((d) => {
              const r = issueTool(d, ops.toolCode, ops.issueTo, user?.username);
              if ("error" in r) return r.error;
            }), "Tool issued — who holds it is recorded.")}>Issue Tool</button>
          <button className="btn btn-ghost mt" disabled={saving} style={{ marginLeft: 8 }}
            onClick={() => done(act((d) => {
              const r = returnTool(d, ops.toolCode);
              if ("error" in r) return r.error;
            }), "Tool returned.")}>Return Tool</button>
          {note}
    </section>);
}

export function ExportPacking() {
  const { db, act, saving, user, done, item, outputItems, itemOptions, customers, note } = useSection();
  const [ops, setOps] = useState({ customerId: "", expItemId: "", expPieces: "", perBox: "50", perPallet: "12", boxTare: "1.2", palletTare: "18" });
  const expCalc = exportPackingCalc({
    pieces: +ops.expPieces || 0, piecesPerBox: +ops.perBox || 1,
    boxesPerPallet: +ops.perPallet || 1,
    netWeightPerPieceKg: item(ops.expItemId)?.weightPerPieceKg ?? 0,
    boxTareKg: +ops.boxTare || 0, palletTareKg: +ops.palletTare || 0,
  });
  return (
    <section className="card mt">
          <h2>Export packing</h2>
          <div className="form-grid mt">
            {customers.length > 0 && <Field label="Customer"><select value={ops.customerId}
              onChange={(e) => setOps({ ...ops, customerId: e.target.value })}>
              <option value="">Select</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
            <Field label="Item"><select value={ops.expItemId}
              onChange={(e) => setOps({ ...ops, expItemId: e.target.value })}>
              <option value="">Select</option>{itemOptions(outputItems)}</select></Field>
            <Field label="Piece"><input type="number" value={ops.expPieces}
              onChange={(e) => setOps({ ...ops, expPieces: e.target.value })} /></Field>
            <Field label="Piece/box"><input type="number" value={ops.perBox}
              onChange={(e) => setOps({ ...ops, perBox: e.target.value })} /></Field>
            <Field label="Box/pallet"><input type="number" value={ops.perPallet}
              onChange={(e) => setOps({ ...ops, perPallet: e.target.value })} /></Field>
            <Field label="Box tare kg"><input type="number" value={ops.boxTare}
              onChange={(e) => setOps({ ...ops, boxTare: e.target.value })} /></Field>
            <Field label="Pallet tare kg"><input type="number" value={ops.palletTare}
              onChange={(e) => setOps({ ...ops, palletTare: e.target.value })} /></Field>
          </div>
          <div className="alert alert-info mt">
            {expCalc.boxes} box · {expCalc.pallets} pallet · net {expCalc.netKg} kg ·
            tare {expCalc.tareKg} kg · gross {expCalc.grossKg} kg
          </div>
          <button className="btn mt" disabled={saving} onClick={() => done(act((d) => {
            const r = recordExportPacking(d, {
              itemId: ops.expItemId, customerId: ops.customerId || undefined,
              pieces: +ops.expPieces, piecesPerBox: +ops.perBox,
              boxesPerPallet: +ops.perPallet,
              netWeightPerPieceKg: item(ops.expItemId)?.weightPerPieceKg ?? 0,
              boxTareKg: +ops.boxTare, palletTareKg: +ops.palletTare,
              fumigation: true, createdBy: user?.username,
            });
            if ("error" in r) return r.error;
          }), "Export packing list created — box/pallet/net-gross ready.")}>
            Create Packing List</button>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Packing list</th><th>Item</th><th>Piece</th><th>Box</th>
              <th>Pallet</th><th>Net</th><th>Gross</th></tr></thead>
            <tbody>{opsOf(db, "ExportPacking").slice(0, 6).map((o) => {
              const pl = packingList(db, o.id)!;
              return <tr key={o.id}><td>{pl.number}</td><td>{pl.itemName}</td>
                <td>{pl.pieces}</td><td>{pl.boxes}</td><td>{pl.pallets}</td>
                <td>{pl.netKg} kg</td><td>{pl.grossKg} kg</td></tr>;
            })}</tbody></table></div>
          {note}
    </section>);
}
