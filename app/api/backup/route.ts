import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { dbConfigured, exportBackup, restoreBackup } from "@/lib/server-state";
import type { DB } from "@/lib/types";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: download full JSON backup. Manager only. */
export async function GET() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (user.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can export a backup." }, { status: 403 });
  if (!dbConfigured()) return NextResponse.json({ error: "Database not connected." }, { status: 503 });
  const backup = await exportBackup(user.username);
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="madsun-factory-erp-backup-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}

/** POST: restore a backup file. Manager only + explicit confirmation. */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (user.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can restore a backup." }, { status: 403 });
  let body: { confirm?: string; backup?: { db?: DB } };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid backup file." }, { status: 400 });
  }
  if (body.confirm !== "RESTORE")
    return NextResponse.json({ error: "Type RESTORE to confirm. Restore replaces all current data." }, { status: 400 });
  if (!body.backup?.db)
    return NextResponse.json({ error: "Backup file has no data. Use a file downloaded from this software." }, { status: 400 });
  const result = await restoreBackup(body.backup.db, user.username);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, version: result.version, db: result.db });
}
