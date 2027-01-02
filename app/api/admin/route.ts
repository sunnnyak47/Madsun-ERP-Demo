import { NextResponse } from "next/server";
import { captureError, monitoringStats, recentErrors } from "@/lib/monitoring";
import { envInfo } from "@/lib/env";
import { getCurrentUser } from "@/lib/auth";
import { cleanStart, createBackupSnapshot, dbConfigured, factoryLive, restoreSnapshot, setFactoryLive, systemStatus } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function manager() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return { error: NextResponse.json({ error: "Please log in first." }, { status: 401 }) };
  if (user.role !== "manager")
    return { error: NextResponse.json({ error: "Only the Manager can do this." }, { status: 403 }) };
  if (!dbConfigured())
    return { error: NextResponse.json({ error: "Database not connected." }, { status: 503 }) };
  return { user };
}

/** GET: Manager-visible system status (counts, last backup/import, version). */
export async function GET() {
  const { user, error } = await manager();
  if (error || !user) return error;
  try {
    const [status, live, errors, monitoring] = await Promise.all([
      systemStatus(), factoryLive(), recentErrors(50).catch(() => []), monitoringStats()]);
    return NextResponse.json({ ...status, live, ...envInfo(), errors, monitoring });
  } catch (e) {
    void captureError("/api/admin: system status failed", e);
    return NextResponse.json({ error: "Could not read system status." }, { status: 500 });
  }
}

/**
 * POST actions (Manager only):
 *  {action:"backup-now"} — server backup snapshot now
 *  {action:"restore-snapshot", snapshotId, confirm:"RESTORE"}
 *  {action:"clean-start", confirm:"START FRESH", backupDownloaded:true}
 *  {action:"factory-live", live:true, confirm:"REAL FACTORY"} / {live:false, confirm:"DEMO MODE"}
 *  {action:"simulate-error"} — monitoring self-test (test error record)
 */
export async function POST(req: Request) {
  const { user, error } = await manager();
  if (error || !user) return error;
  let body: { action?: string; confirm?: string; backupDownloaded?: boolean; snapshotId?: string; live?: boolean };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.action === "backup-now") {
    try {
      const result = await createBackupSnapshot(user.username, "manual");
      return NextResponse.json(result);
    } catch (e) {
      void captureError("/api/admin: backup snapshot failed", e);
      return NextResponse.json({ error: "Backup snapshot failed. Try again." }, { status: 500 });
    }
  }
  if (body.action === "restore-snapshot") {
    if (body.confirm !== "RESTORE")
      return NextResponse.json({ error: "Type RESTORE exactly to confirm. This replaces all current data." }, { status: 400 });
    if (!body.snapshotId)
      return NextResponse.json({ error: "Select a backup snapshot first." }, { status: 400 });
    try {
      const result = await restoreSnapshot(body.snapshotId, user.username);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ ok: true, version: result.version });
    } catch (e) {
      void captureError("/api/admin: snapshot restore failed", e);
      return NextResponse.json({ error: "Snapshot restore failed. Nothing was changed." }, { status: 500 });
    }
  }
  if (body.action === "factory-live") {
    const word = body.live ? "REAL FACTORY" : "DEMO MODE";
    if (typeof body.live !== "boolean" || body.confirm !== word)
      return NextResponse.json({ error: `Type ${word} exactly to confirm.` }, { status: 400 });
    try {
      await setFactoryLive(body.live, user.username);
      return NextResponse.json({ ok: true, live: body.live });
    } catch (e) {
      void captureError("/api/admin: factory mode change failed", e);
      return NextResponse.json({ error: "Could not change the setting. Try again." }, { status: 500 });
    }
  }
  if (body.action === "simulate-error") {
    // Manager-only monitoring self-test: records a clearly-labelled test
    // error (with fake secret-looking text) so the Manager can verify
    // capture + sanitisation on this page. No real failure occurs.
    await captureError("/api/admin: monitoring self-test",
      new Error("TEST error (monitoring check) password=should-not-appear Bearer abcdefghijklmnopqrstuvwxyz0123456789"),
      user.username);
    return NextResponse.json({ ok: true, errors: await recentErrors(50).catch(() => []) });
  }
  if (body.action !== "clean-start")
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  if (body.backupDownloaded !== true)
    return NextResponse.json(
      { error: "Download a backup first (Backup & Audit page), then start fresh." }, { status: 400 });
  if (body.confirm !== "START FRESH")
    return NextResponse.json(
      { error: "Type START FRESH exactly to confirm. This clears all items, documents and stock." },
      { status: 400 });
  try {
    const result = await cleanStart(user.username);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    void captureError("/api/admin: clean start failed", e);
    return NextResponse.json({ error: "Clean-start failed. Nothing was cleared — try again." }, { status: 500 });
  }
}
