import { randomUUID } from "crypto";
import { getPool } from "./db";
import { emailConfig, sendEmail, validEmail } from "./alerts";
import { loadState, writeAudit } from "./server-state";
import type { AuthUser, DB, PurchaseOrder } from "./types";
import { COMPANY, fmtDate } from "./types";
import { firmForDoc } from "./firms";
import { amountInWords } from "./amount-words";

/**
 * Send PO to supplier in one click.
 * - Email: PO PDF attached, via the same env-configured sender as
 *   alerts (Resend / SMTP). Not configured = honest message + PDF
 *   download fallback, never a fake "sent".
 * - WhatsApp: wa.me link with prefilled PO summary. WhatsApp links
 *   cannot attach a PDF automatically — staff downloads the PDF and
 *   attaches it in the chat (message text says so). Honest by design.
 * Every send/share/download is recorded in boss_po_sent_log + audit.
 */

let schemaReady: Promise<void> | null = null;
export async function ensurePoSentTable() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_po_sent_log (
        id TEXT PRIMARY KEY,
        po_id TEXT NOT NULL,
        po_number TEXT NOT NULL DEFAULT '',
        channel TEXT NOT NULL CHECK (channel IN ('email','whatsapp','pdf_download')),
        recipient TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN
          ('sent','failed','not-configured','suppressed-staging','link_opened','downloaded')),
        error TEXT NOT NULL DEFAULT '',
        sent_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_boss_po_sent ON boss_po_sent_log(po_id, created_at DESC);`);
    })().catch((e) => { schemaReady = null; throw e; });
  }
  await schemaReady;
}

export interface PoSentRow {
  id: string; poId: string; poNumber: string; channel: string;
  recipient: string; status: string; error: string; sentBy: string; createdAt: string;
}
export async function listPoSent(poId?: string): Promise<PoSentRow[]> {
  await ensurePoSentTable();
  const res = poId
    ? await getPool().query(
        "SELECT * FROM boss_po_sent_log WHERE po_id=$1 ORDER BY created_at DESC LIMIT 50", [poId])
    : await getPool().query(
        "SELECT * FROM boss_po_sent_log ORDER BY created_at DESC LIMIT 200");
  return res.rows.map((r) => ({
    id: String(r.id), poId: String(r.po_id), poNumber: String(r.po_number),
    channel: String(r.channel), recipient: String(r.recipient),
    status: String(r.status), error: String(r.error), sentBy: String(r.sent_by),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

async function logSent(
  po: PurchaseOrder, channel: string, recipient: string,
  status: string, error: string, user: AuthUser
) {
  await ensurePoSentTable();
  await getPool().query(
    `INSERT INTO boss_po_sent_log (id, po_id, po_number, channel, recipient, status, error, sent_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [randomUUID(), po.id, po.number, channel, recipient, status, error, user.username]);
  await writeAudit(user.username, "po_send", "purchase_order",
    `${po.number} ${channel} -> ${recipient || "-"}: ${status}${error ? " (" + error.slice(0, 120) + ")" : ""}`);
}

/* ---------------- PO PDF (free, local, no paid API) ---------------- */

const pdfEsc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")
   .replace(/[^\x20-\x7E]/g, "?");
const rs = (n: number) =>
  "Rs. " + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

/** One-page A4 PO PDF matching the Tally-style print format: centred
 *  title, boxed party blocks, meta grid, item table, total, notes,
 *  amount in words, PAN, signatory, printed-by footer. Hand-built PDF
 *  with box/line drawing — no dependency, no cost. */
