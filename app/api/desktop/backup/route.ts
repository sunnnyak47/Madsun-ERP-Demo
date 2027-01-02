import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentUser, userCount } from "@/lib/auth";
import { autoBackup, backupStatus, makeBackup, restoreFull, setSecondFolder } from "@/lib/full-backup";
import { captureError } from "@/lib/monitoring";
import { OFFLINE } from "@/lib/offline";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const no = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Desktop app apni roz ki backup khud maangti hai; yeh chaabi har baar nayi banti hai. */
function fromApp(req: Request) {
  const want = Buffer.from(`Bearer ${process.env.CRON_SECRET || ""}`), got = Buffer.from(req.headers.get("authorization") || "");
  return Boolean(process.env.CRON_SECRET) && want.length === got.length && timingSafeEqual(want, got);
}

export async function GET() {
  if (!OFFLINE) return no("Only in the desktop app.", 404);
  const user = await getCurrentUser();
  if (user?.role !== "manager") return no("Only the Manager can see backups.", 403);
  return NextResponse.json(await backupStatus());
}

export async function POST(req: Request) {
  if (!OFFLINE) return no("Only in the desktop app.", 404);
  const body = await req.json().catch(() => ({})) as { action?: string; path?: string; confirm?: string; closing?: boolean };
  try {
    if (body.action === "auto") {
      if (!fromApp(req)) return no("Not allowed.", 401);
      return NextResponse.json({ ok: true, file: await autoBackup(body.closing === true) });
    }
    const user = await getCurrentUser();
    // Naya computer: abhi koi login nahi bana, tab backup se shuru kar sakte hain.
    const fresh = !user && await userCount() === 0;
    if (user?.role !== "manager" && !(fresh && body.action === "restore")) return no("Only the Manager can do this.", 403);
    const actor = user?.username ?? "setup";
    if (body.action === "now") return NextResponse.json({ ok: true, file: await makeBackup("manual", actor) });
    if (body.action === "folder") { await setSecondFolder(body.path || ""); return NextResponse.json({ ok: true }); }
    if (body.action === "restore") {
      if (body.confirm !== "RESTORE") return no("Type RESTORE to confirm.", 400);
      return NextResponse.json({ ok: true, ...await restoreFull(body.path || "", actor, !fresh) });
    }
    return no("Unknown action.", 400);
  } catch (e) {
    void captureError("/api/desktop/backup", e);
    return no(e instanceof Error ? e.message : "Backup failed.", 400);
  }
}
