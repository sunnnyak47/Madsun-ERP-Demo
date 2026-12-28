import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { changeOwnPassword, getCurrentUser } from "@/lib/auth";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user)
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  let body: { currentPassword?: string; newPassword?: string; confirm?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.newPassword !== body.confirm)
    return NextResponse.json({ error: "New password and confirm password do not match." }, { status: 400 });
  try {
    const result = await changeOwnPassword(user, body.currentPassword || "", body.newPassword || "");
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(user.username, "change_password", "auth", "Password changed");
    return NextResponse.json({ ok: true });
  } catch (e) {
    void captureError("/api/auth/change-password: change password failed", e);
    return NextResponse.json({ error: "Could not change password. Please try again." }, { status: 500 });
  }
}
