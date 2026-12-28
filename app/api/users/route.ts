import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { createStaffUser, getCurrentUser, listDevices, listUsers } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { writeAudit } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function requireManager() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return { error: NextResponse.json({ error: "Please log in first." }, { status: 401 }) };
  if (user.role !== "manager")
    return { error: NextResponse.json({ error: "Only the Manager can manage staff users." }, { status: 403 }) };
  return { user };
}

export async function GET() {
  const { error } = await requireManager();
  if (error) return error;
  try {
    const [users, dev] = await Promise.all([listUsers(), listDevices()]);
    return NextResponse.json({ users, devices: dev.devices, managerDeviceLock: dev.managerDeviceLock });
  } catch (e) {
    void captureError("/api/users: list users failed", e);
    return NextResponse.json({ error: "Could not load users." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const { error, user } = await requireManager();
  if (error) return error;
  let body: { username?: string; displayName?: string; role?: Role; tempPassword?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    const result = await createStaffUser(
      body.username || "", body.displayName || "",
      body.role as Role, body.tempPassword || ""
    );
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    await writeAudit(user!.username, "create_user", "users", `Created ${body.username} (${body.role})`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    void captureError("/api/users: create user failed", e);
    return NextResponse.json({ error: "Could not create user. Please try again." }, { status: 500 });
  }
}
