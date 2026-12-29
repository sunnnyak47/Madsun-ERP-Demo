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
      `User @${f.username.trim().toLowerCase()} created. This is their password — they can log in and start work right away.`)) {
      setF({ displayName: "", username: "", role: "store_keeper", tempPassword: "" });
    }
  };

  return (
    <>
      <h1>Staff Users</h1>
      <p className="sub">
        Create a login for each staff member. The password set by the Manager
        is the staff member's password — changing it at first login is not compulsory.
        Staff can change it themselves via Change Password.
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
            <Field label="Password (min 8 characters) — this will be the staff password">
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
                        onClick={() => { if (window.confirm(`Reset all devices for @${u.username}? The PC/phone used at next login will be bound.`))
                          void call(`/api/users/${u.id}`, "PATCH", { deviceAction: "reset_devices" },
                            `Devices reset for @${u.username} — next login will bind the new PC.`); }}>
                        Reset devices
                      </button>
                    )}
                  </span>
                  {resetFor === u.id && (
                    <span className="flex mt">
                      <input value={resetPassword} onChange={(e) => setResetPassword(e.target.value)}
                        placeholder="New password (this will be used)" minLength={8} style={{ maxWidth: 240 }} />
                      <button className="btn btn-sm" onClick={async () => {
                        if (await call(`/api/users/${u.id}`, "PATCH", { tempPassword: resetPassword },
                          `Password reset for @${u.username}. They are logged out; the new password is their password, changing it is not required.`))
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
        <h2>Device Lock — staff can log in only from an approved PC/phone</h2>
        <p className="sub">
          The first PC/phone used by Store Keeper and Purchase staff is bound automatically
          (the Manager receives an alert). After that, login from a new device will not work
          even with the correct password — it must first be <b>Approved</b> here.
          If browser cookies are cleared or the PC changes, new-device approval is required.
          Only one login per staff member is active at a time.
        </p>
        <p>
          <label className="flex" style={{ alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={managerLock}
              onChange={async (e) => {
                const enabled = e.target.checked;
                if (enabled && !window.confirm(
                  "Device lock will also apply to the Manager. This PC will be approved, but Manager login from another phone/PC will need approval from another Manager. Continue?")) return;
                await call("/api/users/device-lock", "POST", { enabled },
                  enabled ? "Manager device lock ON — this device is approved." : "Manager device lock OFF — Manager can log in from anywhere.");
              }} />
            <span>Apply device lock to the Manager too (off by default, so the Manager can work from phone/outside)</span>
          </label>
        </p>

        {devices.some((d) => d.status === "pending") && (
          <>
            <h3>Devices pending approval</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Staff</th><th>Device</th><th>IP</th><th>Attempted at</th><th>Action</th></tr></thead>
              <tbody>
                {devices.filter((d) => d.status === "pending").map((d) => (
                  <tr key={d.id}>
                    <td><strong>{d.displayName}</strong> <span className="muted">@{d.username} · {ROLE_LABEL[d.role]}</span></td>
                    <td>{d.label}</td>
                    <td>{d.lastIp || "—"}</td>
                    <td>{fmtDate(d.lastSeenAt)}</td>
                    <td><span className="flex">
                      <button className="btn btn-sm" onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "approve" },
                        `Device approved for @${d.username} — login from there will now work.`)}>Approve</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "reject" },
                        `Device rejected for @${d.username}.`)}>Reject</button>
                    </span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        )}

        <h3>All devices</h3>
        {devices.length === 0
          ? <p className="muted">No device is bound yet. A staff member's PC/phone will appear here at their first login.</p>
          : <div className="table-wrap"><table>
            <thead><tr><th>Staff</th><th>Device</th><th>Status</th><th>First login</th><th>Last login</th><th>IP</th><th>Action</th></tr></thead>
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
                        onClick={() => { if (window.confirm(`Revoke this device for @${d.username}? Login from there will stop immediately.`))
                          void call(`/api/users/devices/${d.id}`, "PATCH", { action: "revoke" },
                            `Device revoked for @${d.username} — session there is closed.`); }}>
                        Revoke</button>
                    )}
                    {(d.status === "rejected" || d.status === "revoked") && (
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => call(`/api/users/devices/${d.id}`, "PATCH", { action: "approve" },
                          `Device approved for @${d.username}.`)}>Approve</button>
                    )}
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table></div>}
        <p className="muted mt">
          If the PC has changed, press <b>Reset devices</b> next to the user
          (in the All users table) — the new PC will be bound at next login.
        </p>
      </section>
    </>
  );
}
