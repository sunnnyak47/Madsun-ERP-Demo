"use client";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import OfflineBackup from "@/components/OfflineBackup";

interface AuditEntry { id: string; actor: string; action: string; entity: string; summary: string; createdAt: string; }
interface SystemStatus {
  ok: boolean; database: string; version: number; live?: boolean;
  counts: Record<string, number>;
  users: { total: number; active: number };
  lastBackupExportAt: string | null; lastImportAt: string | null;
  appVersion: string; commit: string | null; environment: string;
  snapshots?: { id: string; createdAt: string; actor: string; source: string; version: number; counts: Record<string, number>; checksum: string }[];
  staging?: boolean; emailSuppressed?: boolean;
  errors?: { id: string; route: string; name: string; message: string; actor: string; count: number; lastSeenAt: string }[];
  monitoring?: { errorsLast24h: number; errorsLastHour: number; lastErrorAt: string | null;
    lastBackupAt: string | null; lastAlertRunAt: string | null; sentryConfigured: boolean };
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN") : "Never yet";

/** Manager-only: system status, backup, restore, clean-start, audit log. */
export default function Admin() {
  const { user, offline } = useStore();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backupDone, setBackupDone] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [modeText, setModeText] = useState("");
  const modeWord = status?.live ? "DEMO MODE" : "REAL FACTORY";

  useEffect(() => {
    fetch("/api/audit").then((r) => r.json()).then((d) => setEntries(d.entries ?? [])).catch(() => undefined);
    fetch("/api/admin").then((r) => r.json()).then((d) => { if (d.ok) setStatus(d); }).catch(() => undefined);
  }, []);

  if (user?.role !== "manager")
    return <><h1>Backup &amp; Audit</h1><div className="alert alert-error">Only the Manager can open this page.</div></>;

