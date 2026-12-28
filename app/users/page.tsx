"use client";
import { useCallback, useEffect, useState } from "react";
import { Field, Badge } from "@/components/ui";
import { useStore } from "@/lib/store";
import { ROLE_LABEL, type Role } from "@/lib/types";

interface StaffUser {
  id: string; username: string; displayName: string; role: Role;
  active: boolean; mustChangePassword: boolean; createdAt: string;
}
interface StaffDevice {
  id: string; userId: string; username: string; displayName: string; role: Role;
  label: string; status: string; firstIp: string; lastIp: string;
  approvedBy: string; createdAt: string; approvedAt: string | null; lastSeenAt: string;
}
const fmtDate = (iso: string | null) => iso
  ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
  : "—";

/** Manager-only staff account management. API enforces manager role too. */
export default function UsersPage() {
  const { user } = useStore();
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [devices, setDevices] = useState<StaffDevice[]>([]);
  const [managerLock, setManagerLock] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ displayName: "", username: "", role: "store_keeper" as Role, tempPassword: "" });
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/users", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(data.error || "Could not load users."); return; }
    setUsers(data.users || []);
    setDevices(data.devices || []);
    setManagerLock(data.managerDeviceLock === true);
  }, []);

  useEffect(() => { if (user?.role === "manager") void load(); }, [load, user?.role]);

  if (user && user.role !== "manager") {
    return (
      <>
        <h1>Staff Users</h1>
        <div className="alert alert-error">Only the Manager can manage staff users.</div>
      </>
    );
  }

  const call = async (url: string, method: string, body: unknown, ok: string) => {
    setErr(null); setMsg(null);
    const res = await fetch(url, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(data.error || "Something went wrong."); return false; }
    setMsg(ok);
    await load();
    return true;
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await call("/api/users", "POST", f,
      `User @${f.username.trim().toLowerCase()} created. Yehi password unka password hai — login karke seedha kaam shuru kar sakte hain.`)) {
      setF({ displayName: "", username: "", role: "store_keeper", tempPassword: "" });
    }
  };

  return (
    <>
      <h1>Staff Users</h1>
      <p className="sub">
        Create a login for each staff member. Manager jo password set karega
        wahi staff ka password hoga — pehle login par badalna compulsory nahi hai.
        Staff chahe to khud Change Password se badal sakta hai.
        Only the Manager can approve purchase requisitions.
      </p>
      {err && <div className="alert alert-error">{err}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <section className="card">
        <h2>Add staff user</h2>
        <form onSubmit={create}>
          <div className="form-grid">
            <Field label="Name">
              <input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} required placeholder="e.g. Ramesh Kumar" />
            </Field>
            <Field label="Username">
              <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required placeholder="e.g. ramesh" />
            </Field>
            <Field label="Role">
              <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
                <option value="store_keeper">Store Keeper</option>
                <option value="purchase">Purchase</option>
                <option value="manager">Manager</option>
              </select>
            </Field>
            <Field label="Password (min 8 characters) — yehi staff ka password hoga">
              <input value={f.tempPassword} onChange={(e) => setF({ ...f, tempPassword: e.target.value })} required minLength={8} placeholder="Tell this to the staff member" />
            </Field>
          </div>
          <button className="btn">Create user</button>
        </form>
      </section>

      <section className="card mt">
        <h2>All users</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.displayName}</strong>{u.id === user?.id && <span className="muted"> (you)</span>}</td>
                <td>@{u.username}</td>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>
                  {u.active
                    ? <Badge tone="green">Active</Badge>
                    : <Badge tone="red">Deactivated</Badge>}
                </td>
                <td>
                  <span className="flex">
                    {u.id !== user?.id && (
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => call(`/api/users/${u.id}`, "PATCH", { active: !u.active },
                          u.active ? `@${u.username} deactivated and logged out.` : `@${u.username} reactivated.`)}>
                        {u.active ? "Deactivate" : "Reactivate"}
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm"
                      onClick={() => { setResetFor(resetFor === u.id ? null : u.id); setResetPassword(""); }}>
                      Reset password
                    </button>
                    {u.role !== "manager" && (
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => { if (window.confirm(`@${u.username} ki saari devices reset kar dein? Agle login par jo PC/phone hoga wahi bandh jayega.`))
                          void call(`/api/users/${u.id}`, "PATCH", { deviceAction: "reset_devices" },
                            `@${u.username} ki devices reset ho gayi — agla login naya PC bandhega.`); }}>
                        Reset devices
                      </button>
                    )}
                  </span>
                  {resetFor === u.id && (
                    <span className="flex mt">
                      <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)}
                        placeholder="New password (yehi chalega)" minLength={8} style={{ maxWidth: 240 }} />
                      <button className="btn btn-sm" onClick={async () => {
                        if (await call(`/api/users/${u.id}`, "PATCH", { tempPassword: resetPassword },
                          `Password reset for @${u.username}. They are logged out; naya password hi unka password hai, badalna zaroori nahi.`))
                          setResetFor(null);
                      }}>Save</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <section className="card mt">
        <h2>🔒 Device Lock — staff sirf approved PC/phone se login karega</h2>
        <p className="sub">
          Store Keeper aur Purchase staff ka pehla PC/phone apne aap bandh jata hai
          (Manager ko alert milta hai). Uske baad nayi device se sahi password par bhi
          login nahi hoga — pehle yahan se <b>Approve</b> karna hoga.
          Browser cookies clear hon ya PC badle, to nayi device approval lagegi.
          Ek time par staff ka ek hi login chalega.
        </p>
        <p>
          <label className="flex" style={{ alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={managerLock}
              onChange={async (e) => {
                const enabled = e.target.checked;
                if (enabled && !window.confirm(
                  "Manager par bhi device lock lag jayega. Ye PC approve ho jayega, lekin doosre phone/PC se Manager login ke liye doosre Manager ki approval lagegi. Pakka?")) return;
                await call("/api/users/device-lock", "POST", { enabled },
                  enabled ? "Manager device lock ON — ye device approve ho gayi." : "Manager device lock OFF — Manager kahin se bhi login kar sakta hai.");
              }} />
            <span>Manager par bhi device lock lagao (default band hai, taaki Manager phone/bahar se kaam kar sake)</span>
          </label>
        </p>

        {devices.some((d) => d.status === "pending") && (
          <>
            <h3>⏳ Approval pending devices</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Staff</th><th>Device</th><th>IP</th><th>Koshish kab</th><th>Action</th></tr></thead>
              <tbody>
                {devices.filter((d) => d.status === "pending").map((d) => (
                  <tr key={d.id}>
                    <td><strong>{d.displayName}</strong> <span className="muted">@{d.username} · {ROLE_LABEL[d.role]}</span></td>
                    <td>{d.label}</td>
                    <td>{d.lastIp || "—"}</td>
                    <td>{fmtDate(d.lastSeenAt)}</td>
                    <td><span className="flex">
                      <button className="btn btn-sm" onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "approve" },
                        `@${d.username} ki device approve ho gayi — ab wahan se login hoga.`)}>Approve</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "reject" },
                        `@${d.username} ki device reject ho gayi.`)}>Reject</button>
                    </span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        )}

        <h3>Saari devices</h3>
        {devices.length === 0
          ? <p className="muted">Abhi koi device bandhi nahi hai. Staff ke pehle login par unka PC/phone yahan dikhega.</p>
          : <div className="table-wrap"><table>
            <thead><tr><th>Staff</th><th>Device</th><th>Status</th><th>Pehla login</th><th>Aakhri login</th><th>IP</th><th>Action</th></tr></thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.displayName}</strong> <span className="muted">@{d.username}</span></td>
                  <td>{d.label}</td>
                  <td>{d.status === "approved" ? <Badge tone="green">Approved</Badge>
                    : d.status === "pending" ? <Badge tone="amber">Pending</Badge>
                    : <Badge tone="red">{d.status}</Badge>}</td>
                  <td>{fmtDate(d.createdAt)}</td>
                  <td>{fmtDate(d.lastSeenAt)}</td>
                  <td>{d.lastIp || "—"}</td>
                  <td><span className="flex">
                    {d.status === "approved" && (
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => { if (window.confirm(`@${d.username} ki ye device revoke kar dein? Wahan login turant band ho jayega.`))
                          void call(`/api/users/devices/${d.id}`, "PATCH", { action: "revoke" },
                            `@${d.username} ki device revoke ho gayi — wahan session band.`); }}>
                        Revoke</button>
                    )}
                    {(d.status === "rejected" || d.status === "revoked") && (
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "approve" },
                          `@${d.username} ki device approve ho gayi.`)}>Approve</button>
                    )}
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table></div>}
        <p className="muted mt">
          PC badal gaya ho to user ke saamne wala <b>Reset devices</b> dabayein
          (All users table mein) — agle login par naya PC bandh jayega.
        </p>
      </section>
    </>
  );
}
