import { createHash, randomUUID } from "crypto";
import nodemailer from "nodemailer";
import { getPool } from "./db";
import { appEnv, emailSuppressed } from "./env";
import { loadState, writeAudit } from "./server-state";
import type { AuthUser, DB, Role } from "./types";
import { COMPANY, ROLE_LABEL, inr, isOpenPO } from "./types";
import { rateHikes, deadStock } from "./owner-control";

/**
 * Phase 5 alert engine.
 * Events are computed server-side from the live state, deduped by key,
 * stored as in-app notifications (role based) and emailed in one batch
 * per alert type. Email is pluggable via env only:
 *   RESEND_API_KEY + EMAIL_FROM          (Resend HTTP API)
 *   SMTP_HOST/PORT/USER/PASS + EMAIL_FROM (any SMTP: Gmail app password,
 *                                          Zoho, etc.)
 * If email is not configured, alerts are still recorded in-app and in
 * the outbox log with status "not-configured" — never claimed as sent.
 */

export type AlertType =
  | "low_stock" | "pr_approval" | "po_overdue"
  | "challan" | "accounts_followup" | "daily_digest"
  | "rate_hike" | "dead_stock";

export const ALERT_LABEL: Record<AlertType, string> = {
  low_stock: "Low stock / out of stock",
  pr_approval: "PR approval pending",
  po_overdue: "PO delivery overdue",
  challan: "Returnable challan due / overdue",
  accounts_followup: "Accounts follow-up (GRN bill / dispatch invoice)",
  daily_digest: "Daily morning digest (8:00 AM IST)",
  rate_hike: "Supplier rate increase (Manager + Purchase)",
  dead_stock: "Idle money — dead stock over 90 days (Manager)",
};

export interface AlertSettings {
  enabled: Record<AlertType, boolean>;
  recipients: Record<Role, string[]>;
}
export const DEFAULT_SETTINGS: AlertSettings = {
  enabled: {
    low_stock: true, pr_approval: true, po_overdue: true,
    challan: true, accounts_followup: true, daily_digest: true,
    rate_hike: true, dead_stock: true,
  },
  recipients: { manager: [], purchase: [], store_keeper: [] },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const validEmail = (e: string) => EMAIL_RE.test(e.trim());

let schemaReady: Promise<void> | null = null;
export async function ensureAlertTables() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_alert_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS boss_notifications (
        id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT NOT NULL DEFAULT '/',
        roles JSONB NOT NULL DEFAULT '[]'::jsonb,
        read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS boss_alert_log (
        id TEXT PRIMARY KEY,
        dedupe_key TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        recipients JSONB NOT NULL DEFAULT '[]'::jsonb,
        roles JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL CHECK (status IN ('sent','failed','not-configured','suppressed-staging')),
        error TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_attempt_at TIMESTAMPTZ,
        sent_at TIMESTAMPTZ
      );
      ALTER TABLE boss_alert_log DROP CONSTRAINT IF EXISTS boss_alert_log_status_check;
      ALTER TABLE boss_alert_log ADD CONSTRAINT boss_alert_log_status_check
        CHECK (status IN ('sent','failed','not-configured','suppressed-staging'));`);
    })().catch((e) => { schemaReady = null; throw e; });
  }
  await schemaReady;
}

function cleanSettings(raw: unknown): AlertSettings {
  const s = (raw ?? {}) as Partial<AlertSettings>;
  const out: AlertSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const t of Object.keys(out.enabled) as AlertType[])
    if (typeof s.enabled?.[t] === "boolean") out.enabled[t] = s.enabled[t];
  for (const r of Object.keys(out.recipients) as Role[]) {
    const list = Array.isArray(s.recipients?.[r]) ? s.recipients![r] : [];
    out.recipients[r] = [...new Set(list.map((e) => String(e).trim().toLowerCase()).filter(validEmail))].slice(0, 10);
  }
  return out;
}

export async function getAlertSettings(): Promise<AlertSettings> {
  await ensureAlertTables();
  const res = await getPool().query("SELECT data FROM boss_alert_settings WHERE id = 1");
  return cleanSettings(res.rows[0]?.data);
}

export async function saveAlertSettings(
  input: unknown, actor: string
): Promise<{ ok: true; settings: AlertSettings } | { ok: false; status: number; error: string }> {
  const raw = (input ?? {}) as Partial<AlertSettings>;
  // Validate emails strictly so a typo is reported, not silently dropped.
  for (const r of ["manager", "purchase", "store_keeper"] as Role[]) {
    const list = raw.recipients?.[r];
    if (list !== undefined && !Array.isArray(list))
      return { ok: false, status: 400, error: `Recipients for ${ROLE_LABEL[r]} must be a list of emails.` };
    for (const e of list ?? [])
      if (!validEmail(String(e)))
        return { ok: false, status: 400, error: `"${e}" is not a valid email address (${ROLE_LABEL[r]}).` };
  }
  const settings = cleanSettings(raw);
  await ensureAlertTables();
  await getPool().query(
    `INSERT INTO boss_alert_settings (id, data) VALUES (1, $1::jsonb)
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [JSON.stringify(settings)]);
  await writeAudit(actor, "alert_settings", "alerts",
    `Alert settings updated: ${Object.entries(settings.enabled).filter(([, v]) => v).map(([k]) => k).join(", ") || "none"} on; recipients manager=${settings.recipients.manager.length}, purchase=${settings.recipients.purchase.length}, store=${settings.recipients.store_keeper.length}`);
  return { ok: true, settings };
}

