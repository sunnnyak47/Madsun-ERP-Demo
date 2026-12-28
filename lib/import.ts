import { randomUUID } from "crypto";
import type { Category, DB, IssueType } from "./types";
import { todayISO } from "./types";

/**
 * Phase 4 master-data import.
 *
 * Pure planning logic: given the current DB and parsed spreadsheet sheets,
 * produce a row-by-row preview (add / update / skip / error) and the
 * resulting DB with only the valid rows applied. Nothing is saved by this
 * module — lib/server-state.ts validates and persists inside a transaction
 * when the Manager confirms the preview.
 *
 * Opening stock never edits stock directly: it posts ledger entries.
 * Re-importing opening stock for an item that already has an opening
 * balance is blocked unless the Manager explicitly overrides; an override
 * posts an adjustment so the opening balance becomes the imported qty
 * (it can never silently double-count).
 */

export type ImportKind = "items" | "suppliers" | "customers" | "jobs" | "opening";
export type SheetRows = Record<string, unknown[][]>;

export interface ImportRowResult {
  sheet: string;
  row: number; // 1-based spreadsheet row (header is row 1)
  kind: ImportKind;
  action: "add" | "update" | "skip" | "error";
  key: string;
  label: string;
  reason?: string;
}

export interface ImportPlan {
  rows: ImportRowResult[];
  summary: { add: number; update: number; skip: number; error: number };
  /** True when at least one opening-stock row is blocked by an existing opening balance. */
  openingBlocked: boolean;
}

const MAX_ROWS_PER_SHEET = 5000;
const CATEGORIES: Category[] = ["Raw Material", "Bought-Out", "Consumable", "Semi-Finished", "Finished Good"];
const JOB_STATUSES = ["Open", "In Progress", "Completed"] as const;

const norm = (v: unknown) => String(v ?? "").trim();
const normKey = (v: unknown) => norm(v).toLowerCase().replace(/[^a-z0-9]/g, "");
const upper = (v: unknown) => norm(v).toUpperCase();
const isExample = (code: string, name: string) =>
  /^EXAMPLE[-_ ]/i.test(code) || /\(example\)/i.test(name) || /^example\b/i.test(name);

