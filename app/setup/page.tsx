"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import AuthShell, { postJson } from "@/components/AuthShell";
import { Field } from "@/components/ui";
import { COMPANY } from "@/lib/types";
import { RestoreFile } from "@/components/OfflineBackup";

/**
 * First-run setup. Shown only while zero staff accounts exist.
 * Sunny creates the first Manager account here — there is no
 * default username or password anywhere in the system.
 */
export default function SetupPage() {
  const router = useRouter();
  const [f, setF] = useState({ displayName: "", username: "", password: "", confirm: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const result = await postJson("/api/auth/setup", f);
    setBusy(false);
    if (!result.ok) { setErr(result.error || "Setup failed."); return; }
    router.push("/");
    router.refresh();
  };

  return (
    <AuthShell
      title={COMPANY.name}
      subtitle="First-time setup — create the Manager account. This page closes permanently after setup."
    >
      {err && <div className="alert alert-error">{err}</div>}
      <form onSubmit={submit}>
        <div className="form-grid auth-form">
          <Field label="Your name">
            <input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })}
              autoComplete="name" autoFocus required placeholder="e.g. Sunny Thakur" />
          </Field>
          <Field label="Username (for login)">
            <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })}
              autoComplete="username" required placeholder="e.g. sunny" />
          </Field>
          <Field label="Password (minimum 8 characters)">
            <input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })}
              autoComplete="new-password" required minLength={8} />
          </Field>
          <Field label="Confirm password">
            <input type="password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })}
              autoComplete="new-password" required minLength={8} />
          </Field>
        </div>
        <button className="btn auth-btn" disabled={busy}>
          {busy ? "Creating account…" : "Create Manager account & enter"}
        </button>
      </form>
      <RestoreFile />
      <p className="muted mt">
        Remember this password — it is stored safely (hashed) and cannot be
        shown again. After login, create staff accounts from <strong>Staff Users</strong>.
      </p>
    </AuthShell>
  );
}
