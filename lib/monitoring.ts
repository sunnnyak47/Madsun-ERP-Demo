import { createHash, randomUUID } from "crypto";
import { getPool, dbConfigured } from "./db";
import { appEnv } from "./env";

/**
 * Built-in error monitoring (free, no external account needed).
 * Server errors are captured to boss_error_log with sanitised messages
 * (no passwords, tokens, connection strings or stack traces), shown to
 * the Manager on the Backup & Audit page, counted in /api/health, and
 * repeated errors (>=5 in one hour) raise a deduped Manager alert
 * through the Phase 5 notification/email system.
 *
 * Optional: set SENTRY_DSN (free Sentry project) and errors are also
 * forwarded there. Built-in monitoring works fully without it.
 */

const MAX_MSG = 500;

export function sanitiseErrorMessage(raw: string): string {
  let s = String(raw || "Unknown error");
  s = s
    // connection strings with credentials
    .replace(/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s'"]+/gi, "$1://[redacted]")
    // Authorization headers / bearer tokens
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]+/g, "$1 [redacted]")
    // key=value secrets
    .replace(/\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|auth|credential|session|cookie)\b\s*[:=]\s*[^\s,;'"\]]+/gi, "$1=[redacted]")
    // emails (PII) — keep domain only
    .replace(/([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "[redacted]@$2")
    // long hex / base64-looking blobs (keys, hashes, tokens)
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, "[redacted]")
    .replace(/\b[A-Za-z0-9+/]{40,}={0,2}\b/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return s.slice(0, MAX_MSG) || "Unknown error";
}

let schemaReady: Promise<void> | null = null;
export async function ensureErrorTable() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_error_log (
        id TEXT PRIMARY KEY,
        fingerprint TEXT NOT NULL,
        route TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT 'Error',
        message TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT '',
        environment TEXT NOT NULL DEFAULT '',
        count INTEGER NOT NULL DEFAULT 1,
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS boss_error_log_last_seen_idx
        ON boss_error_log (last_seen_at DESC);
      CREATE INDEX IF NOT EXISTS boss_error_log_fingerprint_idx
        ON boss_error_log (fingerprint, last_seen_at DESC);`);
    })().catch((e) => { schemaReady = null; throw e; });
  }
  await schemaReady;
}

async function forwardToSentry(route: string, name: string, message: string) {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/\//g, "");
    const envelopeUrl = `${u.protocol}//${u.host}/api/${projectId}/envelope/`;
    const event = {
      event_id: randomUUID().replace(/-/g, ""),
      timestamp: new Date().toISOString(),
      platform: "node",
      level: "error",
      environment: appEnv(),
      transaction: route,
      exception: { values: [{ type: name, value: message }] },
    };
    const body =
      JSON.stringify({ event_id: event.event_id, sent_at: event.timestamp, dsn }) + "\n" +
      JSON.stringify({ type: "event" }) + "\n" +
      JSON.stringify(event) + "\n";
    await fetch(envelopeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${u.username}, sentry_client=madsun-factory-erp/1.0`,
      },
      body,
      signal: AbortSignal.timeout(4000),
    });
  } catch { /* Sentry is optional; never break the request */ }
}

/** Repeated errors in one hour -> one deduped Manager alert. */
async function maybeAlertRepeatedErrors() {
  try {
    const res = await getPool().query(
      `SELECT COALESCE(SUM(count),0)::int AS n FROM boss_error_log
       WHERE last_seen_at > now() - interval '1 hour'`);
    const n = Number(res.rows[0]?.n || 0);
    if (n < 5) return;
    const hour = new Date().toISOString().slice(0, 13);
    const title = `Frequent server errors (${n} in the last 1 hour)`;
    const body =
      `${n} server errors were recorded in the software in the last 1 hour. ` +
      `Manager: please check the "Recent server errors" section on the Backup & Audit page. ` +
      `If this keeps happening, please inform the developer.`;
    // In-app notification (deduped per hour). Tables are created by the
    // alert engine; create-if-not-exists here keeps monitoring standalone.
    await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_notifications (
        id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL DEFAULT '/',
        roles JSONB NOT NULL DEFAULT '[]'::jsonb, read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const ins = await getPool().query(
      `INSERT INTO boss_notifications (id, dedupe_key, type, title, body, link, roles)
       VALUES ($1,$2,'server_errors',$3,$4,'/admin','["manager"]'::jsonb)
       ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`,
      [randomUUID(), `server_errors:${hour}`, title, body]);
    if (!ins.rows[0]) return; // already alerted this hour
    // Email via Phase 5 sender (suppressed automatically on staging).
    const { getAlertSettings, sendEmail } = await import("./alerts");
    const settings = await getAlertSettings().catch(() => null);
    const to = settings?.recipients.manager ?? [];
    await getPool().query(`
      CREATE TABLE IF NOT EXISTS boss_alert_log (
        id TEXT PRIMARY KEY, dedupe_key TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
        subject TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
        recipients JSONB NOT NULL DEFAULT '[]'::jsonb, roles JSONB NOT NULL DEFAULT '[]'::jsonb,
        status TEXT NOT NULL DEFAULT 'not-configured', error TEXT NOT NULL DEFAULT '',
        attempts INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_attempt_at TIMESTAMPTZ, sent_at TIMESTAMPTZ)`);
    const result = await sendEmail(to, `[Madsun Factory ERP] ${title}`, [body]);
    await getPool().query(
      `INSERT INTO boss_alert_log (id, dedupe_key, type, subject, body, recipients, roles, status, error, attempts, last_attempt_at, sent_at)
       VALUES ($1,$2,'server_errors',$3,$4,$5::jsonb,'["manager"]'::jsonb,$6,$7,1,now(),CASE WHEN $6='sent' THEN now() ELSE NULL END)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [randomUUID(), `email:server_errors:${hour}`, `[Madsun Factory ERP] ${title}`, body,
       JSON.stringify(to), result.status, result.error || ""]);
  } catch { /* monitoring must never break the request */ }
}

/**
 * Capture a server error. Never throws. Same error within 10 minutes
 * increments a counter instead of flooding the table.
 */
export async function captureError(
  route: string, err: unknown, actor = ""
): Promise<void> {
  try {
    console.error(route, err);
    if (!dbConfigured()) return;
    const name = err instanceof Error ? err.name : "Error";
    const message = sanitiseErrorMessage(
      err instanceof Error ? err.message : String(err));
    const fingerprint = createHash("sha256")
      .update(`${route}|${name}|${message}`).digest("hex").slice(0, 32);
    await ensureErrorTable();
    const recent = await getPool().query(
      `UPDATE boss_error_log SET count = count + 1, last_seen_at = now(),
         actor = CASE WHEN $2 <> '' THEN $2 ELSE actor END
       WHERE id = (SELECT id FROM boss_error_log
                   WHERE fingerprint = $1 AND last_seen_at > now() - interval '10 minutes'
                   ORDER BY last_seen_at DESC LIMIT 1)
       RETURNING id`,
      [fingerprint, actor]);
    if (!recent.rows[0]) {
      await getPool().query(
        `INSERT INTO boss_error_log (id, fingerprint, route, name, message, actor, environment)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [randomUUID(), fingerprint, route.slice(0, 200), name.slice(0, 100),
         message, actor.slice(0, 100), appEnv()]);
    }
    // Retention: drop rows older than 90 days (cheap, indexed).
    await getPool().query(
      `DELETE FROM boss_error_log WHERE last_seen_at < now() - interval '90 days'`)
      .catch(() => undefined);
    void forwardToSentry(route, name, message);
    await maybeAlertRepeatedErrors();
  } catch { /* monitoring must never break the request */ }
}

export interface ErrorRow {
  id: string; route: string; name: string; message: string; actor: string;
  environment: string; count: number; firstSeenAt: string; lastSeenAt: string;
}

export async function recentErrors(limit = 50): Promise<ErrorRow[]> {
  await ensureErrorTable();
  const res = await getPool().query(
    `SELECT id, route, name, message, actor, environment, count, first_seen_at, last_seen_at
     FROM boss_error_log ORDER BY last_seen_at DESC LIMIT $1`,
    [Math.min(limit, 200)]);
  return res.rows.map((r) => ({
    id: r.id, route: r.route, name: r.name, message: r.message, actor: r.actor,
    environment: r.environment, count: r.count,
    firstSeenAt: new Date(r.first_seen_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
  }));
}

export interface MonitoringStats {
  errorsLast24h: number;
  errorsLastHour: number;
  lastErrorAt: string | null;
  lastBackupAt: string | null;
  lastAlertRunAt: string | null;
  sentryConfigured: boolean;
}

/** Counts/timestamps only — safe for the public health endpoint. */
export async function monitoringStats(): Promise<MonitoringStats> {
  const out: MonitoringStats = {
    errorsLast24h: 0, errorsLastHour: 0, lastErrorAt: null,
    lastBackupAt: null, lastAlertRunAt: null,
    sentryConfigured: Boolean(process.env.SENTRY_DSN),
  };
  if (!dbConfigured()) return out;
  try {
    await ensureErrorTable();
    const e = await getPool().query(
      `SELECT COALESCE(SUM(count) FILTER (WHERE last_seen_at > now() - interval '24 hours'),0)::int AS d,
              COALESCE(SUM(count) FILTER (WHERE last_seen_at > now() - interval '1 hour'),0)::int AS h,
              max(last_seen_at) AS last
       FROM boss_error_log`);
    out.errorsLast24h = Number(e.rows[0]?.d || 0);
    out.errorsLastHour = Number(e.rows[0]?.h || 0);
    out.lastErrorAt = e.rows[0]?.last ? new Date(e.rows[0].last).toISOString() : null;
  } catch { /* health must still answer */ }
  try {
    const b = await getPool().query(
      `SELECT max(created_at) AS at FROM boss_backup_snapshots`);
    out.lastBackupAt = b.rows[0]?.at ? new Date(b.rows[0].at).toISOString() : null;
  } catch { /* table may not exist yet */ }
  try {
    const a = await getPool().query(
      `SELECT max(COALESCE(last_attempt_at, created_at)) AS at FROM boss_alert_log`);
    out.lastAlertRunAt = a.rows[0]?.at ? new Date(a.rows[0].at).toISOString() : null;
  } catch { /* table may not exist yet */ }
  return out;
}
