import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { captureError } from "@/lib/monitoring";
import { deletePhoto, getPhoto } from "@/lib/photos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: photo bytes — logged-in staff only, never a public URL. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const { id } = await params;
  try {
    const photo = await getPhoto(id);
    if (!photo) return NextResponse.json({ error: "Photo nahi mili." }, { status: 404 });
    return new NextResponse(new Uint8Array(photo.data), {
      headers: {
        "Content-Type": photo.mime,
        "Content-Length": String(photo.data.length),
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    void captureError("/api/photos/[id]: read failed", e);
    return NextResponse.json({ error: "Photo load nahi hui." }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const { id } = await params;
  try {
    const result = await deletePhoto(user, id);
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    void captureError("/api/photos/[id]: delete failed", e);
    return NextResponse.json({ error: "Photo delete fail hua." }, { status: 500 });
  }
}