/* ---------------- email sender (env-configured, pluggable) ---------------- */

export interface EmailConfig { configured: boolean; provider: string; from: string; suppressed: boolean; environment: string; }
export function emailConfig(): EmailConfig {
  const suppressed = emailSuppressed();
  const environment = appEnv();
  const from = process.env.EMAIL_FROM || process.env.RESEND_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || "";
  if (process.env.ALERT_EMAIL_MOCK)
    return { configured: true, provider: "mock (test only)", from: from || "alerts@madsun-factory-erp.local", suppressed, environment };
  if (process.env.RESEND_API_KEY && from)
    return { configured: true, provider: "Resend", from, suppressed, environment };
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && from)
    return { configured: true, provider: "SMTP", from, suppressed, environment };
  return { configured: false, provider: "not configured", from, suppressed, environment };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function siteUrl(): string {
  // Client ka apna deployment URL env se aata hai. Purana doosri factory ka
  // URL fallback hata diya — bina env ke link Madsun site par jata hai,
  // kisi aur factory ke software par kabhi nahi.
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL ||
    "https://madsunmedia.com").replace(/\/$/, "");
}

function emailHtml(subject: string, lines: string[]): string {
  const items = lines.map((l) =>
    `<li style="margin:6px 0">${esc(l)}</li>`).join("");
  return `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#17202b">
  <div style="background:#0b3a63;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0">
    <div style="font-family:Georgia,serif;font-size:22px;font-weight:bold;letter-spacing:.5px">MADSUN FACTORY ERP</div>
    <div style="opacity:.85;font-size:13px">Factory Store &amp; Job-Work Control — Alert</div>
  </div>
  <div style="border:1px solid #e2e8f0;border-top:none;padding:18px 20px;border-radius:0 0 10px 10px">
    <h2 style="margin:0 0 10px;font-size:17px">${esc(subject)}</h2>
    <ul style="padding-left:18px;margin:0">${items}</ul>
    <p style="margin:18px 0 0"><a href="${siteUrl()}" style="background:#0f4c81;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open software</a></p>
    <p style="color:#667085;font-size:12px;margin-top:16px">This is an automatic alert. To change settings, open the Alerts page in the software (Manager only).</p>
  </div></div>`;
}

