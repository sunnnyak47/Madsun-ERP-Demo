import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { captureError } from "@/lib/monitoring";
import { downloadPoPdf } from "@/lib/po-send";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: PO PDF download (Purchase/Manager — rates are in the PDF). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const { id } = await params;
  try {
    const result = await downloadPoPdf(user, id);
    if (!result.ok)
      return NextResponse.json({ error: result.message }, { status: result.status });
    return new NextResponse(new Uint8Array(result.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Content-Length": String(result.pdf.length),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    void captureError("/api/po/pdf: failed", e);
    return NextResponse.json({ error: "PDF nahi bani." }, { status: 500 });
  }
}
