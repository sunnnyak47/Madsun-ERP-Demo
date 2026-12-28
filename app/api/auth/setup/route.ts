import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { createFirstManager, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** First-run setup: creates the first Manager. Closed after that. */
export async function POST(req: Request) {
  let body: { username?: string; displayName?: string; password?: string; confirm?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.password !== body.confirm)
    return NextResponse.json({ error: "Password and confirm password do not match." }, { status: 400 });
  try {
    const result = await createFirstManager(body.username || "", body.displayName || "", body.password || "");
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(result.user.username, "setup_manager", "auth", "First Manager account created");
    const res = NextResponse.json({ ok: true, user: result.user });
    res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions);
    return res;
  } catch (e) {
    void captureError("/api/auth/setup: setup failed", e);
    return NextResponse.json({ error: "Setup failed. Please try again." }, { status: 500 });
  }
}
