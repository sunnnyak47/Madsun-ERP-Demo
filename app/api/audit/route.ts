import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { recentAudit } from "@/lib/server-state";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Audit log — Manager only. */
export async function GET() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (user.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can see the audit log." }, { status: 403 });
  return NextResponse.json({ entries: await recentAudit(200) });
}
