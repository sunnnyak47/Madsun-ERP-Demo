import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { captureError } from "@/lib/monitoring";
import { emailPoToSupplier, listPoSent, whatsappPoLink } from "@/lib/po-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: sent log for this PO. POST {channel:'email'|'whatsapp', to}. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const { id } = await params;
  try {
    return NextResponse.json({ log: await listPoSent(id) });
  } catch (e) {
    void captureError("/api/po/send: log failed", e);
    return NextResponse.json({ error: "Sent log load nahi hua." }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const { id } = await params;
  let body: { channel?: string; to?: string };
  try { body = await req.json(); }
  catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  try {
    const result = body.channel === "whatsapp"
      ? await whatsappPoLink(user, id, body.to || "")
      : body.channel === "email"
        ? await emailPoToSupplier(user, id, body.to || "")
        : { ok: false as const, status: 400, message: "Channel email ya whatsapp chunein." };
    if (!result.ok)
      return NextResponse.json({ error: result.message }, { status: result.status });
    return NextResponse.json({ ok: true, message: result.message, link: result.link });
  } catch (e) {
    void captureError("/api/po/send: send failed", e);
    return NextResponse.json({ error: "PO bhejna fail hua. PDF download karke bhej dein." }, { status: 500 });
  }
}