export interface EmailAttachment { filename: string; content: Buffer; contentType: string; }
export async function sendEmail(
  to: string[], subject: string, lines: string[], attachments: EmailAttachment[] = []
): Promise<{ ok: boolean; status: "sent" | "failed" | "not-configured" | "suppressed-staging"; error?: string }> {
  const cfg = emailConfig();
  if (cfg.suppressed)
    return { ok: false, status: "suppressed-staging",
      error: `Staging/test environment (${cfg.environment}) — email was not sent, only logged. Real email is sent only from production (override: ALLOW_STAGING_EMAIL=true).` };
  if (!cfg.configured)
    return { ok: false, status: "not-configured", error: "Email is not configured (set RESEND_API_KEY or SMTP_* + EMAIL_FROM in Vercel env)." };
  if (!to.length)
    return { ok: false, status: "not-configured", error: "No recipient email set for this alert role. Add emails in Alerts settings." };
  const text = `${subject}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\nOpen: ${siteUrl()}`;
  const html = emailHtml(subject, lines);
  try {
    if (process.env.ALERT_EMAIL_MOCK) {
      if (process.env.ALERT_EMAIL_MOCK === "fail") throw new Error("Mock email failure (test).");
      return { ok: true, status: "sent" };
    }
    if (process.env.RESEND_API_KEY) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: cfg.from, to, subject, text, html,
          attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) }),
      });
      if (!res.ok) throw new Error(`Resend error ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return { ok: true, status: "sent" };
    }
    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transport.sendMail({ from: cfg.from, to, subject, text, html,
      attachments: attachments.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })) });
    return { ok: true, status: "sent" };
  } catch (e) {
    return { ok: false, status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------- alert event computation ---------------- */

export interface AlertEvent {
  type: AlertType; dedupeKey: string; title: string; body: string;
  link: string; roles: Role[];
}

const istDate = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
const addDays = (iso: string, days: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);

export function computeAlertEvents(db: DB, today = istDate()): AlertEvent[] {
  const events: AlertEvent[] = [];
  const itemName = new Map(db.items.map((i) => [i.id, `${i.code} — ${i.name}`]));
  const stock = new Map<string, number>();
  for (const e of db.ledger)
    stock.set(e.itemId, (stock.get(e.itemId) || 0) + e.qtyIn - e.qtyOut);

  // Low / out of stock → Manager + Purchase (once per item per day)
  for (const item of db.items) {
    if (item.deleted || item.reorderLevel <= 0) continue;
    const qty = stock.get(item.id) || 0;
    if (qty <= item.reorderLevel) {
      const zero = qty <= 0;
      events.push({
        type: "low_stock",
        dedupeKey: `low_stock:${item.id}:${today}`,
        title: zero ? `OUT OF STOCK: ${item.code}` : `Low stock: ${item.code}`,
        body: `${item.code} — ${item.name}: stock ${qty} ${item.unit}, reorder level ${item.reorderLevel} ${item.unit}${zero ? " — completely out of stock, order immediately" : ""}. Bin: ${item.binLocation || "-"}${item.storeNumber ? `, Store Number: ${item.storeNumber}` : ""}.`,
        link: "/items", roles: ["manager", "purchase"],
      });
    }
  }

  // PR approval pending → Manager (new PR once; reminder daily after 24h)
  for (const pr of db.prs) {
    if (pr.status !== "Pending Approval") continue;
    const age = daysBetween(pr.date, today);
    events.push({
      type: "pr_approval",
      dedupeKey: age >= 1 ? `pr_reminder:${pr.id}:${today}` : `pr_new:${pr.id}`,
      title: age >= 1 ? `PR approval pending for ${age} days: ${pr.number}` : `New PR for approval: ${pr.number}`,
      body: `${pr.number}: ${itemName.get(pr.itemId) || pr.itemId}, qty ${pr.qty}, requested by ${pr.requestedBy || pr.createdBy || "-"}${pr.auto ? " (auto-PR, low stock)" : ""}. Manager approval is pending.`,
      link: "/purchase", roles: ["manager"],
    });
  }

  // PO delivery overdue → Purchase + Manager (daily while overdue)
  for (const po of db.pos) {
    if (!isOpenPO(po) || !po.expectedDate || po.expectedDate >= today) continue;
    const pending = po.lines.reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);
    if (pending <= 0) continue;
    events.push({
      type: "po_overdue",
      dedupeKey: `po_overdue:${po.id}:${today}`,
      title: `PO delivery overdue: ${po.number}`,
      body: `${po.number}: expected ${po.expectedDate}, ${daysBetween(po.expectedDate, today)} days late, pending qty ${pending}. Please follow up with the supplier.`,
      link: "/purchase", roles: ["purchase", "manager"],
    });
  }

  // Returnable challan due tomorrow / overdue → Store Keeper + Manager
  const tomorrow = addDays(today, 1);
  for (const ch of db.challans) {
    if (ch.kind !== "Returnable" || ch.status === "Closed" || !ch.expectedReturnDate) continue;
    const pending = ch.lines.reduce(
      (s, l) => s + Math.max(0, l.qty - l.returnedQty - l.scrappedQty), 0);
    if (pending <= 0) continue;
    if (ch.expectedReturnDate < today) {
      events.push({
        type: "challan",
        dedupeKey: `challan_overdue:${ch.id}:${today}`,
        title: `Challan overdue: ${ch.number}`,
        body: `${ch.number} (${ch.purpose}, ${ch.partyName}): return date was ${ch.expectedReturnDate}, ${daysBetween(ch.expectedReturnDate, today)} days overdue, pending qty ${pending}.`,
        link: "/challans", roles: ["store_keeper", "manager"],
      });
    } else if (ch.expectedReturnDate === tomorrow) {
      events.push({
        type: "challan",
        dedupeKey: `challan_due:${ch.id}:${today}`,
        title: `Challan due back tomorrow: ${ch.number}`,
        body: `${ch.number} (${ch.purpose}, ${ch.partyName}): expected return tomorrow, ${ch.expectedReturnDate}, pending qty ${pending}.`,
        link: "/challans", roles: ["store_keeper", "manager"],
      });
    }
  }

  // Accounts follow-up: GRN bill >7 din, dispatch invoice >7 din
  for (const grn of db.grns) {
    if (grn.billReceived || daysBetween(grn.date, today) < 7) continue;
    events.push({
      type: "accounts_followup",
      dedupeKey: `grn_bill:${grn.id}:${today}`,
      title: `Supplier bill pending: ${grn.number}`,
      body: `${grn.number} (date ${grn.date}): material has arrived, but the supplier bill has not been received/matched yet (${daysBetween(grn.date, today)} days). Please send it to Accounts.`,
      link: "/purchase", roles: ["purchase", "manager"],
    });
  }
  for (const d of db.dispatches) {
    if (d.invoiced || daysBetween(d.date, today) < 7) continue;
    events.push({
      type: "accounts_followup",
      dedupeKey: `dispatch_invoice:${d.id}:${today}`,
      title: `Dispatch invoice pending: ${d.number}`,
      body: `${d.number} (date ${d.date}, order ${d.orderNumber || "-"}): goods have been dispatched, but the tax invoice has not been raised yet (${daysBetween(d.date, today)} days).`,
      link: "/dispatch", roles: ["purchase", "manager"],
    });
  }

  // Rate Badha! → Manager + Purchase (hafte mein ek baar per item)
  for (const h of rateHikes(db, today)) {
    events.push({
      type: "rate_hike",
      dedupeKey: `rate_hike:${h.itemId}:${h.newDate}`,
      title: `Rate increase: ${h.itemName} +${h.hikePct}%`,
      body: `${h.itemName} (${h.supplierName}): old rate ${inr(h.prevRate)}/${h.unit} (${h.prevDate}), new rate ${inr(h.newRate)}/${h.unit} (${h.newDate}). Annual impact ~${inr(h.annualImpact)} (estimate). Please discuss with the supplier.`,
      link: "/control#rate", roles: ["manager", "purchase"],
    });
  }

  // Soya Hua Paisa 90+ din → Manager (hafte mein ek baar summary)
  const dead = deadStock(db, today);
  if (dead.value90 > 0) {
    const weekKey = today.slice(0, 4) + "-W" + Math.ceil(
      (daysBetween(today.slice(0, 4) + "-01-01", today) + 1) / 7);
    events.push({
      type: "dead_stock",
      dedupeKey: `dead_stock:${weekKey}`,
      title: `Idle money: ${inr(Math.round(dead.value90))} of stock lying idle for over 90 days`,
      body: dead.rows.filter((r) => r.bucket === "90+")
        .map((r) => `${r.item.name}: ${r.stock} ${r.item.unit} (${inr(Math.round(r.value))}, ${r.idleDays} days)`)
        .join("; ") + ". Please plan to sell or use this stock.",
      link: "/control#dead", roles: ["manager"],
    });
  }
  return events;
}

export function digestLines(db: DB, today = istDate()): string[] {
  const yesterday = addDays(today, -1);
  const events = computeAlertEvents(db, today);
  const count = (t: AlertType) => events.filter((e) => e.type === t).length;
  const low = events.filter((e) => e.type === "low_stock");
  const yMovements = db.movements.filter((m) => m.date === yesterday);
  const lines = [
    `Low stock items: ${count("low_stock")}${low.length ? " — " + low.slice(0, 8).map((e) => e.title.replace(/^(OUT OF STOCK|Low stock): /, "")).join(", ") : ""}`,
    `PR approval pending: ${db.prs.filter((p) => p.status === "Pending Approval").length}`,
    `PO delivery overdue: ${count("po_overdue")}`,
    `Returnable challan due/overdue: ${count("challan")}`,
    `Accounts follow-up (bill/invoice pending): ${count("accounts_followup")}`,
    `Rate increases (last 60 days): ${count("rate_hike")} items`,
    `Idle money (dead stock over 90 days): ${inr(Math.round(deadStock(db, today).value90))}`,
    `Yesterday (${yesterday}): GRN ${db.grns.filter((g) => g.date === yesterday).length}, issue/return/scrap entries ${yMovements.length}, dispatch ${db.dispatches.filter((d) => d.date === yesterday).length}`,
  ];
  return lines;
}

/* ---------------- run: dedupe, notify, email, log, retry ---------------- */

export interface AlertRunResult {
  checked: number; newAlerts: number; emailsSent: number;
  emailsFailed: number; notConfigured: number; suppressed: number; retried: number;
}

async function deliverBatch(
  type: AlertType, roles: Role[], subject: string, lines: string[],
  dedupeKey: string, settings: AlertSettings
): Promise<"sent" | "failed" | "not-configured" | "suppressed-staging" | "duplicate"> {
  const recipients = [...new Set(roles.flatMap((r) => settings.recipients[r]))];
  const ins = await getPool().query(
    `INSERT INTO boss_alert_log (id, dedupe_key, type, subject, body, recipients, roles, status)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,'not-configured')
     ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
    [randomUUID(), dedupeKey, type, subject, lines.join("\n"),
     JSON.stringify(recipients), JSON.stringify(roles)]);
  if (!ins.rows[0]) return "duplicate";
  const id = ins.rows[0].id as string;
  const result = await sendEmail(recipients, subject, lines);
  await getPool().query(
    `UPDATE boss_alert_log SET status=$2, error=$3, attempts=attempts+1,
       last_attempt_at=now(), sent_at=CASE WHEN $2='sent' THEN now() ELSE sent_at END
     WHERE id=$1`,
    [id, result.status, result.error || ""]);
  return result.status;
}

