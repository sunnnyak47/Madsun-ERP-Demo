import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { dbConfigured, loadState, resetToDemo, saveState, maskForRole, stateVersion } from "@/lib/server-state";
import { getCurrentUser } from "@/lib/auth";
import { jsonStream } from "@/lib/json-stream";
import { NICHE_IDS, type NicheId } from "@/lib/niche-presets";
import type { Patch } from "@/lib/patch";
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
    return jsonStream({ mode: "database", db: maskForRole(db, user.role), version });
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
  let body: { patch?: Patch; version?: number; reset?: boolean; confirm?: string; niche?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.reset === true) {
    if (user.role !== "manager")
      return NextResponse.json({ error: "Only the Manager can reset the demo data." }, { status: 403 });
    if (body.confirm !== "RESET")
      return NextResponse.json({ error: "Type RESET exactly to confirm. This replaces all current data." }, { status: 400 });
    try {
      const done = await resetToDemo(user.username, NICHE_IDS.find((n): n is NicheId => n === body.niche));
      return done.ok ? NextResponse.json({ mode: "database", version: done.version })
        : NextResponse.json({ error: done.error }, { status: done.status });
    } catch (e) {
      void captureError("/api/state: demo reset failed", e);
      return NextResponse.json({ error: "Demo reset failed. Nothing was changed." }, { status: 500 });
    }
  }
  if (!body.patch || typeof body.patch !== "object" || typeof body.version !== "number") {
    return NextResponse.json({ error: "The software was updated. Please reload the page." }, { status: 400 });
  }
  try {
    const result = await saveState(body.patch, body.version, user.role, user.username);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    // Phase 5: new PR / low stock etc. alert immediately (deduped,
    // never blocks or fails the save itself).
    await runAlertCheck({ source: "save", db: result.db }).catch((e) => void captureError("/api/state: alert check after save failed", e));
    return jsonStream({ mode: "database", version: result.version, patch: result.reply });
  } catch (e) {
    void captureError("/api/state: state save failed", e);
    return NextResponse.json(
      { error: "Database save failed. Please try again." },
      { status: 500 }
    );
  }
}
