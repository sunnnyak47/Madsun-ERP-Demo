import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { decideDevice, getCurrentUser } from "@/lib/auth";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Manager only: approve / reject / revoke a staff device. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentUser().catch(() => null);
  if (!actor) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (actor.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can manage devices." }, { status: 403 });
  const { id } = await params;
  let body: { action?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!["approve", "reject", "revoke"].includes(body.action || ""))
    return NextResponse.json({ error: "Unknown device action." }, { status: 400 });
  try {
    const result = await decideDevice(actor, id, body.action as "approve" | "reject" | "revoke");
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(actor.username, `device_${body.action}`, "devices", `Device ${id}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    void captureError("/api/users/devices/[id]: device decision failed", e);
    return NextResponse.json({ error: "Could not update device. Please try again." }, { status: 500 });
  }
}
