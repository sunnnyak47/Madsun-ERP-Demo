import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import {
  getCurrentUser, setManagerDeviceLock, DEVICE_COOKIE, deviceCookieName, deviceCookieOptions,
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

/** Manager only: device lock for Manager accounts too (default off). */
export async function POST(req: Request) {
  const actor = await getCurrentUser().catch(() => null);
  if (!actor) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (actor.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can change this setting." }, { status: 403 });
  let body: { enabled?: boolean };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (typeof body.enabled !== "boolean")
    return NextResponse.json({ error: "enabled must be true or false." }, { status: 400 });
  try {
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const result = await setManagerDeviceLock(actor, body.enabled, {
      userAgent: req.headers.get("user-agent") || "",
      deviceToken: cookieValue(req, deviceCookieName(actor.username)) ?? cookieValue(req, DEVICE_COOKIE),
      ip,
    });
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(actor.username, "manager_device_lock", "devices",
      `Manager device lock ${body.enabled ? "ON" : "OFF"}`);
    const res = NextResponse.json({ ok: true, managerDeviceLock: body.enabled });
    if (result.deviceToken)
      res.cookies.set(deviceCookieName(actor.username), result.deviceToken, deviceCookieOptions);
    return res;
  } catch (e) {
    void captureError("/api/users/device-lock: toggle failed", e);
    return NextResponse.json({ error: "Could not change setting. Please try again." }, { status: 500 });
  }
}