  const restore = async (file: File) => {
    const text = prompt(
      "Restore REPLACES all current data with the backup file.\n" +
      "First download a fresh backup of current data.\n\nType RESTORE to continue:");
    if (text !== "RESTORE") { setMsg("Restore cancelled."); return; }
    setBusy(true); setErr(null); setMsg(null);
    try {
      const backup = JSON.parse(await file.text());
      const res = await fetch("/api/backup", {
        method: "POST", headers: { "Content-Type": "application/gzip" },
        body: await new Response(new Blob([JSON.stringify({ confirm: "RESTORE", backup })])
          .stream().pipeThrough(new CompressionStream("gzip"))).blob(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Restore failed.");
      setMsg("Backup restored successfully. Reloading…");
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Restore failed. Check the file.");
    } finally { setBusy(false); }
  };

  const switchMode = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "factory-live", live: !status?.live, confirm: modeText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not change the setting.");
      setMsg("Saved. Reloading…");
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not change the setting.");
    } finally { setBusy(false); }
  };

  const cleanStart = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await fetch("/api/admin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clean-start", confirm: confirmText, backupDownloaded: backupDone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Clean-start failed.");
      setMsg("Clean start done — all demo/business data cleared. Staff logins and audit log are safe. " +
        "Now import the real master data from the Import page. Reloading…");
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Clean-start failed.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <h1>Backup, Restore &amp; Audit Log</h1>
      <p className="sub">Manager only. {offline ? "Keep a copy of the backup" : "Download a backup regularly and keep it"} outside this computer
        {offline ? " (pen drive). A full backup is also made by itself every day, and when you close the app."
          : " (pen drive / Google Drive). An automatic daily backup snapshot is also created every night at 2:00 AM (last 14 are kept)."}</p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      {offline && <OfflineBackup onBackup={() => setBackupDone(true)} />}

      <section className="card mt">
        <h2>System status</h2>
        {status ? (
          <div className="table-wrap"><table><tbody>
            <tr><td>Database</td><td><b>{status.database}</b> (relational tables)</td></tr>
            <tr><td>Records</td><td>{Object.entries(status.counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}</td></tr>
            <tr><td>Staff users</td><td>{status.users.active} active / {status.users.total} total</td></tr>
            <tr><td>Last backup download</td><td>{when(status.lastBackupExportAt)}</td></tr>
            <tr><td>Last master import</td><td>{when(status.lastImportAt)}</td></tr>
            <tr><td>App version</td><td>{status.appVersion}{status.commit ? ` · commit ${status.commit}` : ""} · {status.environment}{status.staging ? " (STAGING/TEST — not live)" : ""}</td></tr>
            <tr><td>Alert email</td><td>{offline ? "Off — this app works without internet" : status.emailSuppressed ? "Off on staging (logged only)" : "Production — email can be sent (if configured)"}</td></tr>
            <tr><td>Server errors</td><td>{status.monitoring ? `last 24h: ${status.monitoring.errorsLast24h} · last 1h: ${status.monitoring.errorsLastHour} · last: ${when(status.monitoring.lastErrorAt)}` : "-"}</td></tr>
            <tr><td>Last automatic backup</td><td>{when(status.monitoring?.lastBackupAt ?? null)}</td></tr>
            <tr><td>Last alert run</td><td>{when(status.monitoring?.lastAlertRunAt ?? null)}</td></tr>
            {!offline && <tr><td>Sentry (optional)</td><td>{status.monitoring?.sentryConfigured ? "Connected (SENTRY_DSN set)" : "Not set — built-in monitoring is active"}</td></tr>}
          </tbody></table></div>
        ) : <p className="muted">Loading system status…</p>}
      </section>

      {/* Desktop app mein upar wala poora backup hi kaafi hai; do tareeke uljhaate hain. */}
      {!offline && <section className="card mt">
        <h2>Backup</h2>
        <p>Full data backup (items, stock ledger, documents — everything) as one JSON file.</p>
        <span className="flex"><a className="btn" href="/api/backup" onClick={() => setBackupDone(true)}>Download backup</a>
        <button className="btn btn-ghost" disabled={busy} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "backup-now" }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Backup failed.");
            setMsg(`Server backup snapshot created (checksum ${String(data.checksum).slice(0, 12)}). Reloading…`);
            setTimeout(() => window.location.reload(), 900);
          } catch (e) { setErr(e instanceof Error ? e.message : "Backup failed."); }
          finally { setBusy(false); }
        }}>Backup now (server snapshot)</button></span>
        <h2 className="mt">Automatic daily backups (last 14)</h2>
        <p className="muted">{offline ? "An automatic snapshot is created once a day when the app is open." : "An automatic snapshot is created every night at 2:00 AM IST."} You can restore from any snapshot —
          a safety snapshot of current data is created automatically before restoring.</p>
        {status?.snapshots?.length ? <div className="table-wrap"><table>
          <thead><tr><th>Time</th><th>Source</th><th>By</th><th>Records</th><th>Checksum</th><th></th></tr></thead>
          <tbody>{status.snapshots.map((s) => <tr key={s.id}>
            <td>{new Date(s.createdAt).toLocaleString("en-IN")}</td><td>{s.source}</td><td>{s.actor}</td>
            <td>{Object.entries(s.counts).map(([k, v]) => `${k}: ${v}`).join(" · ")}</td>
            <td>{s.checksum.slice(0, 12)}</td>
            <td><button className="btn btn-sm btn-ghost" disabled={busy} onClick={async () => {
              const text = prompt("Restore REPLACES all current data with this snapshot.\nType RESTORE to continue:");
              if (text !== "RESTORE") { setMsg("Restore cancelled."); return; }
              setBusy(true); setErr(null);
              try {
                const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "restore-snapshot", snapshotId: s.id, confirm: "RESTORE" }) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data.error || "Restore failed.");
                setMsg("Snapshot restored. Reloading…"); setTimeout(() => window.location.reload(), 900);
              } catch (e) { setErr(e instanceof Error ? e.message : "Restore failed."); }
              finally { setBusy(false); }
            }}>Restore</button></td></tr>)}</tbody></table></div>
        : <p className="muted">No server snapshot yet — press “Backup now”; after that, one is created automatically every day.</p>}
        <h2 className="mt">Restore from backup</h2>
        <p className="muted">Use only if data is damaged. Restore replaces all current data and is recorded in the audit log.</p>
        <input type="file" accept="application/json,.json" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ""; }} />
        {busy && <p className="muted">Working… do not close this page.</p>}
      </section>}

      {status && <section className="card mt">
        <h2>{status.live ? "Real factory: demo reset is locked" : "Demo software"}</h2>
        <p>{status.live
          ? "The Reset demo button is removed and the server refuses a reset. Go back to demo only if this software is not used for real work."
          : "Reset demo can replace all data. Before real work starts, lock it here. Clean start below also locks it."}</p>
        <div className="form-grid">
          <label className="field"><span>{`Type ${modeWord} to confirm`}</span>
            <input value={modeText} disabled={busy} placeholder={modeWord} onChange={(e) => setModeText(e.target.value)} /></label>
        </div>
        <button className={status.live ? "btn btn-ghost" : "btn"} disabled={busy || modeText !== modeWord} onClick={() => void switchMode()}>
          {status.live ? "Go back to demo" : "Lock as real factory"}</button>
      </section>}

      <section className="card mt">
        <h2>Clean start — clear demo data (customer handover)</h2>
        <p>Clears <b>all</b> items, suppliers, customers, jobs, documents, stock ledger, serials and
          challans, and resets document numbers to start from 001. <b>Staff logins and the audit log
          stay safe.</b> Use this once, after practice with demo data and before importing real factory data.</p>
        <ol>
          <li>{offline ? <>First press <b>Back up now</b> above.{backupDone ? " Backup saved." : ""}</>
            : <>First <b>download the backup</b> above and keep the file safe.{backupDone ? " Backup download started." : ""}</>}</li>
          <li>Then type <b>START FRESH</b> below and press the button.</li>
        </ol>
        <div className="form-grid">
          <label className="field"><span>Type START FRESH to confirm</span>
            <input value={confirmText} disabled={!backupDone || busy}
              placeholder={backupDone ? "START FRESH" : offline ? "Back up first" : "Download backup first"}
              onChange={(e) => setConfirmText(e.target.value)} /></label>
        </div>
        <button className="btn btn-danger" disabled={busy || !backupDone || confirmText !== "START FRESH"}
          onClick={() => void cleanStart()}>
          Clear all data &amp; start fresh</button>
      </section>

      <section className="card mt">
        <h2>Recent server errors (monitoring)</h2>
        <p className="muted">Server errors inside the software are recorded here — values such as passwords/tokens
          are hidden automatically. If 5 or more errors occur within an hour, the Manager also
          receives an alert. If the same error keeps appearing, inform the developer.</p>
        <button className="btn btn-ghost" disabled={busy} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "simulate-error" }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Test failed.");
            setStatus((st) => st ? { ...st, errors: data.errors } : st);
            setMsg("Test error recorded — it should appear in the list below, with the secret part hidden.");
          } catch (e) { setErr(e instanceof Error ? e.message : "Test failed."); }
          finally { setBusy(false); }
        }}>Send monitoring test error</button>
        {status?.errors?.length ? <div className="table-wrap mt"><table>
          <thead><tr><th>Last seen</th><th>Where</th><th>Error</th><th>Count</th><th>User</th></tr></thead>
          <tbody>{status.errors.map((e) => (
            <tr key={e.id}><td>{new Date(e.lastSeenAt).toLocaleString("en-IN")}</td>
              <td>{e.route}</td><td>{e.name}: {e.message}</td><td>{e.count}</td><td>{e.actor || "-"}</td></tr>))}
          </tbody></table></div>
        : <p className="muted mt">No server error has been recorded yet.</p>}
      </section>

      <section className="card mt">
        <h2>Audit log (latest {entries.length})</h2>
        <p className="muted">Who did what, and when — saves, approvals, imports, exports, restores and logins.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>{entries.map((e) => (
            <tr key={e.id}><td>{new Date(e.createdAt).toLocaleString("en-IN")}</td>
              <td>{e.actor}</td><td>{e.action}</td><td>{e.summary}</td></tr>))}
          </tbody></table></div>
      </section>
    </>
  );
}