export function buildPoPdf(db: DB, po: PurchaseOrder, printedBy = ""): Buffer {
  const supplier = db.suppliers.find((x) => x.id === po.supplierId);
  const firm = firmForDoc(db, po);
  const total = po.lines.reduce((sum, l) => sum + l.qty * l.rate, 0);
  const totalQty = po.lines.reduce((sum, l) => sum + l.qty, 0);
  const pr = db.prs.find((r) => r.id === po.prId);
  const ops: string[] = [];
  const text = (x: number, y: number, str: string, size = 9, bold = false) =>
    ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td (${pdfEsc(str)}) Tj ET`);
  const textR = (xRight: number, y: number, str: string, size = 9, bold = false) => {
    const w = str.length * size * (bold ? 0.56 : 0.52);
    text(Math.max(40, xRight - w), y, str, size, bold);
  };
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    ops.push(`${x1} ${y1} m ${x2} ${y2} l S`);
  const wrap = (str: string, max: number) => {
    const words = (str || "").split(/\s+/).filter(Boolean);
    const out: string[] = []; let cur = "";
    for (const w of words) {
      if ((cur + " " + w).trim().length > max) { if (cur) out.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    }
    if (cur) out.push(cur);
    return out.slice(0, 3);
  };
  ops.push("0.7 w", "0.2 0.25 0.32 RG");
  text(228, 812, "PURCHASE ORDER", 15, true);
  // outer box
  ops.push("40 70 515 725 re S");
  // top section: parties left (40..300), meta right (300..555)
  line(300, 795, 300, 560);
  const party = (y: number, label: string, name: string, addr: string, gst: string, extra: string) => {
    text(48, y, label, 8);
    text(48, y - 13, (name || "-").toUpperCase().slice(0, 34), 10.5, true);
    let yy = y - 25;
    for (const l of wrap(addr, 42)) { text(48, yy, l, 8.5); yy -= 11; }
    if (gst) { text(48, yy, `GSTIN/UIN : ${gst}`, 8.5); yy -= 11; }
    if (extra) { text(48, yy, extra.slice(0, 46), 8.5); yy -= 11; }
    return yy;
  };
  let py = party(786, "Invoice To (Billing Address)", firm.name, firm.billingAddress || firm.address, firm.gstin,
    [firm.state && `State Name : ${firm.state}${firm.stateCode ? ", Code : " + firm.stateCode : ""}`,
     firm.phone && `Phone : ${firm.phone}`].filter(Boolean).join("  "));
  line(40, py + 4, 300, py + 4);
  py = party(py - 8, "Consignee (Ship to) - Delivery Address", firm.name, firm.deliveryAddress || firm.billingAddress || firm.address, firm.gstin,
    firm.state ? `State Name : ${firm.state}${firm.stateCode ? ", Code : " + firm.stateCode : ""}` : "");
  line(40, py + 4, 300, py + 4);
  party(py - 8, "Supplier (Bill from)", supplier?.name ?? "-", supplier?.address ?? "",
    supplier?.gst ?? "", supplier?.phone ? `Phone : ${supplier.phone}` : "");
  const meta: [string, string][] = [
    ["PO No.", po.number], ["Dated", fmtDate(po.date)],
    ["Order No.", po.number], ["Mode/Terms of Payment", "As agreed"],
    ["Indent / PR No.", pr?.number ?? (po.directReason ? "Direct PO" : "-")],
    ["Expected Delivery", fmtDate(po.expectedDate)],
    ["Approved By", po.approvedBy], ["Status", po.status],
    ["Terms of Delivery", "After quality inspection"], ["Other References", po.directReason ?? ""],
  ];
  let my = 795;
  for (let i = 0; i < meta.length; i += 2) {
    const rowH = 34;
    line(427, my, 427, my - rowH);
    text(306, my - 12, meta[i][0], 8);
    text(306, my - 25, String(meta[i][1]).slice(0, 26), 9.5, true);
    if (meta[i + 1]) {
      text(433, my - 12, meta[i + 1][0], 8);
      text(433, my - 25, String(meta[i + 1][1]).slice(0, 24), 9.5, true);
    }
    my -= rowH;
    if (i + 2 < meta.length) line(300, my, 555, my);
  }
  // item table header at y=560
  line(40, 560, 555, 560);
  const cols = [40, 72, 330, 395, 455, 490, 555];
  for (const x of cols.slice(1, -1)) line(x, 560, x, 205);
  text(46, 546, "Sl No.", 8.5, true);
  text(150, 546, "Description of Goods", 9, true);
  text(338, 546, "Quantity", 9, true);
  text(408, 546, "Rate", 9, true);
  text(462, 546, "per", 9, true);
  text(505, 546, "Amount", 9, true);
  line(40, 538, 555, 538);
  let iy = 522;
  po.lines.forEach((l, i) => {
    const it = db.items.find((x) => x.id === l.itemId);
    text(50, iy, String(i + 1), 9.5);
    text(78, iy, (it?.name ?? l.itemId).slice(0, 42), 10, true);
    if (it?.code) text(78, iy - 12, it.code, 8.5);
    textR(390, iy, `${l.qty} ${it?.unit ?? ""}`, 10, true);
    textR(450, iy, money(l.rate), 9.5);
    text(460, iy, it?.unit ?? "", 9.5);
    textR(550, iy, money(l.qty * l.rate), 10, true);
    iy -= 30;
  });
  line(40, 205, 555, 205);
  text(250, 190, "Total (excluding GST)", 10, true);
  textR(390, 190, String(totalQty), 10.5, true);
  textR(550, 190, `Rs. ${money(total)}`, 11.5, true);
  line(40, 180, 555, 180);
  const notes = [
    "Note 1 : Please acknowledge the order by returning the copy duly signed as token of your acceptance.",
    "Note 2 : Invoice in duplicate should accompany the supply.",
    "Note 3 : Please quote this purchase order no. in all your purchase documents.",
    "Note 4 : Material accepted after quality inspection; rejected material returned with a rejection note.",
  ];
  let ny = 166;
  for (const note of notes) { text(48, ny, note.slice(0, 108), 8.5); ny -= 12; }
  line(40, ny + 4, 555, ny + 4);
  text(48, ny - 10, "Amount Chargeable (in words)", 8.5);
  text(48, ny - 24, amountInWords(total), 10.5, true);
  textR(550, ny - 10, "E. & O.E", 8.5);
  const signTop = ny - 36;
  line(40, signTop, 555, signTop);
  if (firm.pan) text(48, signTop - 16, `Company's PAN   :   ${firm.pan}`, 9.5);
  if (firm.bankDetails) wrap(firm.bankDetails, 52).forEach((l, i) => text(48, signTop - 32 - i * 11, l, 8.5));
  line(330, signTop, 330, 70);
  textR(550, signTop - 16, `for ${firm.name.toUpperCase()}`, 10, true);
  textR(550, 84, "Authorised Signatory", 9);
  const printedAt = new Date().toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  text(40, 54, `Printed By   :   ${printedBy || "-"}`, 9);
  textR(555, 54, `Date & Time of Printing   :   ${printedAt}`, 9);
  text(205, 38, "This is a Computer Generated Document", 9);
  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const money = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function poSummaryText(db: DB, po: PurchaseOrder): string {
  const supplier = db.suppliers.find((s) => s.id === po.supplierId);
  const total = po.lines.reduce((s, l) => s + l.qty * l.rate, 0);
  const items = po.lines.map((l) => {
    const it = db.items.find((x) => x.id === l.itemId);
    return `- ${it?.name ?? l.itemId}: ${l.qty} ${it?.unit ?? ""} @ ${rs(l.rate)}`;
  });
  return [
    `Hello ${supplier?.name ?? ""},`,
    `Purchase Order ${po.number} from ${firmForDoc(db, po).name} (Date: ${fmtDate(po.date)})`,
    ...items,
    `Total (excluding GST): ${rs(total)}`,
    `Expected delivery: ${fmtDate(po.expectedDate)}`,
    "Please mention the PO number on the invoice/challan. The PO PDF is attached in this chat.",
    `- ${firmForDoc(db, po).name}`,
  ].join("\n");
}

/** Normalise Indian numbers for wa.me: 10 digits -> 91 prefix. */
export function whatsappNumber(raw: string): string | null {
  const digits = (raw || "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return "91" + digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}
export function whatsappLink(db: DB, po: PurchaseOrder, number: string): string | null {
  const n = whatsappNumber(number);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(poSummaryText(db, po))}`;
}

export type PoSendResult =
  | { ok: true; message: string; link?: string }
  | { ok: false; status: number; message: string };

async function findPo(poId: string) {
  const { db } = await loadState();
  const po = db.pos.find((p) => p.id === poId);
  return { db, po };
}

export async function emailPoToSupplier(
  user: AuthUser, poId: string, toEmail: string
): Promise<PoSendResult> {
  if (user.role === "store_keeper")
    return { ok: false, status: 403, message: "Sending a PO to a supplier is a Purchase/Manager task (rates are visible)." };
  const { db, po } = await findPo(poId);
  if (!po) return { ok: false, status: 404, message: "PO not found." };
  const supplier = db.suppliers.find((s) => s.id === po.supplierId);
  const to = (toEmail || supplier?.email || "").trim().toLowerCase();
  if (!validEmail(to))
    return { ok: false, status: 400, message: "Please enter a valid supplier email (you can also save it in the Supplier master)." };
  const cfg = emailConfig();
  if (cfg.suppressed) {
    await logSent(po, "email", to, "suppressed-staging", "Staging environment", user);
    return { ok: false, status: 400, message: "This is a staging/test copy — real email is not sent from here. Send it from the live site, or download the PDF and send it yourself." };
  }
  if (!cfg.configured) {
    await logSent(po, "email", to, "not-configured", "Email not configured", user);
    return { ok: false, status: 400, message: "Email is not configured yet, so the PO email was not sent. Download the PDF and send it from your own email/WhatsApp. See the HANDOVER guide for email setup." };
  }
  const pdf = buildPoPdf(db, po, user.username);
  const result = await sendEmail([to],
    `[${COMPANY.name}] Purchase Order ${po.number}`,
    poSummaryText(db, po).split("\n"),
    [{ filename: `${po.number}.pdf`, content: pdf, contentType: "application/pdf" }]);
  await logSent(po, "email", to, result.status, result.error || "", user);
  return result.ok
    ? { ok: true, message: `PO ${po.number} has been emailed to ${to} with the PDF.` }
    : { ok: false, status: 502, message: `Email failed: ${result.error}. Please download the PDF and send it yourself.` };
}

export async function whatsappPoLink(
  user: AuthUser, poId: string, number: string
): Promise<PoSendResult> {
  if (user.role === "store_keeper")
    return { ok: false, status: 403, message: "Sending a PO to a supplier is a Purchase/Manager task (rates are visible)." };
  const { db, po } = await findPo(poId);
  if (!po) return { ok: false, status: 404, message: "PO not found." };
  const supplier = db.suppliers.find((s) => s.id === po.supplierId);
  const raw = number || supplier?.whatsapp || supplier?.phone || "";
  const link = whatsappLink(db, po, raw);
  if (!link)
    return { ok: false, status: 400, message: "Please enter a valid supplier WhatsApp number (10-digit mobile). You can also save the WhatsApp number in the Supplier master." };
  await logSent(po, "whatsapp", whatsappNumber(raw)!, "link_opened", "", user);
  return {
    ok: true, link,
    message: "WhatsApp will open with the message ready. Download the PDF separately and attach it in the chat — a WhatsApp link cannot attach the PDF automatically.",
  };
}

export async function downloadPoPdf(
  user: AuthUser, poId: string
): Promise<{ ok: true; pdf: Buffer; filename: string } | { ok: false; status: number; message: string }> {
  if (user.role === "store_keeper")
    return { ok: false, status: 403, message: "The PO PDF contains rates — a Purchase/Manager login is required." };
  const { db, po } = await findPo(poId);
  if (!po) return { ok: false, status: 404, message: "PO not found." };
  await logSent(po, "pdf_download", "", "downloaded", "", user);
  return { ok: true, pdf: buildPoPdf(db, po, user.username), filename: `${po.number}.pdf` };
}
