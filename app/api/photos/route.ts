import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { captureError } from "@/lib/monitoring";
import {
  PHOTO_DOC_TYPES, addPhoto, listPhotos, photoCounts, type PhotoDocType,
} from "@/lib/photos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const unauthorized = () =>
  NextResponse.json({ error: "Please log in first." }, { status: 401 });

/** GET ?docType=gate&docId=.. -> photo list; GET ?counts=1 -> badge counts. */
export async function GET(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return unauthorized();
  const url = new URL(req.url);
  try {
    if (url.searchParams.get("counts"))
      return NextResponse.json({ counts: await photoCounts() });
    const docType = url.searchParams.get("docType") || "";
    const docId = url.searchParams.get("docId") || "";
    if (!(PHOTO_DOC_TYPES as readonly string[]).includes(docType) || !docId)
      return NextResponse.json({ error: "docType and docId are required." }, { status: 400 });
    return NextResponse.json({ photos: await listPhotos(docType as PhotoDocType, docId) });
  } catch (e) {
    void captureError("/api/photos: list failed", e);
    return NextResponse.json({ error: "Photo list load nahi hui." }, { status: 500 });
  }
}

/** POST multipart: docType, docId, photo (compressed by the browser). */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return unauthorized();
  try {
    const form = await req.formData();
    const docType = String(form.get("docType") || "");
    const docId = String(form.get("docId") || "");
    const file = form.get("photo");
    if (!(file instanceof File))
      return NextResponse.json({ error: "Photo file nahi mili." }, { status: 400 });
    const buf = Buffer.from(await file.arrayBuffer());
    const result = await addPhoto(user, docType, docId, file.type, buf);
    if (!result.ok)
      return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, photo: result.photo });
  } catch (e) {
    void captureError("/api/photos: upload failed", e);
    return NextResponse.json({ error: "Photo upload fail hua. Dobara try karein." }, { status: 500 });
  }
}
