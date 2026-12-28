import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { getCurrentUser, resetUserDevices, resetUserPassword, setUserActive } from "@/lib/auth";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Manager only: deactivate/reactivate a user, or reset their password. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUser().catch(() => null);
  if (!actor)
    return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (actor.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can manage staff users." }, { status: 403 });
  const { id } = await params;
  let body: { active?: boolean; tempPassword?: string; deviceAction?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const result = body.deviceAction === "reset_devices"
      ? await resetUserDevices(id)
      : typeof body.active === "boolean"
      ? await setUserActive(actor, id, body.active)
      : body.tempPassword
        ? await resetUserPassword(id, body.tempPassword)
        : { ok: false as const, status: 400, error: "Nothing to update." };
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(actor.username,
      body.deviceAction === "reset_devices" ? "device_reset"
        : typeof body.active === "boolean" ? (body.active ? "reactivate_user" : "deactivate_user") : "reset_password",
      "users", `User ${id}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    void captureError("/api/users/[id]: update user failed", e);
    return NextResponse.json({ error: "Could not update user. Please try again." }, { status: 500 });
  }
}
