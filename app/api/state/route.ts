import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { dbConfigured, loadState, saveState, maskForRole, stateVersion } from "@/lib/server-state";
import { getCurrentUser } from "@/lib/auth";
import type { DB } from "@/lib/types";
import { runAlertCheck } from "@/lib/alerts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const unauthorized = () =>
  NextResponse.json({ error: "Please log in first." }, { status: 401 });

/** GET: current state. Login required — 401 without a session. */
export async function GET(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return unauthorized();
  if (!dbConfigured()) {
    return NextResponse.json({ mode: "demo" });
  }
  // Cheap refresh probe: client sends its known version; if unchanged we
  // answer with one tiny query instead of shipping the whole state on
  // every module switch / window focus.
  const known = Number(new URL(req.url).searchParams.get("version"));
  if (Number.isFinite(known) && known > 0) {
    try {
      const version = await stateVersion();
      if (version === known)
        return NextResponse.json({ mode: "database", unchanged: true, version });
    } catch { /* fall through to full load */ }
  }
  try {
    const { db, version } = await loadState();
    return NextResponse.json({ mode: "database", db: maskForRole(db, user.role), version });
  } catch (e) {
    void captureError("/api/state: state load failed", e);
    return NextResponse.json(
      { mode: "error", error: "Database connection failed. Check DATABASE_URL." },
      { status: 500 }
    );
  }
}

/**
 * POST: save state with version check + server-side validation.
 * Role and actor come from the server session only — anything the
 * browser sends about its role is ignored.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return unauthorized();
  if (!dbConfigured()) {
    return NextResponse.json({ mode: "demo" });
  }
  let body: { db?: DB; version?: number; reset?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body.db || typeof body.version !== "number") {
    return NextResponse.json({ error: "Missing data or version." }, { status: 400 });
  }
  try {
    const result = await saveState(
      body.db, body.version, user.role, body.reset === true, user.username
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    // Phase 5: new PR / low stock etc. alert immediately (deduped,
    // never blocks or fails the save itself).
    await runAlertCheck({ source: "save", db: result.db }).catch((e) => void captureError("/api/state: alert check after save failed", e));
    return NextResponse.json({ mode: "database", version: result.version, db: maskForRole(result.db, user.role) });
  } catch (e) {
    void captureError("/api/state: state save failed", e);
    return NextResponse.json(
      { error: "Database save failed. Please try again." },
      { status: 500 }
    );
  }
}
