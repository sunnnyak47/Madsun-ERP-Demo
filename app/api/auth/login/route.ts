import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import {
  login, SESSION_COOKIE, sessionCookieOptions,
  DEVICE_COOKIE, deviceCookieName, deviceCookieOptions,
} from "@/lib/auth";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function cookieValue(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

export async function POST(req: Request) {
  let body: { username?: string; password?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const deviceCookie = deviceCookieName(body.username || "");
  try {
    const result = await login(body.username || "", body.password || "", ip, {
      userAgent: req.headers.get("user-agent") || "",
      deviceToken: cookieValue(req, deviceCookie) ?? cookieValue(req, DEVICE_COOKIE),
      existingSessionToken: cookieValue(req, SESSION_COOKIE),
    });
    if (!result.ok) {
      const action = result.code?.startsWith("device") ? "device_blocked" : "login_failed";
      await writeAudit(body.username || "unknown", action, "auth",
        `${result.code || "failed"} login from ${ip}`);
      const res = NextResponse.json(
        { error: result.error, code: result.code }, { status: result.status });
      // Pending-device token: approve hote hi isi browser se login hoga.
      if (result.deviceToken)
        res.cookies.set(deviceCookie, result.deviceToken, deviceCookieOptions);
      return res;
    }
    await writeAudit(result.user.username, "login", "auth",
      `Login from ${ip}${result.code === "device_bound" ? " (first device bound)" : ""}`);
    const res = NextResponse.json({ ok: true, user: result.user });
    res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions);
    if (result.deviceToken)
      res.cookies.set(deviceCookie, result.deviceToken, deviceCookieOptions);
    return res;
  } catch (e) {
    void captureError("/api/auth/login: login failed", e);
    return NextResponse.json({ error: "Login failed. Please try again." }, { status: 500 });
  }
}
