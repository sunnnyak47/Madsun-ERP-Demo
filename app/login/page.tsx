"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import AuthShell, { postJson } from "@/components/AuthShell";
import { Field } from "@/components/ui";
import { COMPANY } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const result = await postJson("/api/auth/login", { username, password });
    setBusy(false);
    if (!result.ok) { setErr(result.error || "Login failed."); return; }
    router.push("/");
    router.refresh();
  };

  return (
    <AuthShell title={COMPANY.name} subtitle="Factory ERP Demo — staff login">
      {err && <div className="alert alert-error">{err}</div>}
      <form onSubmit={submit}>
        <div className="form-grid auth-form">
          <Field label="Username">
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="username" autoFocus required placeholder="e.g. sunny" />
          </Field>
          <Field label="Password">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" required />
          </Field>
        </div>
        <button className="btn auth-btn" disabled={busy}>{busy ? "Logging in…" : "Login"}</button>
      </form>
      <p className="muted mt">Forgot your password? Ask the Manager to reset it from Staff Users.</p>
    </AuthShell>
  );
}
