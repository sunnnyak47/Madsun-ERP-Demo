"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import AuthShell, { postJson } from "@/components/AuthShell";
import { Field } from "@/components/ui";
import { useStore } from "@/lib/store";

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user } = useStore();
  const [f, setF] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const result = await postJson("/api/auth/change-password", f);
    setBusy(false);
    if (!result.ok) { setErr(result.error || "Could not change password."); return; }
    router.push("/");
    router.refresh();
  };

  return (
    <AuthShell
      title="Change password"
      subtitle="Changing your password is optional — change it any time. The password given by the Manager will keep working."
    >
      {err && <div className="alert alert-error">{err}</div>}
      <form onSubmit={submit}>
        <div className="form-grid auth-form">
          <Field label="Current password">
            <input type="password" value={f.currentPassword}
              onChange={(e) => setF({ ...f, currentPassword: e.target.value })}
              autoComplete="current-password" autoFocus required />
          </Field>
          <Field label="New password (minimum 8 characters)">
            <input type="password" value={f.newPassword}
              onChange={(e) => setF({ ...f, newPassword: e.target.value })}
              autoComplete="new-password" required minLength={8} />
          </Field>
          <Field label="Confirm new password">
            <input type="password" value={f.confirm}
              onChange={(e) => setF({ ...f, confirm: e.target.value })}
              autoComplete="new-password" required minLength={8} />
          </Field>
        </div>
        <button className="btn auth-btn" disabled={busy}>
          {busy ? "Saving…" : "Save new password"}
        </button>
      </form>
    </AuthShell>
  );
}
