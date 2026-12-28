import { NextResponse } from "next/server";
import { dbConfigured, healthCheck } from "@/lib/server-state";
import { envInfo } from "@/lib/env";
import { captureError } from "@/lib/monitoring";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/**
 * Safe health check — counts/timestamps only, no business data, no secrets.
 * Includes environment (production/staging), uptime, last backup,
 * last alert run and server-error counts for monitoring.
 */
export async function GET() {
  const base = {
    ...envInfo(),
    uptimeSeconds: Math.round(process.uptime()),
    time: new Date().toISOString(),
  };
  if (!dbConfigured())
    return NextResponse.json({ ok: false, database: "not configured", ...base }, { status: 503 });
  try {
    const health = await healthCheck();
    return NextResponse.json({ ...health, ...base });
  } catch (e) {
    void captureError("/api/health", e);
    return NextResponse.json({ ok: false, database: "error", ...base }, { status: 500 });
  }
}