async function retryFailed(settings: AlertSettings): Promise<number> {
  // Retry failed sends once; also retry "not-configured" rows once email
  // becomes configured later (customer switches email on after go-live).
  const cfg = emailConfig();
  const configured = cfg.configured && !cfg.suppressed;
  const res = await getPool().query(
    `SELECT id, type, subject, body, recipients, roles FROM boss_alert_log
     WHERE attempts < 2 AND ((status='failed' AND NOT $2) OR ($1 AND status IN ('not-configured','suppressed-staging') AND type <> 'test'))
     ORDER BY created_at ASC LIMIT 10`, [configured, cfg.suppressed]);
  let retried = 0;
  for (const row of res.rows) {
    const recipients: string[] = Array.isArray(row.recipients) && row.recipients.length
      ? row.recipients
      : [...new Set((row.roles as Role[]).flatMap((r) => settings.recipients[r] || []))];
    const result = await sendEmail(recipients, row.subject, String(row.body).split("\n"));
    await getPool().query(
      `UPDATE boss_alert_log SET status=$2, error=$3, attempts=attempts+1,
         last_attempt_at=now(), sent_at=CASE WHEN $2='sent' THEN now() ELSE sent_at END,
         recipients=$4::jsonb WHERE id=$1`,
      [row.id, result.status, result.error || "", JSON.stringify(recipients)]);
    retried++;
  }
  return retried;
}

