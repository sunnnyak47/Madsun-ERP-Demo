import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { dailyBackupSnapshot, dbConfigured } from "@/lib/server-state";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Daily automatic backup — called by Vercel Cron (see vercel.json,
 * 20:30 UTC = 02:00 IST). One snapshot per day, last 14 kept.
 * Protection: if CRON_SECRET is set in Vercel env, Vercel sends it as
 * Authorization: Bearer <secret> and we require it. Without the secret
 * we still require Vercel's cron header/user-agent, and the endpoint can
 * only create that day's snapshot (idempotent) — it reveals no data.
 * Recommended: set CRON_SECRET in Vercel → Settings → Environment Variables.
 */
export async function GET(req: Request) {
  if (!dbConfigured()) return NextResponse.json({ error: "Database not connected." }, { status: 503 });
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const isVercelCron =
    req.headers.get("x-vercel-cron") === "1" ||
    (req.headers.get("user-agent") || "").includes("vercel-cron");
  if (secret) {
    if (auth !== `Bearer ${secret}`)
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  } else if (!isVercelCron) {
    return NextResponse.json({ error: "Unauthorized. This endpoint is for the daily backup cron." }, { status: 401 });
  }
  try {
    const result = await dailyBackupSnapshot();
    return NextResponse.json({ ok: true, created: result.created, snapshotId: result.id });
  } catch (e) {
    void captureError("/api/cron/backup: daily backup failed", e);
    return NextResponse.json({ error: "Daily backup failed." }, { status: 500 });
  }
}
