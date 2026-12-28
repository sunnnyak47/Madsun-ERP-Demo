"use client";

/** Branded shell for login / setup / change-password screens. */
export default function AuthShell({
  title, subtitle, children,
}: {
  title: string; subtitle: string; children: React.ReactNode;
}) {
  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand-mark auth-mark" aria-hidden="true">M</div>
        <h1>{title}</h1>
        <p className="sub">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}

export async function postJson(url: string, body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || "Something went wrong. Please try again." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not reach the server. Check the connection and try again." };
  }
}
