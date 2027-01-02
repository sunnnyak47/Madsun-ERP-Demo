"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { ROLE_LABEL, type Role } from "@/lib/types";

type AlertType = "low_stock" | "pr_approval" | "po_overdue" | "challan" | "accounts_followup" | "daily_digest" | "rate_hike" | "dead_stock";
const LABELS: Record<AlertType, string> = {
  low_stock: "Low stock / out of stock (Manager + Purchase)",
  pr_approval: "PR approval pending (Manager)",
  po_overdue: "PO delivery overdue (Purchase + Manager)",
  challan: "Returnable challan due / overdue (Store Keeper + Manager)",
  accounts_followup: "Accounts follow-up — GRN bill / dispatch invoice (Purchase + Manager)",
  daily_digest: "Daily morning digest 8:00 AM IST (all roles)",
  rate_hike: "Supplier rate increase (Manager + Purchase)",
  dead_stock: "Idle money — dead stock 90+ days (Manager)",
};
interface Settings { enabled: Record<AlertType, boolean>; recipients: Record<Role, string[]>; }
interface Notif { id: string; type: string; title: string; body: string; link: string; createdAt: string; read: boolean; }
interface LogRow { id: string; type: string; subject: string; recipients: string[]; status: string; error: string; attempts: number; createdAt: string; }

