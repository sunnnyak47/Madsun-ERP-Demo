import { NextResponse } from "next/server";
import { captureError } from "@/lib/monitoring";
import readXlsxFile from "read-excel-file/node";
import { getCurrentUser } from "@/lib/auth";
import { confirmImport, dbConfigured, previewImport } from "@/lib/server-state";
import { csvSheetName, parseCSV, type SheetRows } from "@/lib/import";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB — master files are small

/**
 * POST multipart: file (.xlsx template or .csv), mode=preview|confirm,
 * kind=auto|items|suppliers|customers|jobs|opening (CSV sheet choice),
 * overrideOpening=true|false. Manager only.
 * Preview saves nothing; confirm re-validates against locked current data.
 * Formulas are never executed — only cell values are read.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  if (user.role !== "manager")
    return NextResponse.json({ error: "Only the Manager can import master data." }, { status: 403 });
  if (!dbConfigured())
    return NextResponse.json({ error: "Database not connected." }, { status: 503 });

  let form: FormData;
  try { form = await req.formData(); } catch {
    return NextResponse.json({ error: "Upload the Excel/CSV file again." }, { status: 400 });
  }
  const file = form.get("file");
  const mode = String(form.get("mode") || "preview");
  const kind = String(form.get("kind") || "auto");
  const overrideOpening = String(form.get("overrideOpening") || "") === "true";
  if (!(file instanceof File) || file.size === 0)
    return NextResponse.json({ error: "Choose the filled Excel (.xlsx) or CSV file first." }, { status: 400 });
  if (file.size > MAX_BYTES)
    return NextResponse.json({ error: "File is too large (maximum 5 MB). Master data files should be much smaller." }, { status: 413 });
  const name = file.name.toLowerCase();
  const isXlsx = name.endsWith(".xlsx");
  const isCsv = name.endsWith(".csv");
  if (!isXlsx && !isCsv)
    return NextResponse.json({ error: "Only .xlsx (the master template) or .csv files can be imported." }, { status: 400 });
  if (mode !== "preview" && mode !== "confirm")
    return NextResponse.json({ error: "Invalid import mode." }, { status: 400 });

  let sheets: SheetRows;
  try {
    if (isXlsx) {
      const buffer = Buffer.from(await file.arrayBuffer());
      // Basic zip signature check — a renamed non-Excel file is rejected here.
      if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b)
        return NextResponse.json({ error: "This is not a valid .xlsx file." }, { status: 400 });
      const parsed = await readXlsxFile(buffer);
      sheets = {};
      for (const s of parsed) sheets[s.sheet] = s.data as unknown[][];
      if (kind !== "auto") {
        const wanted = csvSheetName(kind, []);
        sheets = sheets[wanted] ? { [wanted]: sheets[wanted] } : {};
        if (!Object.keys(sheets).length)
          return NextResponse.json({ error: `Sheet "${wanted}" was not found in this file. Use the master template without changing sheet names.` }, { status: 400 });
      }
    } else {
      const rows = parseCSV(await file.text());
      if (!rows.length)
        return NextResponse.json({ error: "CSV file is empty." }, { status: 400 });
      sheets = { [csvSheetName(kind, rows)]: rows };
    }
  } catch (e) {
    void captureError("/api/import: import parse failed", e);
    return NextResponse.json(
      { error: "Could not read this file. Use the Store Master Data Template (.xlsx) or a CSV with the same headers." },
      { status: 400 });
  }

  try {
    if (mode === "preview") {
      const plan = await previewImport(sheets, overrideOpening, user.username);
      return NextResponse.json({ ok: true, mode, plan });
    }
    const result = await confirmImport(sheets, overrideOpening, user.username);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, mode, version: result.version, plan: result.plan });
  } catch (e) {
    void captureError("/api/import: import failed", e);
    return NextResponse.json({ error: "Import failed on the server. Nothing was saved — try again." }, { status: 500 });
  }
}