export async function runAlertCheck(
  opts: { digest?: boolean; source?: string; db?: DB } = {}
): Promise<AlertRunResult> {
  await ensureAlertTables();
  const settings = await getAlertSettings();
  // Save path passes the just-saved state — no full reload per save.
  const db = opts.db ?? (await loadState()).db;
  const today = istDate();
  const result: AlertRunResult = {
    checked: 0, newAlerts: 0, emailsSent: 0, emailsFailed: 0, notConfigured: 0, suppressed: 0, retried: 0,
  };
  result.retried = await retryFailed(settings).catch(() => 0);

  let events = computeAlertEvents(db, today)
    .filter((e) => settings.enabled[e.type]);
  if (opts.digest && settings.enabled.daily_digest) {
    events = [...events, {
      type: "daily_digest",
      dedupeKey: `daily_digest:${today}`,
      title: `Daily digest — ${today}`,
      body: digestLines(db, today).join(" · "),
      link: "/", roles: ["manager", "purchase", "store_keeper"] as Role[],
    }];
  }
  result.checked = events.length;

  const fresh: AlertEvent[] = [];
  for (const e of events) {
    const ins = await getPool().query(
      `INSERT INTO boss_notifications (id, dedupe_key, type, title, body, link, roles)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [randomUUID(), e.dedupeKey, e.type, e.title, e.body, e.link, JSON.stringify(e.roles)]);
    if (ins.rows[0]) fresh.push(e);
  }
  result.newAlerts = fresh.length;

  // One email per alert type per run (no spam), deduped by event keys.
  const groups = new Map<string, AlertEvent[]>();
  for (const e of fresh) {
    const key = e.type;
    groups.set(key, [...(groups.get(key) || []), e]);
  }
  for (const [type, list] of groups) {
    const roles = [...new Set(list.flatMap((e) => e.roles))];
    const subject = list.length === 1
      ? `[Madsun Factory ERP] ${list[0].title}`
      : `[Madsun Factory ERP] ${ALERT_LABEL[type as AlertType]} — ${list.length} alerts`;
    const lines = type === "daily_digest"
      ? digestLines(db, today)
      : list.map((e) => e.body);
    const dedupeKey = "email:" + createHash("sha256")
      .update(list.map((e) => e.dedupeKey).sort().join("|")).digest("hex");
    const status = await deliverBatch(type as AlertType, roles, subject, lines, dedupeKey, settings);
    if (status === "sent") result.emailsSent++;
    else if (status === "failed") result.emailsFailed++;
    else if (status === "not-configured") result.notConfigured++;
    else if (status === "suppressed-staging") result.suppressed++;
  }
  return result;
}

/* ---------------- in-app notifications + log (UI) ---------------- */

export interface NotificationRow {
  id: string; type: string; title: string; body: string; link: string;
  createdAt: string; read: boolean;
}
export async function listNotifications(user: AuthUser, limit = 50): Promise<NotificationRow[]> {
  await ensureAlertTables();
  const res = await getPool().query(
    `SELECT id, type, title, body, link, roles, read_by, created_at
     FROM boss_notifications ORDER BY created_at DESC LIMIT $1`, [limit * 3]);
  return res.rows
    .filter((r) => (r.roles as string[]).includes(user.role))
    .slice(0, limit)
    .map((r) => ({
      id: r.id, type: r.type, title: r.title, body: r.body, link: r.link,
      createdAt: new Date(r.created_at).toISOString(),
      read: (r.read_by as string[]).includes(user.username),
    }));
}
export async function unreadCount(user: AuthUser): Promise<number> {
  const list = await listNotifications(user, 200);
  return list.filter((n) => !n.read).length;
}
export async function markNotificationsRead(user: AuthUser, id?: string): Promise<void> {
  await ensureAlertTables();
  if (id) {
    await getPool().query(
      `UPDATE boss_notifications
       SET read_by = CASE WHEN read_by @> $2::jsonb THEN read_by ELSE read_by || $2::jsonb END
       WHERE id = $1 AND roles @> $3::jsonb`,
      [id, JSON.stringify([user.username]), JSON.stringify([user.role])]);
  } else {
    await getPool().query(
      `UPDATE boss_notifications
       SET read_by = CASE WHEN read_by @> $1::jsonb THEN read_by ELSE read_by || $1::jsonb END
       WHERE roles @> $2::jsonb`,
      [JSON.stringify([user.username]), JSON.stringify([user.role])]);
  }
}

export interface AlertLogRow {
  id: string; type: string; subject: string; recipients: string[];
  status: string; error: string; attempts: number; createdAt: string; sentAt: string | null;
}
export async function listAlertLog(limit = 50): Promise<AlertLogRow[]> {
  await ensureAlertTables();
  const res = await getPool().query(
    `SELECT id, type, subject, recipients, status, error, attempts, created_at, sent_at
     FROM boss_alert_log ORDER BY created_at DESC LIMIT $1`, [limit]);
  return res.rows.map((r) => ({
    id: r.id, type: r.type, subject: r.subject,
    recipients: Array.isArray(r.recipients) ? r.recipients : [],
    status: r.status, error: r.error, attempts: r.attempts,
    createdAt: new Date(r.created_at).toISOString(),
    sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null,
  }));
}

export async function sendTestEmail(
  actor: AuthUser, toEmail?: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const settings = await getAlertSettings();
  const to = toEmail?.trim()
    ? [toEmail.trim().toLowerCase()]
    : settings.recipients.manager;
  if (toEmail && !validEmail(toEmail))
    return { ok: false, status: 400, message: "Enter a valid email address for the test." };
  const cfg = emailConfig();
  if (cfg.suppressed)
    return {
      ok: false, status: 400,
      message: `This is a staging/test environment (${cfg.environment}) — real email is not sent from here, so that nobody receives an email by mistake during testing. Send the test email from production (the live site).`,
    };
  if (!cfg.configured)
    return {
      ok: false, status: 400,
      message: "Email is not configured yet. Set RESEND_API_KEY + EMAIL_FROM, or SMTP_HOST/SMTP_USER/SMTP_PASS + EMAIL_FROM in Vercel and redeploy. Until then, alerts will continue to appear inside the software (bell).",
    };
  if (!to.length)
    return { ok: false, status: 400, message: "First add a Manager recipient email in Alerts settings, or enter an email for the test." };
  const result = await sendEmail(to, "[Madsun Factory ERP] Test alert email", [
    "This is a test email — Madsun Factory ERP alerts are working.",
    `Sent by: ${actor.displayName} (@${actor.username})`,
    "Alerts such as low stock, PR approval and challan overdue will be sent to this email.",
  ]);
  await ensureAlertTables();
  await getPool().query(
    `INSERT INTO boss_alert_log (id, dedupe_key, type, subject, body, recipients, roles, status, error, attempts, last_attempt_at, sent_at)
     VALUES ($1,$2,'test',$3,$4,$5::jsonb,'["manager"]'::jsonb,$6,$7,1,now(),CASE WHEN $6='sent' THEN now() ELSE NULL END)`,
    [randomUUID(), `test:${Date.now()}:${actor.username}`,
     "[Madsun Factory ERP] Test alert email", "Test email from Alerts settings",
     JSON.stringify(to), result.status, result.error || ""]);
  await writeAudit(actor.username, "alert_test_email", "alerts",
    `Test email to ${to.join(", ")}: ${result.status}`);
  return result.ok
    ? { ok: true, status: 200, message: `Test email sent: ${to.join(", ")} (provider: ${cfg.provider}). Please check your inbox/spam.` }
    : { ok: false, status: 502, message: `Email failed: ${result.error}` };
}