export default function Alerts() {
  const { user, offline } = useStore();
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [emailInfo, setEmailInfo] = useState<{ configured: boolean; provider: string; from: string } | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [emailsText, setEmailsText] = useState<Record<Role, string>>({ manager: "", purchase: "", store_keeper: "" });
  const [testEmail, setTestEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isManager = user?.role === "manager";

  const load = useCallback(async () => {
    const n = await fetch("/api/alerts/notifications").then((r) => r.json()).catch(() => ({}));
    setNotifs(n.notifications ?? []);
    if (isManager) {
      const s = await fetch("/api/alerts/settings").then((r) => r.json()).catch(() => ({}));
      if (s.settings) {
        setSettings(s.settings); setEmailInfo(s.email);
        setEmailsText({
          manager: s.settings.recipients.manager.join(", "),
          purchase: s.settings.recipients.purchase.join(", "),
          store_keeper: s.settings.recipients.store_keeper.join(", "),
        });
      }
      const l = await fetch("/api/alerts/log").then((r) => r.json()).catch(() => ({}));
      setLog(l.log ?? []);
    }
  }, [isManager]);
  useEffect(() => { void load(); }, [load]);

  const call = async (url: string, body?: unknown, method = "POST") => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const res = await fetch(url, {
        method, headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || data.message || "Request failed.");
      return data;
    } finally { setBusy(false); }
  };

  const markRead = async (id?: string) => {
    await call("/api/alerts/notifications", id ? { id } : {}).catch(() => undefined);
    await load();
  };

  const saveSettings = async () => {
    if (!settings) return;
    try {
      const recipients = Object.fromEntries(
        (Object.keys(emailsText) as Role[]).map((r) => [
          r, emailsText[r].split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean),
        ])) as Record<Role, string[]>;
      await call("/api/alerts/settings", { enabled: settings.enabled, recipients }, "PUT");
      setMsg("Alert settings saved.");
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Save failed."); }
  };

  return (
    <>
      <h1>Alerts &amp; Notifications</h1>
      <p className="sub">Low stock, pending approvals, overdue challans/POs — all alerts appear here.
        If email is configured, the same alerts are also sent by email.</p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <section className="card">
        <h2>Mere alerts {notifs.some((n) => !n.read) && `(${notifs.filter((n) => !n.read).length} new)`}</h2>
        {notifs.length === 0
          ? <p className="muted">No alerts yet. The system checks every hour, and the daily digest arrives at 8:00 AM.</p>
          : <>
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void markRead()}>Mark all as read</button>
              <div className="table-wrap mt"><table>
                <thead><tr><th>Time</th><th>Alert</th><th>Detail</th><th></th></tr></thead>
                <tbody>{notifs.map((n) => (
                  <tr key={n.id} className={n.read ? "" : "row-low"}>
                    <td>{new Date(n.createdAt).toLocaleString("en-IN")}</td>
                    <td><b>{n.title}</b>{!n.read && <span className="badge badge-red"> NEW</span>}</td>
                    <td>{n.body}</td>
                    <td><span className="flex">
                      <Link href={n.link} className="btn btn-sm btn-ghost">Open</Link>
                      {!n.read && <button className="btn btn-sm btn-ghost" disabled={busy}
                        onClick={() => void markRead(n.id)}>Read</button>}
                    </span></td>
                  </tr>))}</tbody>
              </table></div>
            </>}
      </section>

      {isManager && settings && (
        <>
          <section className="card mt">
            <h2>Alert settings (Manager only)</h2>
            <p className="muted">
              Email status: <b>{emailInfo?.configured
                ? `Configured (${emailInfo.provider}, from ${emailInfo.from})`
                : offline ? "Off. This app works without internet, so alerts appear only inside the software."
                : "Not configured — alerts will appear only inside the software. To enable email, set RESEND_API_KEY + EMAIL_FROM or SMTP_HOST/SMTP_USER/SMTP_PASS + EMAIL_FROM in Vercel env and redeploy."}</b>
            </p>
            {(Object.keys(LABELS) as AlertType[]).map((t) => (
              <label key={t} className="flex" style={{ padding: "6px 0" }}>
                <input type="checkbox" style={{ width: "auto" }} checked={settings.enabled[t]}
                  onChange={(e) => setSettings({ ...settings, enabled: { ...settings.enabled, [t]: e.target.checked } })} />
                <span>{LABELS[t]}</span>
              </label>
            ))}
            <div className="form-grid mt">
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                <label key={r} className="field">
                  <span>{ROLE_LABEL[r]} email(s) — separate with commas</span>
                  <input value={emailsText[r]} placeholder="name@company.com"
                    onChange={(e) => setEmailsText({ ...emailsText, [r]: e.target.value })} />
                </label>
              ))}
            </div>
            <span className="flex">
              <button className="btn" disabled={busy} onClick={() => void saveSettings()}>Save settings</button>
              <button className="btn btn-ghost" disabled={busy} onClick={async () => {
                try {
                  const d = await call("/api/alerts/run", {});
                  setMsg(`Alert check complete: ${d.newAlerts} new alerts, ${d.emailsSent} email sent, ${d.notConfigured} email not-configured, ${d.suppressed ?? 0} staging-suppressed, ${d.emailsFailed} failed.`);
                  await load();
                } catch (e) { setErr(e instanceof Error ? e.message : "Check failed."); }
              }}>Run alert check now</button>
              <button className="btn btn-ghost" disabled={busy} onClick={async () => {
                try {
                  const d = await call("/api/alerts/run", { digest: true });
                  setMsg(`Daily digest check complete: ${d.newAlerts} new alerts.`);
                  await load();
                } catch (e) { setErr(e instanceof Error ? e.message : "Digest failed."); }
              }}>Send daily digest now</button>
            </span>
            <div className="form-grid mt">
              <label className="field"><span>Test email (leave blank to send to Manager emails)</span>
                <input value={testEmail} placeholder="test@company.com"
                  onChange={(e) => setTestEmail(e.target.value)} /></label>
            </div>
            <button className="btn btn-ghost" disabled={busy} onClick={async () => {
              try {
                const d = await call("/api/alerts/test", testEmail ? { email: testEmail } : {});
                setMsg(d.message); await load();
              } catch (e) { setErr(e instanceof Error ? e.message : "Test email failed."); }
            }}>Send test email</button>
          </section>

          <section className="card mt">
            <h2>Email alert log (latest {log.length})</h2>
            {log.length === 0
              ? <p className="muted">No email alert records yet.</p>
              : <div className="table-wrap"><table>
                  <thead><tr><th>Time</th><th>Type</th><th>Subject</th><th>Recipients</th><th>Status</th></tr></thead>
                  <tbody>{log.map((l) => (
                    <tr key={l.id}>
                      <td>{new Date(l.createdAt).toLocaleString("en-IN")}</td>
                      <td>{l.type}</td><td>{l.subject}</td>
                      <td>{l.recipients.join(", ") || "—"}</td>
                      <td><span className={`badge ${l.status === "sent" ? "badge-green" : l.status === "failed" ? "badge-red" : "badge-amber"}`}>
                        {l.status}</span>{l.error && <div className="muted">{l.error}</div>}</td>
                    </tr>))}</tbody>
                </table></div>}
          </section>
        </>
      )}
    </>
  );
}
