"use client";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { Badge } from "@/components/ui";
import { downloadWorkbookXLSX } from "@/lib/xlsx";
import { IMPORT_TEMPLATE_FILENAME, importTemplateSheets } from "@/lib/import-template";

interface PlanRow {
  sheet: string; row: number; kind: string;
  action: "add" | "update" | "skip" | "error";
  key: string; label: string; reason?: string;
}
interface Plan {
  rows: PlanRow[];
  summary: { add: number; update: number; skip: number; error: number };
  openingBlocked: boolean;
}

const tone = (a: PlanRow["action"]) =>
  a === "add" ? "green" : a === "update" ? "amber" : a === "error" ? "red" : "grey";

function downloadReport(plan: Plan) {
  const rows = [["Sheet", "Row", "Type", "Action", "Key", "Name", "Reason"],
    ...plan.rows.map((r) => [r.sheet, r.row, r.kind, r.action, r.key, r.label, r.reason ?? ""])];
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "import-report.csv"; a.click(); URL.revokeObjectURL(a.href);
}

/** Manager-only master-data import with preview before anything is saved. */
export default function ImportPage() {
  const { user } = useStore();
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState("auto");
  const [override, setOverride] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  if (user?.role !== "manager")
    return <><h1>Import Master Data</h1><div className="alert alert-error">Only the Manager can import master data.</div></>;

  const send = async (mode: "preview" | "confirm") => {
    if (!file) { setErr("Choose the filled Excel (.xlsx) or CSV file first."); return; }
    setBusy(true); setErr(null); setMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("mode", mode);
      form.append("kind", kind);
      form.append("overrideOpening", String(override));
      const res = await fetch("/api/import", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Import failed.");
      setPlan(data.plan);
      if (mode === "confirm") {
        setDone(true);
        setMsg(`Import complete: ${data.plan.summary.add} added, ${data.plan.summary.update} updated, ` +
          `${data.plan.summary.skip} skipped, ${data.plan.summary.error} errors (not imported).`);
      } else {
        setDone(false);
        setMsg("Preview ready — nothing is saved yet. Check the rows, then confirm the import.");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Import failed.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <h1>Import Master Data — Bring Data from Excel</h1>
      <p className="sub">Manager only. Upload the filled <b>Store Master Data Template (.xlsx)</b> — Items,
        Suppliers, Customers, Jobs and Opening Stock are imported together. A single CSV can also be
        imported; choose its type below. You will see a preview first — nothing is saved until you confirm.</p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <section className="card">
        <h2>Step 1 — Download the template</h2>
        <p className="muted">One Excel file contains 5 sheets — Item Master, Supplier Master,
          Customer Master, Job Master, Opening Stock. Enter your data; the EXAMPLE row
          is skipped automatically on import. Then upload the same file in Step 2.</p>
        <p className="muted">Steel: one Opening Stock row for each heat number. Money to receive or pay goes in
          Opening Balance, and waits in Accounts as a draft until you approve it.</p>
        <button type="button" className="btn"
          onClick={() => downloadWorkbookXLSX(IMPORT_TEMPLATE_FILENAME, importTemplateSheets())}>
          Download Master Data Template (.xlsx)</button>
      </section>

      <section className="card mt">
        <h2>Step 2 — Upload the completed file</h2>
        <div className="form-grid">
          <label className="field"><span>Excel / CSV file</span>
            <input type="file" accept=".xlsx,.csv" disabled={busy}
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPlan(null); setDone(false); }} />
          </label>
          <label className="field"><span>File type (choose for CSV)</span>
            <select value={kind} disabled={busy} onChange={(e) => { setKind(e.target.value); setPlan(null); }}>
              <option value="auto">Auto — full Excel template (all sheets)</option>
              <option value="items">Items only</option>
              <option value="suppliers">Suppliers only</option>
              <option value="customers">Customers only</option>
              <option value="jobs">Jobs only</option>
              <option value="opening">Opening Stock only</option>
            </select>
          </label>
        </div>
        <label className="flex" style={{ alignItems: "flex-start" }}>
          <input type="checkbox" style={{ width: "auto", marginTop: 3 }} checked={override}
            disabled={busy} onChange={(e) => { setOverride(e.target.checked); setPlan(null); }} />
          <span><b>Manager override:</b> correct opening stock where it already exists.
            Without this, opening-stock rows for items that already have an opening balance are
            blocked, so stock can never double-count. With override, the opening balance is
            corrected to the file quantity by an adjustment entry (recorded in the audit log).</span>
        </label>
        <div className="flex mt">
          <button className="btn" disabled={busy || !file} onClick={() => void send("preview")}>
            {busy ? "Checking…" : "1. Preview import"}</button>
          <button className="btn btn-danger" disabled={busy || !file || !plan || done}
            onClick={() => void send("confirm")}>
            2. Confirm import (save)</button>
          {plan && <button className="btn btn-ghost" disabled={busy} onClick={() => downloadReport(plan)}>
            Download import report (CSV)</button>}
          {done && <button className="btn btn-ghost" onClick={() => window.location.reload()}>
            Reload data</button>}
        </div>
        <p className="muted mt">Example rows in the template are skipped automatically. Error rows are
          never imported — fix them in the file and import again. Existing items/suppliers/customers/jobs
          are matched (item code / GST / job code) and updated, not duplicated.</p>
      </section>

      {plan && (
        <section className="card mt">
          <h2>Preview — {plan.summary.add} add · {plan.summary.update} update ·{" "}
            {plan.summary.skip} skip · {plan.summary.error} error</h2>
          {plan.openingBlocked && !override && (
            <div className="alert alert-info">Some opening-stock rows are blocked because opening stock
              already exists. Tick the Manager override above and preview again if you want to correct them.</div>
          )}
          <div className="table-wrap"><table>
            <thead><tr><th>Sheet</th><th>Row</th><th>Action</th><th>Key</th><th>Name</th><th>Reason</th></tr></thead>
            <tbody>{plan.rows.map((r, i) => (
              <tr key={i} className={r.action === "error" ? "row-low" : ""}>
                <td>{r.sheet}</td><td>{r.row}</td>
                <td><Badge tone={tone(r.action)}>{r.action.toUpperCase()}</Badge></td>
                <td>{r.key}</td><td>{r.label}</td><td>{r.reason ?? ""}</td>
              </tr>))}
            </tbody></table></div>
          {plan.rows.length === 0 && <p className="muted">No data rows found in this file.</p>}
        </section>
      )}
    </>
  );
}
