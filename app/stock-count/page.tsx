"use client";
import { useMemo, useState } from "react";
import { useStore, stockOf } from "@/lib/store";
import { COMPANY, fmtDate, todayISO } from "@/lib/types";

/**
 * Physical stock count for go-live / periodic verification.
 * Print the count sheet (system qty hidden on paper is optional — the
 * sheet shows a blank physical column), count in the store, then the
 * Manager enters physical quantities and approves the variance posting.
 * Difference becomes a ledger adjustment entry with a reason.
 */
export default function StockCount() {
  const { db, user, role } = useStore();
  const [physical, setPhysical] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [countedBy, setCountedBy] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const items = useMemo(() => db.items.filter((i) => !i.deleted)
    .filter((i) => (i.name + " " + i.code + " " + i.binLocation + " " + (i.storeNumber ?? "")).toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (a.storeNumber ?? "").localeCompare(b.storeNumber ?? "") || a.binLocation.localeCompare(b.binLocation) || a.code.localeCompare(b.code)),
  [db.items, search]);

  const variances = items.map((i) => {
    const system = stockOf(db, i.id);
    const raw = physical[i.id];
    const phys = raw === undefined || raw === "" ? null : Number(raw);
    return { item: i, system, phys, diff: phys === null || Number.isNaN(phys) ? null : Math.round((phys - system) * 1000) / 1000 };
  }).filter((v) => v.diff !== null && v.diff !== 0);

  const post = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const entries = variances.map((v) => ({
        itemId: v.item.id, physicalQty: v.phys as number,
        reason: (reasons[v.item.id] || "").trim(),
      }));
      const res = await fetch("/api/stock-count", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries, countedBy: countedBy.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Stock-count posting failed.");
      setMsg(`Stock count approved and posted: ${data.adjusted} item(s) adjusted. Reloading…`);
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Stock-count posting failed.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="no-print">
        <h1>Physical Stock Count — godown ginati</h1>
        <p className="sub">Print the count sheet, count every item in the store, write the physical
          quantity, then the Manager enters it here and approves. The difference is posted as a
          stock-adjustment ledger entry with a reason — stock is never edited directly.</p>
        {err && <div className="alert alert-error">{err}</div>}
        {msg && <div className="alert alert-ok">{msg}</div>}
        <section className="card">
          <div className="form-grid">
            <label className="field"><span>Search item / code / bin / store</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. IGBT or A-01" /></label>
            <label className="field"><span>Counted by (ginati kisne ki)</span>
              <input value={countedBy} onChange={(e) => setCountedBy(e.target.value)} placeholder="Store keeper name" /></label>
          </div>
          <div className="flex">
            <button className="btn btn-ghost" onClick={() => window.print()}>Print count sheet</button>
            {role === "manager" ? (
              <button className="btn btn-danger" disabled={busy || variances.length === 0} onClick={() => void post()}>
                {busy ? "Posting…" : `Manager approve & post ${variances.length} adjustment(s)`}</button>
            ) : (
              <span className="muted">Logged in as {user?.displayName} — only the Manager can approve and post adjustments.</span>
            )}
          </div>
          {variances.length > 0 && (
            <p className="muted mt">{variances.length} item(s) differ from system stock. A reason is compulsory for each.</p>
          )}
        </section>
      </div>

      <section className="card mt print-doc" style={{ maxWidth: "none" }}>
        <div className="letterhead">
          <div className="letterhead-name">{COMPANY.name}</div>
          <div className="muted">Physical Stock Count Sheet · {fmtDate(todayISO())}
            {countedBy ? ` · Counted by ${countedBy}` : ""}</div>
        </div>
        <div className="table-wrap"><table>
          <thead><tr>
            <th>Bin</th><th>Store Number</th><th>Item Code</th><th>Item</th><th>Unit</th>
            <th className="no-print">System Qty</th><th>Physical Qty (write / enter)</th>
            <th className="no-print">Difference</th><th className="no-print">Reason (if different)</th>
          </tr></thead>
          <tbody>{items.map((i) => {
            const system = stockOf(db, i.id);
            const raw = physical[i.id] ?? "";
            const phys = raw === "" ? null : Number(raw);
            const diff = phys === null || Number.isNaN(phys) ? null : Math.round((phys - system) * 1000) / 1000;
            return (
              <tr key={i.id} className={diff ? "row-low" : ""}>
                <td>{i.binLocation}</td><td>{i.storeNumber || "-"}</td><td>{i.code}</td><td>{i.name}</td><td>{i.unit}</td>
                <td className="no-print">{system.toLocaleString("en-IN")}</td>
                <td>
                  <span className="no-print">
                    <input type="number" inputMode="decimal" min="0" step="any" value={raw} disabled={role !== "manager"}
                      placeholder={role === "manager" ? "Physical qty" : "Manager entry"}
                      onChange={(e) => setPhysical({ ...physical, [i.id]: e.target.value })} />
                  </span>
                  <span style={{ display: "none" }} className="print-only">{raw}</span>
                </td>
                <td className="no-print">{diff === null ? "—" : diff > 0 ? `+${diff}` : diff}</td>
                <td className="no-print">
                  {diff ? (
                    <input value={reasons[i.id] ?? ""} disabled={role !== "manager"}
                      placeholder="e.g. Short found in count"
                      onChange={(e) => setReasons({ ...reasons, [i.id]: e.target.value })} />
                  ) : <span className="muted">—</span>}
                </td>
              </tr>
            );
          })}</tbody>
        </table></div>
        {items.length === 0 && <p className="muted">No items yet. Import the master data first (Manager → Import).</p>}
        <p className="muted mt">Counted by: ______________________ &nbsp;&nbsp; Manager sign: ______________________</p>
      </section>
    </>
  );
}