function num(v: unknown): number | null {
  if (v === null || v === undefined || norm(v) === "") return null;
  const n = typeof v === "number" ? v : Number(norm(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || norm(v) === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const t = norm(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t); // DD/MM/YYYY
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "invalid";
}

/** Map header names to column indexes using alias lists. */
function headerMap(headerRow: unknown[], aliases: Record<string, string[]>): Record<string, number> {
  const map: Record<string, number> = {};
  headerRow.forEach((h, i) => {
    const key = normKey(h);
    for (const [field, names] of Object.entries(aliases))
      if (names.some((n) => normKey(n) === key) && map[field] === undefined) map[field] = i;
  });
  return map;
}

const cell = (row: unknown[], map: Record<string, number>, field: string) =>
  map[field] === undefined ? "" : row[map[field]];

function matchEnum<T extends string>(v: unknown, options: readonly T[]): T | null {
  const t = norm(v).toLowerCase();
  return options.find((o) => o.toLowerCase() === t) ?? null;
}

export function planImport(
  current: DB,
  sheets: SheetRows,
  opts: { overrideOpening?: boolean; actor?: string } = {}
): { plan: ImportPlan; next: DB } {
  const next: DB = JSON.parse(JSON.stringify(current));
  const rows: ImportRowResult[] = [];
  const actor = opts.actor || "";
  const push = (r: ImportRowResult) => rows.push(r);

  const sheetFor = (kind: ImportKind): { name: string; data: unknown[][] } | null => {
    const wanted: Record<ImportKind, string[]> = {
      items: ["Item Master", "Items", "Item"],
      suppliers: ["Supplier Master", "Suppliers", "Supplier"],
      customers: ["Customer Master", "Customers", "Customer"],
      jobs: ["Job Master", "Jobs", "Job"],
      opening: ["Opening Stock", "Opening"],
    };
    for (const [name, data] of Object.entries(sheets))
      if (wanted[kind].some((w) => normKey(w) === normKey(name))) return { name, data };
    return null;
  };

  /* ---------------- Items ---------------- */
  const itemSheet = sheetFor("items");
  if (itemSheet) {
    const [header, ...body] = itemSheet.data;
    const map = headerMap(header ?? [], {
      code: ["Item Code", "Code"], name: ["Item Name", "Name"],
      category: ["Category"], unit: ["Unit"], rate: ["Rate (Rs)", "Rate"],
      reorderLevel: ["Reorder Level"], reorderQty: ["Reorder Qty", "Reorder Quantity"],
      moq: ["MOQ", "Minimum Order Quantity"], binLocation: ["Bin Location", "Bin"],
      storeNumber: ["Store Number", "Store No", "Store"],
      deliveryDays: ["Delivery Days"], safetyStock: ["Safety Stock"],
      avgDailyUse: ["Avg Daily Use", "Average Daily Use"], issueType: ["Issue Type"],
    });
    const seen = new Set<string>();
    body.slice(0, MAX_ROWS_PER_SHEET).forEach((row, idx) => {
      const rowNo = idx + 2;
      if (row.every((c) => norm(c) === "")) return;
      const code = norm(cell(row, map, "code"));
      const name = norm(cell(row, map, "name"));
      const base = { sheet: itemSheet.name, row: rowNo, kind: "items" as const, key: code, label: name || code };
      if (isExample(code, name)) return push({ ...base, action: "skip", reason: "Example row" });
      if (!code) return push({ ...base, action: "error", reason: "Item Code is missing" });
      if (!name) return push({ ...base, action: "error", reason: "Item Name is missing" });
      if (seen.has(upper(code))) return push({ ...base, action: "error", reason: `Duplicate item code in file: ${code}` });
      seen.add(upper(code));
      const category = matchEnum(cell(row, map, "category"), CATEGORIES);
      if (!category) return push({ ...base, action: "error", reason: `Bad Category "${norm(cell(row, map, "category"))}" — use: ${CATEGORIES.join(", ")}` });
      const unit = norm(cell(row, map, "unit"));
      if (!unit) return push({ ...base, action: "error", reason: "Unit is missing" });
      const issueRaw = norm(cell(row, map, "issueType"));
      const issueType = (matchEnum(issueRaw, ["Job-wise", "Bulk"] as const) ??
        (issueRaw.toLowerCase() === "jobwise" || issueRaw.toLowerCase() === "job wise" ? "Job-wise" : null)) as IssueType | null;
      if (!issueType) return push({ ...base, action: "error", reason: `Bad Issue Type "${issueRaw}" — use Job-wise or Bulk` });
      const numericFields = ["rate", "reorderLevel", "reorderQty", "moq", "deliveryDays", "safetyStock", "avgDailyUse"] as const;
      const values: Record<string, number> = {};
      for (const f of numericFields) {
        const v = num(cell(row, map, f));
        if (v === null) values[f] = 0;
        else if (Number.isNaN(v) || v < 0)
          return push({ ...base, action: "error", reason: `${f} must be a number of 0 or more (got "${norm(cell(row, map, f))}")` });
        else values[f] = v;
      }
      const storeNumber = norm(cell(row, map, "storeNumber"));
      if (storeNumber.length > 40)
        return push({ ...base, action: "error", reason: "Store Number must be 40 characters or less" });
      const existing = next.items.find((i) => upper(i.code) === upper(code));
      const data = {
        code, name, category, unit, issueType,
        rate: values.rate, reorderLevel: values.reorderLevel, reorderQty: values.reorderQty,
        moq: values.moq, deliveryDays: values.deliveryDays, safetyStock: values.safetyStock,
        avgDailyUse: values.avgDailyUse,
        binLocation: norm(cell(row, map, "binLocation")) || "-",
        ...(map.storeNumber === undefined ? {} : { storeNumber }),
      };
      if (existing) {
        Object.assign(existing, data, { deleted: false });
        push({ ...base, action: "update", reason: "Matched by item code" });
      } else {
        next.items.push({ id: randomUUID().slice(0, 12), storeNumber: "", ...data });
        push({ ...base, action: "add" });
      }
    });
  }

  /* ---------------- Suppliers / Customers ---------------- */
  for (const kind of ["suppliers", "customers"] as const) {
    const sheet = sheetFor(kind);
    if (!sheet) continue;
    const [header, ...body] = sheet.data;
    const map = headerMap(header ?? [], {
      name: ["Name", "Supplier Name", "Customer Name"], gst: ["GST Number", "GST", "GSTIN"],
      address: ["Address"], phone: ["Phone", "Mobile"], email: ["Email"],
    });
    const list = next[kind];
    const seen = new Set<string>();
    body.slice(0, MAX_ROWS_PER_SHEET).forEach((row, idx) => {
      const rowNo = idx + 2;
      if (row.every((c) => norm(c) === "")) return;
      const name = norm(cell(row, map, "name"));
      const gst = upper(cell(row, map, "gst"));
      const base = { sheet: sheet.name, row: rowNo, kind, key: gst || name, label: name };
      if (isExample("", name)) return push({ ...base, action: "skip", reason: "Example row" });
      if (!name) return push({ ...base, action: "error", reason: "Name is missing" });
      const email = norm(cell(row, map, "email"));
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return push({ ...base, action: "error", reason: `Bad email "${email}"` });
      const dedupe = name.toLowerCase() + "|" + gst;
      if (seen.has(dedupe)) return push({ ...base, action: "error", reason: "Duplicate name+GST in file" });
      seen.add(dedupe);
      const existing = list.find((p) =>
        gst ? upper(p.gst) === gst : p.name.toLowerCase() === name.toLowerCase());
      const data = { name, gst, address: norm(cell(row, map, "address")), phone: norm(cell(row, map, "phone")), email };
      if (existing) {
        Object.assign(existing, data, { deleted: false });
        push({ ...base, action: "update", reason: gst ? "Matched by GST" : "Matched by name" });
      } else {
        list.push({ id: randomUUID().slice(0, 12), ...data });
        push({ ...base, action: "add" });
      }
    });
  }

  /* ---------------- Jobs ---------------- */
  const jobSheet = sheetFor("jobs");
  if (jobSheet) {
    const [header, ...body] = jobSheet.data;
    const map = headerMap(header ?? [], {
      code: ["Job Code", "Code"], name: ["Job / Machine Name", "Job Name", "Name"],
      customer: ["Customer"], status: ["Status"],
    });
    const seen = new Set<string>();
    body.slice(0, MAX_ROWS_PER_SHEET).forEach((row, idx) => {
      const rowNo = idx + 2;
      if (row.every((c) => norm(c) === "")) return;
      const code = norm(cell(row, map, "code"));
      const name = norm(cell(row, map, "name"));
      const base = { sheet: jobSheet.name, row: rowNo, kind: "jobs" as const, key: code, label: name || code };
      if (isExample(code, name)) return push({ ...base, action: "skip", reason: "Example row" });
      if (!code) return push({ ...base, action: "error", reason: "Job Code is missing" });
      if (!name) return push({ ...base, action: "error", reason: "Job / Machine Name is missing" });
      if (seen.has(upper(code))) return push({ ...base, action: "error", reason: `Duplicate job code in file: ${code}` });
      seen.add(upper(code));
      const statusRaw = norm(cell(row, map, "status"));
      const status = statusRaw ? matchEnum(statusRaw, JOB_STATUSES) : "Open";
      if (!status) return push({ ...base, action: "error", reason: `Bad Status "${statusRaw}" — use Open, In Progress or Completed` });
      const existing = next.jobs.find((j) => upper(j.code) === upper(code));
      const data = { code, name, customer: norm(cell(row, map, "customer")), status };
      if (existing) {
        Object.assign(existing, data, { deleted: false });
        push({ ...base, action: "update", reason: "Matched by job code" });
      } else {
        next.jobs.push({ id: randomUUID().slice(0, 12), ...data });
        push({ ...base, action: "add" });
      }
    });
  }

  /* ---------------- Opening stock ---------------- */
  let openingBlocked = false;
  const openingSheet = sheetFor("opening");
  if (openingSheet) {
    const [header, ...body] = openingSheet.data;
    const map = headerMap(header ?? [], {
      code: ["Item Code", "Code"], qty: ["Opening Qty", "Opening Quantity", "Qty", "Quantity"],
      unit: ["Unit"], countedBy: ["Counted By"], countDate: ["Count Date", "Date"],
    });
    const seen = new Set<string>();
    body.slice(0, MAX_ROWS_PER_SHEET).forEach((row, idx) => {
      const rowNo = idx + 2;
      if (row.every((c) => norm(c) === "")) return;
      const code = norm(cell(row, map, "code"));
      const base = { sheet: openingSheet.name, row: rowNo, kind: "opening" as const, key: code, label: code };
      if (/^EXAMPLE[-_ ]/i.test(code)) return push({ ...base, action: "skip", reason: "Example row" });
      if (!code) return push({ ...base, action: "error", reason: "Item Code is missing" });
      if (seen.has(upper(code))) return push({ ...base, action: "error", reason: `Duplicate item code in file: ${code}` });
      seen.add(upper(code));
      const item = next.items.find((i) => upper(i.code) === upper(code));
      if (!item) return push({ ...base, action: "error", reason: `Item code ${code} not found — add it in Item Master first` });
      base.label = `${item.name} (${item.code})`;
      const qty = num(cell(row, map, "qty"));
      if (qty === null || Number.isNaN(qty) || qty < 0)
        return push({ ...base, action: "error", reason: `Opening Qty must be a number of 0 or more (got "${norm(cell(row, map, "qty"))}")` });
      const unit = norm(cell(row, map, "unit"));
      if (unit && unit.toLowerCase() !== item.unit.toLowerCase())
        return push({ ...base, action: "error", reason: `Unit mismatch: file says ${unit}, item master says ${item.unit}` });
      const date = parseDate(cell(row, map, "countDate"));
      if (date === "invalid") return push({ ...base, action: "error", reason: "Count Date is not a valid date" });
      const countedBy = norm(cell(row, map, "countedBy"));

      const existingOpening = next.ledger
        .filter((e) => e.itemId === item.id && (e.type === "Opening Stock" || e.type === "Opening Stock Adjustment"))
        .reduce((s, e) => s + e.qtyIn - e.qtyOut, 0);
      const hasOpening = next.ledger.some(
        (e) => e.itemId === item.id && (e.type === "Opening Stock" || e.type === "Opening Stock Adjustment"));

      if (hasOpening && !opts.overrideOpening) {
        openingBlocked = true;
        return push({ ...base, action: "error",
          reason: `Opening stock already exists (${existingOpening} ${item.unit}). Blocked to prevent double-counting — tick Manager override to correct it to ${qty} ${item.unit}.` });
      }
      const diff = hasOpening ? qty - existingOpening : qty;
      next.counters["OPEN"] = (next.counters["OPEN"] || 0) + 1;
      const doc = `OPEN-${String(next.counters["OPEN"]).padStart(3, "0")}`;
      next.ledger.push({
        id: randomUUID().slice(0, 12), date: date || todayISO(), itemId: item.id,
        docNumber: doc,
        type: hasOpening ? "Opening Stock Adjustment" : "Opening Stock",
        qtyIn: diff > 0 ? diff : 0, qtyOut: diff < 0 ? -diff : 0,
        note: hasOpening
          ? `Opening stock corrected by import override: ${existingOpening} → ${qty} ${item.unit}${countedBy ? `, counted by ${countedBy}` : ""}`
          : `Opening balance (import)${countedBy ? `, counted by ${countedBy}` : ""}`,
        createdBy: actor || undefined,
      });
      if (diff !== 0)
        next.movements.push({
          id: randomUUID().slice(0, 12), number: doc, date: date || todayISO(),
          type: "Opening Stock", itemId: item.id, qty: Math.abs(diff),
          receiver: countedBy || undefined,
          reason: hasOpening ? "Opening stock import override" : "Opening stock import",
          refDoc: doc, createdBy: actor || undefined,
        });
      push({ ...base, action: hasOpening ? "update" : "add",
        reason: hasOpening ? `Opening corrected ${existingOpening} → ${qty} ${item.unit} (override)` : `Opening ${qty} ${item.unit}` });
    });
  }

  const summary = { add: 0, update: 0, skip: 0, error: 0 };
  for (const r of rows) summary[r.action]++;
  return { plan: { rows, summary, openingBlocked }, next };
}

/** Minimal safe CSV parser (quotes, commas, CRLF, BOM). No formula execution. */
export function parseCSV(text: string): unknown[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], field = "", inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

/** Which master a single CSV sheet belongs to, from its headers / user choice. */
export function csvSheetName(kindChoice: string, rows: unknown[][]): string {
  const byChoice: Record<string, string> = {
    items: "Item Master", suppliers: "Supplier Master", customers: "Customer Master",
    jobs: "Job Master", opening: "Opening Stock",
  };
  if (byChoice[kindChoice]) return byChoice[kindChoice];
  const headers = (rows[0] ?? []).map((h) => normKey(h));
  if (headers.includes("openingqty") || headers.includes("openingquantity")) return "Opening Stock";
  if (headers.includes("jobcode")) return "Job Master";
  if (headers.includes("itemcode") && headers.includes("category")) return "Item Master";
  if (headers.includes("itemcode")) return "Opening Stock";
  return "Supplier Master"; // name/GST sheet; user can choose Customer in the UI
}
