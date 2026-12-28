import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import { getCurrentUser } from "@/lib/auth";
import { dbConfigured, postStockCount, type StockCountEntry } from "@/lib/server-state";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST {entries:[{itemId, physicalQty, reason}], countedBy}
 * Manager approval = Manager-only posting of physical-count variances
 * as ledger adjustment entries.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (user.role !== "manager")
    return NextResponse.json(
      { error: "Only the Manager can approve and post stock-count adjustments." }, { status: 403 });
  if (!dbConfigured())
    return NextResponse.json({ error: "Database not connected." }, { status: 503 });
  let body: { entries?: StockCountEntry[]; countedBy?: string };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!Array.isArray(body.entries) || body.entries.length === 0 || body.entries.length > 2000)
    return NextResponse.json({ error: "Enter the physical count for at least one item." }, { status: 400 });
  try {
    const result = await postStockCount(body.entries, String(body.countedBy || "").trim(), user.username);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, version: result.version, adjusted: result.adjusted });
  } catch (e) {
    void captureError("/api/stock-count: stock count failed", e);
    return NextResponse.json({ error: "Stock-count posting failed. Nothing was saved — try again." }, { status: 500 });
  }
}
