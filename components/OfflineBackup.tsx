"use client";
import { useCallback, useEffect, useState } from "react";

/** desktop/preload.js yeh pul deta hai. Website par nahi hota. */
interface Desktop {
  chooseBackup: () => Promise<string | null>;
  chooseFolder: () => Promise<string | null>;
  showBackups: () => Promise<void>;
  restart: () => Promise<void>;
}
declare global { interface Window { madsun?: Desktop } }

interface Status {
  folder: string; secondFolder: string; secondError: string; secondAt: string;
  files: { name: string; path: string; size: number; at: string }[];
}
const size = (n: number) => n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const kind = (name: string) => name.startsWith("madsun-auto-") ? "Automatic"
  : name.startsWith("madsun-before-restore-") ? "Before a restore" : "Made by you";

async function call(body: unknown) {
  const r = await fetch("/api/desktop/backup", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})) as { error?: string; file?: string };
  if (!r.ok) throw new Error(j.error || "Backup failed.");
  return j;
}

/** Backup file se sab wapas laana; setup page par bhi, jab computer naya ho. */
function useRestore() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const restore = async (path: string | null | undefined) => {
    if (!path) return;
    const text = window.prompt("This puts back everything from the backup: data, staff logins and photos.\nThe data now in this app is replaced.\n\nType RESTORE to continue:");
    if (text !== "RESTORE") return;
    setBusy(true); setErr(null);
    try {
      await call({ action: "restore", path, confirm: "RESTORE" });
      await window.madsun?.restart();
    } catch (e) { setErr(e instanceof Error ? e.message : "Restore failed."); setBusy(false); }
  };
  return { busy, err, restore };
}

export function RestoreFile() {
  const { busy, err, restore } = useRestore();
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(Boolean(window.madsun)), []);
  if (!desktop) return null;
  return (
    <div className="mt">
      <p className="muted">Used this software on another computer? Bring everything from its backup file.</p>
      {err && <div className="alert alert-error">{err}</div>}
      <button type="button" className="btn btn-ghost" disabled={busy}
        onClick={async () => restore(await window.madsun?.chooseBackup())}>
        {busy ? "Restoring… do not close the app" : "Restore from a backup file"}</button>
    </div>
  );
}

export default function OfflineBackup({ onBackup }: { onBackup?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const r = useRestore();
  const load = useCallback(async () => {
    const res = await fetch("/api/desktop/backup");
    if (res.ok) setSt(await res.json() as Status);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (body: unknown, done: string, then?: () => void) => {
    setBusy(true); setErr(null); setMsg(null);
    try { await call(body); setMsg(done); then?.(); await load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Backup failed."); }
    finally { setBusy(false); }
  };
  const off = busy || r.busy;
  const files = st ? (all ? st.files : st.files.slice(0, 5)) : [];
  return (
    <section className="card">
      <h2>Full backup on this computer</h2>
      <p>One file with everything: data, accounts, staff logins and photos. It opens on any computer that has this app.
        Keep the file safe, because it has all your accounts in it.</p>
      {(err || r.err) && <div className="alert alert-error">{err || r.err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}
      <div className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="btn" disabled={off} onClick={() => void run({ action: "now" }, "Full backup saved.", onBackup)}>
          {busy ? "Please wait…" : "Back up now"}</button>
        <button type="button" className="btn btn-ghost" disabled={off} onClick={() => void window.madsun?.showBackups()}>Open backup folder</button>
        <button type="button" className="btn btn-ghost" disabled={off}
          onClick={async () => r.restore(await window.madsun?.chooseBackup())}>
          {r.busy ? "Restoring… do not close the app" : "Restore from a file"}</button>
      </div>
      <h3 className="mt">Second copy</h3>
      {st && (st.secondFolder
        ? <p>Every backup is also copied to <b>{st.secondFolder}</b>.
            {st.secondAt && !st.secondError ? ` Last copied ${new Date(st.secondAt).toLocaleString("en-IN")}.` : ""}</p>
        : <p>If this computer breaks, the backups on it are lost too. Choose a pen drive or second disk.</p>)}
      {st?.secondError && <div className="alert alert-error">{st.secondError}</div>}
      <div className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
        <button type="button" className="btn btn-ghost" disabled={off} onClick={async () => {
          const path = await window.madsun?.chooseFolder();
          if (path) await run({ action: "folder", path }, "Second folder saved. Press Back up now to copy there.");
        }}>{st?.secondFolder ? "Change folder" : "Choose pen drive or folder"}</button>
        {st?.secondFolder && <button type="button" className="btn btn-ghost" disabled={off}
          onClick={() => void run({ action: "folder", path: "" }, "Second copy turned off.")}>Turn off</button>}
      </div>
      {files.length > 0 && <div className="table-wrap mt"><table>
        <thead><tr><th>Time</th><th>Type</th><th>Size</th><th></th></tr></thead>
        <tbody>{files.map((f) => <tr key={f.name}>
          <td>{new Date(f.at).toLocaleString("en-IN")}</td><td>{kind(f.name)}</td><td>{size(f.size)}</td>
          <td><button type="button" className="btn btn-sm btn-ghost" disabled={off} onClick={() => void r.restore(f.path)}>Restore</button></td>
        </tr>)}</tbody></table></div>}
      {st && st.files.length > 5 && <button type="button" className="btn btn-sm btn-ghost mt" onClick={() => setAll(!all)}>
        {all ? "Show less" : `Show all ${st.files.length}`}</button>}
    </section>
  );
}
