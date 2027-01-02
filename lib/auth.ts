import { OFFLINE } from "./offline";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { dbConfigured, getPool } from "./db";
import {
  hashPassword, verifyPassword, newSessionToken, hashSessionToken,
  USERNAME_RE, normalizeUsername, validatePassword,
} from "./password";
import type { AuthUser, Role } from "./types";

/**
 * Real staff login.
 * - Users in boss_users (scrypt password hash, role, active flag,
 *   Manager-set staff password is the password; change is optional).
 * - Sessions in boss_sessions: cookie holds a random token, DB stores
 *   only its SHA-256 hash + expiry (7 days). Logout deletes the row.
 * - First run: with zero users, /setup creates the first Manager.
 *   After that, setup is closed forever. No default account exists.
 * - Login rate limit: 5 failures for a username+IP locks it 15 minutes.
 */
export const SESSION_COOKIE = "boss_session";
export const DEVICE_COOKIE = "boss_device";
/** Ek computer par kai staff: har staff ki apni cookie, taaki doosre ke login se pehle wale ka approval na mite. */
export const deviceCookieName = (username: string) =>
  `${DEVICE_COOKIE}_${createHash("sha256").update(normalizeUsername(username)).digest("hex").slice(0, 16)}`;
const SESSION_DAYS = 7;
const DEVICE_DAYS = 730; // device binding cookie: 2 years
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

export { dbConfigured };

type Queryable = Pick<PoolClient, "query">;

let authSchemaReady: Promise<void> | null = null;
export async function ensureAuthTables(client: Queryable) {
  if (!authSchemaReady) {
    authSchemaReady = (async () => { await client.query(`
    CREATE TABLE IF NOT EXISTS boss_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('store_keeper','purchase','manager')),
      password_hash TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS boss_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES boss_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS boss_login_attempts (
      attempt_key TEXT PRIMARY KEY,
      failures INTEGER NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS boss_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES boss_users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('approved','pending','rejected','revoked')),
      first_ip TEXT NOT NULL DEFAULT '',
      last_ip TEXT NOT NULL DEFAULT '',
      approved_by TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      approved_at TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS boss_auth_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      manager_device_lock BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE boss_sessions ADD COLUMN IF NOT EXISTS device_id TEXT;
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
    );`); })().catch((e) => { authSchemaReady = null; throw e; });
  }
  await authSchemaReady;
}

const toUser = (r: Record<string, unknown>): AuthUser => ({
  id: String(r.id),
  username: String(r.username),
  displayName: String(r.display_name),
  role: r.role as Role,
  mustChangePassword: false, // forced change removed 27 Dec 2026 — Manager-set password is the password
});

let knownUserCount = 0;
export async function userCount(): Promise<number> {
  if (!dbConfigured()) return 0;
  // Once staff accounts exist they never go back to zero (deactivate,
  // never delete) — cache so every page navigation skips this query.
  if (knownUserCount > 0) return knownUserCount;
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const res = await client.query("SELECT count(*)::int AS c FROM boss_users");
    knownUserCount = res.rows[0].c as number;
    return knownUserCount;
  } finally {
    client.release();
  }
}

async function createSession(
  client: Queryable, userId: string,
  opts: { deviceId?: string | null; singleSession?: boolean } = {}
): Promise<string> {
  const token = newSessionToken();
  await client.query("DELETE FROM boss_sessions WHERE expires_at <= now()");
  if (opts.singleSession)
    await client.query("DELETE FROM boss_sessions WHERE user_id = $1", [userId]);
  await client.query(
    `INSERT INTO boss_sessions (token_hash, user_id, expires_at, device_id)
     VALUES ($1, $2, now() + ($3 || ' days')::interval, $4)`,
    [hashSessionToken(token), userId, String(SESSION_DAYS), opts.deviceId ?? null]
  );
  return token;
}

export const deviceCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && !OFFLINE,
  sameSite: "lax" as const,
  path: "/",
  maxAge: DEVICE_DAYS * 24 * 60 * 60,
};

/** Friendly device label from the browser string, e.g. "Chrome · Windows". */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua) ? "Edge"
    : /OPR\//.test(ua) ? "Opera"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows"
    : /Android/.test(ua) ? "Android"
    : /iPhone|iPad/.test(ua) ? "iPhone/iPad"
    : /Mac OS/.test(ua) ? "Mac"
    : /Linux/.test(ua) ? "Linux" : "Unknown device";
  return `${browser} · ${os}`;
}

async function notifyManager(
  client: Queryable, title: string, body: string, dedupe: string
) {
  try {
    await client.query(
      `INSERT INTO boss_notifications (id, dedupe_key, type, title, body, link, roles)
       VALUES ($1,$2,'device_lock',$3,$4,'/users','["manager"]'::jsonb)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [`n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, dedupe, title, body]
    );
  } catch { /* notification must never break login */ }
}

async function managerDeviceLockOn(client: Queryable): Promise<boolean> {
  const r = await client.query(
    "SELECT manager_device_lock FROM boss_auth_settings WHERE id = 1");
  return r.rows[0]?.manager_device_lock === true;
}

async function insertDevice(
  client: Queryable, userId: string, status: string,
  ip: string, userAgent: string, approvedBy = ""
): Promise<{ id: string; token: string }> {
  const token = newSessionToken();
  const id = `d_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await client.query(
    `INSERT INTO boss_devices
       (id, user_id, token_hash, label, user_agent, status, first_ip, last_ip, approved_by, approved_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8, CASE WHEN $6='approved' THEN now() ELSE NULL END)`,
    [id, userId, hashSessionToken(token), deviceLabel(userAgent),
     (userAgent || "").slice(0, 300), status, ip || "", approvedBy]
  );
  return { id, token };
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && !OFFLINE,
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_DAYS * 24 * 60 * 60,
};

export type AuthResult =
  | { ok: true; user: AuthUser; token: string; deviceToken?: string; code?: string }
  | { ok: false; status: number; error: string; deviceToken?: string; code?: string };

function checkNewAccount(username: string, displayName: string, password: string): string | null {
  if (!USERNAME_RE.test(username))
    return "Username must be 3–32 characters: small letters, numbers, dot, dash or underscore.";
  if (!displayName.trim()) return "Enter the person's name.";
  return validatePassword(password);
}

/** First-run only: creates the first Manager. Closed once any user exists. */
export async function createFirstManager(
  rawUsername: string, displayName: string, password: string
): Promise<AuthResult> {
  if (!dbConfigured())
    return { ok: false, status: 503, error: "Database is not connected yet. Connect the Neon database in Vercel, then reload." };
  const username = normalizeUsername(rawUsername || "");
  const problem = checkNewAccount(username, displayName || "", password || "");
  if (problem) return { ok: false, status: 400, error: problem };
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    await client.query("BEGIN");
    // Serialize setup so two simultaneous requests cannot both create a manager.
    await client.query("SELECT pg_advisory_xact_lock(727272)");
    const count = await client.query("SELECT count(*)::int AS c FROM boss_users");
    if (count.rows[0].c > 0) {
      await client.query("ROLLBACK");
      return { ok: false, status: 403, error: "Setup is already complete. Please log in." };
    }
    const id = `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const hash = await hashPassword(password);
    const res = await client.query(
      `INSERT INTO boss_users (id, username, display_name, role, password_hash, must_change_password)
       VALUES ($1,$2,$3,'manager',$4,FALSE)
       RETURNING id, username, display_name, role, must_change_password`,
      [id, username, displayName.trim(), hash]
    );
    const token = await createSession(client, id);
    await client.query("COMMIT");
    return { ok: true, user: toUser(res.rows[0]), token };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally {
    client.release();
  }
}

export interface LoginContext {
  userAgent?: string;
  deviceToken?: string;
  existingSessionToken?: string;
}

export async function login(
  rawUsername: string, password: string, ip: string, ctx: LoginContext = {}
): Promise<AuthResult> {
  if (!dbConfigured())
    return { ok: false, status: 503, error: "Database is not connected yet. Connect the Neon database in Vercel, then reload." };
  const username = normalizeUsername(rawUsername || "");
  const attemptKey = `${username}|${ip || "unknown"}`;
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const attempt = await client.query(
      "SELECT failures, locked_until FROM boss_login_attempts WHERE attempt_key = $1",
      [attemptKey]
    );
    const lockedUntil = attempt.rows[0]?.locked_until
      ? new Date(attempt.rows[0].locked_until).getTime() : 0;
    if (lockedUntil > Date.now()) {
      const mins = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60000));
      return { ok: false, status: 429, error: `Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
    }
    const res = await client.query(
      `SELECT id, username, display_name, role, password_hash, active, must_change_password
       FROM boss_users WHERE username = $1`,
      [username]
    );
    const row = res.rows[0];
    // Verify against a dummy-shaped hash path too, so unknown usernames
    // take similar time and the error never reveals which part was wrong.
    const passwordOk = row
      ? await verifyPassword(password || "", row.password_hash)
      : await verifyPassword(password || "", "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==");
    if (!row || !passwordOk || row.active !== true) {
      await client.query(
        `INSERT INTO boss_login_attempts (attempt_key, failures, locked_until, updated_at)
         VALUES ($1, 1, NULL, now())
         ON CONFLICT (attempt_key) DO UPDATE SET
           failures = boss_login_attempts.failures + 1,
           locked_until = CASE WHEN boss_login_attempts.failures + 1 >= $2
             THEN now() + ($3 || ' minutes')::interval ELSE NULL END,
           updated_at = now()`,
        [attemptKey, MAX_FAILURES, String(LOCK_MINUTES)]
      );
      return {
        ok: false, status: 401,
        error: row && passwordOk && row.active !== true
          ? "This account is deactivated. Ask the Manager to reactivate it."
          : "Wrong username or password. Please check and try again.",
      };
    }
    await client.query("DELETE FROM boss_login_attempts WHERE attempt_key = $1", [attemptKey]);
    const user = toUser(row);
    const userAgent = ctx.userAgent || "";

    /* ---- Device lock ----
       Staff (Store Keeper / Purchase) can log in only from an approved
       device. The binding is a long-lived httpOnly cookie whose hash is
       stored here; clearing cookies makes a "new device" that the
       Manager must approve. Manager is exempt unless the Manager turns
       the lock on for Managers too (default off). */
    const lockOn = row.role !== "manager" || (await managerDeviceLockOn(client));
    if (!lockOn) {
      const token = await createSession(client, row.id);
      return { ok: true, user, token };
    }

    let device: Record<string, unknown> | null = null;
    if (ctx.deviceToken) {
      const d = await client.query(
        "SELECT * FROM boss_devices WHERE token_hash = $1",
        [hashSessionToken(ctx.deviceToken)]
      );
      if (d.rows[0] && d.rows[0].user_id === row.id) device = d.rows[0];
      // A token belonging to another user / forged token = unknown device.
    }

    if (device && device.status === "approved") {
      await client.query(
        `UPDATE boss_devices SET last_seen_at = now(), last_ip = $2,
           label = $3, user_agent = $4 WHERE id = $1`,
        [device.id, ip || "", deviceLabel(userAgent), userAgent.slice(0, 300)]
      );
      const token = await createSession(client, row.id,
        { deviceId: String(device.id), singleSession: true });
      return { ok: true, user, token };
    }

    if (device && (device.status === "pending" || device.status === "rejected")) {
      // Correct password, unapproved device: blocked + rate-limited.
      const blockKey = `device|${username}|${String(device.id)}|${ip || "unknown"}`;
      const att = await client.query(
        "SELECT failures, locked_until FROM boss_login_attempts WHERE attempt_key = $1",
        [blockKey]);
      const until = att.rows[0]?.locked_until
        ? new Date(att.rows[0].locked_until).getTime() : 0;
      if (until > Date.now()) {
        const mins = Math.max(1, Math.ceil((until - Date.now()) / 60000));
        return { ok: false, status: 429, code: "device_blocked",
          error: `Too many attempts. Please try again after ${mins} minutes, or ask the Manager to approve this device.` };
      }
      await client.query(
        `INSERT INTO boss_login_attempts (attempt_key, failures, locked_until, updated_at)
         VALUES ($1, 1, NULL, now())
         ON CONFLICT (attempt_key) DO UPDATE SET
           failures = boss_login_attempts.failures + 1,
           locked_until = CASE WHEN boss_login_attempts.failures + 1 >= $2
             THEN now() + ($3 || ' minutes')::interval ELSE NULL END,
           updated_at = now()`,
        [blockKey, MAX_FAILURES, String(LOCK_MINUTES)]);
      await client.query(
        "UPDATE boss_devices SET last_seen_at = now(), last_ip = $2 WHERE id = $1",
        [device.id, ip || ""]);
      await notifyManager(client,
        "Blocked login — unapproved device",
        `${user.displayName} (@${username}) tried to log in from an unapproved device (${device.label}, IP ${ip || "?"}). Please approve or reject it from the Staff Users page.`,
        `device-blocked-${device.id}-${new Date().toISOString().slice(0, 13)}`);
      return { ok: false, status: 403, code: "device_blocked",
        error: device.status === "rejected"
          ? "This device has been rejected by the Manager. To log in, ask the Manager to approve this device from the Staff Users page."
          : "This device is not approved. Ask the Manager to approve this device from the Staff Users page — once approved, you can log in from this PC/phone." };
    }

    // Unknown device (no cookie, cleared cookies, or revoked device).
    const approved = await client.query(
      "SELECT count(*)::int AS c FROM boss_devices WHERE user_id = $1 AND status = 'approved'",
      [row.id]);
    if (approved.rows[0].c === 0) {
      // First device ever (or after Manager reset devices): bind this
      // device so factory staff is never locked out on rollout. The
      // Manager is notified and can revoke it from Staff Users.
      const dev = await insertDevice(client, row.id, "approved", ip, userAgent, "first-device");
      await notifyManager(client,
        "Staff device registered (first device)",
        `The first device for ${user.displayName} (@${username}) (${deviceLabel(userAgent)}, IP ${ip || "?"}) has been approved. If this is not a factory PC, revoke it immediately from the Staff Users page.`,
        `device-first-${dev.id}`);
      const token = await createSession(client, row.id,
        { deviceId: dev.id, singleSession: true });
      return { ok: true, user, token, deviceToken: dev.token, code: "device_bound" };
    }
    // Already has an approved device: this new one needs Manager approval.
    const dev = await insertDevice(client, row.id, "pending", ip, userAgent);
    await notifyManager(client,
      "New device approval required",
      `${user.displayName} (@${username}) tried to log in from a new device (${deviceLabel(userAgent)}, IP ${ip || "?"}). Please approve or reject it from the Staff Users page.`,
      `device-pending-${dev.id}`);
    return { ok: false, status: 403, code: "device_pending", deviceToken: dev.token,
      error: "This device is not approved. Ask the Manager to approve this device from the Staff Users page — once approved, you can log in from this PC/phone." };
  } finally {
    client.release();
  }
}

/** Current user from the session cookie, or null. Role comes only from here. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  if (!dbConfigured()) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Retry once on a transient DB error so a busy moment never logs a
  // valid user out (concurrent saves hold row locks briefly).
  for (let attempt = 0; attempt < 3; attempt++) {
    const client = await getPool().connect();
    try {
      await ensureAuthTables(client);
      const res = await client.query(
        `SELECT u.id, u.username, u.display_name, u.role, u.must_change_password
         FROM boss_sessions s JOIN boss_users u ON u.id = s.user_id
         LEFT JOIN boss_devices d ON d.id = s.device_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active = TRUE
           AND (s.device_id IS NULL OR d.status = 'approved')`,
        [hashSessionToken(token)]
      );
      return res.rows[0] ? toUser(res.rows[0]) : null;
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    } finally {
      client.release();
    }
  }
  return null;
}

export async function logout(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || !dbConfigured()) return;
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    await client.query("DELETE FROM boss_sessions WHERE token_hash = $1", [hashSessionToken(token)]);
  } finally {
    client.release();
  }
}

export interface UserRow extends AuthUser { active: boolean; createdAt: string; }

export async function listUsers(): Promise<UserRow[]> {
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const res = await client.query(
      `SELECT id, username, display_name, role, active, must_change_password, created_at
       FROM boss_users ORDER BY created_at ASC`
    );
    return res.rows.map((r) => ({
      ...toUser(r), active: r.active === true,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  } finally {
    client.release();
  }
}

export type SimpleResult = { ok: true } | { ok: false; status: number; error: string };

export async function createStaffUser(
  rawUsername: string, displayName: string, role: Role, tempPassword: string
): Promise<SimpleResult> {
  const username = normalizeUsername(rawUsername || "");
  if (!["store_keeper", "purchase", "manager"].includes(role))
    return { ok: false, status: 400, error: "Select a valid role." };
  const problem = checkNewAccount(username, displayName || "", tempPassword || "");
  if (problem) return { ok: false, status: 400, error: problem };
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const id = `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await client.query(
      `INSERT INTO boss_users (id, username, display_name, role, password_hash, must_change_password)
       VALUES ($1,$2,$3,$4,$5,FALSE)`,
      [id, username, displayName.trim(), role, await hashPassword(tempPassword)]
    );
    return { ok: true };
  } catch (e) {
    if ((e as { code?: string }).code === "23505")
      return { ok: false, status: 409, error: `Username "${username}" is already taken.` };
    throw e;
  } finally {
    client.release();
  }
}

export async function setUserActive(
  actor: AuthUser, userId: string, active: boolean
): Promise<SimpleResult> {
  if (actor.id === userId && !active)
    return { ok: false, status: 400, error: "You cannot deactivate your own account." };
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    if (!active) {
      const managers = await client.query(
        "SELECT count(*)::int AS c FROM boss_users WHERE role='manager' AND active=TRUE AND id <> $1",
        [userId]
      );
      const target = await client.query("SELECT role FROM boss_users WHERE id=$1", [userId]);
      if (!target.rows[0]) return { ok: false, status: 404, error: "User not found." };
      if (target.rows[0].role === "manager" && managers.rows[0].c === 0)
        return { ok: false, status: 400, error: "This is the only active Manager — add another Manager first." };
    }
    const res = await client.query(
      "UPDATE boss_users SET active=$2 WHERE id=$1 RETURNING id", [userId, active]
    );
    if (!res.rows[0]) return { ok: false, status: 404, error: "User not found." };
    if (!active)
      await client.query("DELETE FROM boss_sessions WHERE user_id=$1", [userId]);
    return { ok: true };
  } finally {
    client.release();
  }
}

export async function resetUserPassword(userId: string, tempPassword: string): Promise<SimpleResult> {
  const problem = validatePassword(tempPassword || "");
  if (problem) return { ok: false, status: 400, error: problem };
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const res = await client.query(
      `UPDATE boss_users SET password_hash=$2, must_change_password=FALSE
       WHERE id=$1 RETURNING id`,
      [userId, await hashPassword(tempPassword)]
    );
    if (!res.rows[0]) return { ok: false, status: 404, error: "User not found." };
    await client.query("DELETE FROM boss_sessions WHERE user_id=$1", [userId]);
    return { ok: true };
  } finally {
    client.release();
  }
}

export async function changeOwnPassword(
  user: AuthUser, currentPassword: string, newPassword: string
): Promise<SimpleResult> {
  const problem = validatePassword(newPassword || "");
  if (problem) return { ok: false, status: 400, error: problem };
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const res = await client.query(
      "SELECT password_hash FROM boss_users WHERE id=$1 AND active=TRUE", [user.id]
    );
    if (!res.rows[0] || !(await verifyPassword(currentPassword || "", res.rows[0].password_hash)))
      return { ok: false, status: 401, error: "Current password is wrong." };
    await client.query(
      "UPDATE boss_users SET password_hash=$2, must_change_password=FALSE WHERE id=$1",
      [user.id, await hashPassword(newPassword)]
    );
    // Keep this session, sign out everywhere else.
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    await client.query(
      "DELETE FROM boss_sessions WHERE user_id=$1 AND token_hash <> $2",
      [user.id, token ? hashSessionToken(token) : ""]
    );
    return { ok: true };
  } finally {
    client.release();
  }
}

/* ---------------- Device lock management (Manager) ---------------- */

export interface DeviceRow {
  id: string; userId: string; username: string; displayName: string;
  role: Role; label: string; status: string;
  firstIp: string; lastIp: string; approvedBy: string;
  createdAt: string; approvedAt: string | null; lastSeenAt: string;
}

export async function listDevices(): Promise<{ devices: DeviceRow[]; managerDeviceLock: boolean }> {
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const res = await client.query(
      `SELECT d.*, u.username, u.display_name, u.role
       FROM boss_devices d JOIN boss_users u ON u.id = d.user_id
       ORDER BY CASE d.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1
                WHEN 'rejected' THEN 2 ELSE 3 END, d.created_at DESC`
    );
    return {
      managerDeviceLock: await managerDeviceLockOn(client),
      devices: res.rows.map((r) => ({
        id: String(r.id), userId: String(r.user_id), username: String(r.username),
        displayName: String(r.display_name), role: r.role as Role,
        label: String(r.label || ""), status: String(r.status),
        firstIp: String(r.first_ip || ""), lastIp: String(r.last_ip || ""),
        approvedBy: String(r.approved_by || ""),
        createdAt: new Date(r.created_at).toISOString(),
        approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
        lastSeenAt: new Date(r.last_seen_at).toISOString(),
      })),
    };
  } finally { client.release(); }
}

export async function decideDevice(
  actor: AuthUser, deviceId: string, action: "approve" | "reject" | "revoke"
): Promise<SimpleResult> {
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const cur = await client.query(
      `SELECT d.*, u.username, u.display_name FROM boss_devices d
       JOIN boss_users u ON u.id = d.user_id WHERE d.id = $1`, [deviceId]);
    if (!cur.rows[0]) return { ok: false, status: 404, error: "Device not found." };
    const dev = cur.rows[0];
    if (action === "approve") {
      await client.query(
        `UPDATE boss_devices SET status='approved', approved_by=$2, approved_at=now()
         WHERE id=$1`, [deviceId, actor.username]);
      await client.query(
        "DELETE FROM boss_login_attempts WHERE attempt_key LIKE $1",
        [`device|${dev.username}|${deviceId}|%`]);
    } else if (action === "reject") {
      await client.query(
        "UPDATE boss_devices SET status='rejected' WHERE id=$1", [deviceId]);
      await client.query("DELETE FROM boss_sessions WHERE device_id=$1", [deviceId]);
    } else {
      await client.query(
        "UPDATE boss_devices SET status='revoked' WHERE id=$1", [deviceId]);
      // Revoke = immediate session kill on that device.
      await client.query("DELETE FROM boss_sessions WHERE device_id=$1", [deviceId]);
    }
    await notifyManager(client,
      action === "approve" ? "Device approved"
        : action === "reject" ? "Device rejected" : "Device revoked",
      `The device (${dev.label}) for ${dev.display_name} (@${dev.username}) was ${action}d by ${actor.username}.`,
      `device-${action}-${deviceId}-${Date.now()}`);
    return { ok: true };
  } finally { client.release(); }
}

/** PC badal gaya: saari devices hatao, agla login naya first-device bandhega. */
export async function resetUserDevices(userId: string): Promise<SimpleResult> {
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    const u = await client.query("SELECT username FROM boss_users WHERE id=$1", [userId]);
    if (!u.rows[0]) return { ok: false, status: 404, error: "User not found." };
    await client.query("DELETE FROM boss_sessions WHERE user_id=$1", [userId]);
    await client.query("DELETE FROM boss_devices WHERE user_id=$1", [userId]);
    return { ok: true };
  } finally { client.release(); }
}

/**
 * Manager device lock toggle (default OFF so Manager can work from
 * phone/outside). Turning it ON binds the Manager's current device as
 * approved and signs out other Manager sessions. Recovery if locked
 * out: another Manager approves the new device, or developer resets
 * boss_auth_settings.manager_device_lock in the database.
 */
export async function setManagerDeviceLock(
  actor: AuthUser, enabled: boolean, ctx: LoginContext & { ip?: string } = {}
): Promise<SimpleResult & { deviceToken?: string }> {
  const client = await getPool().connect();
  try {
    await ensureAuthTables(client);
    await client.query(
      `INSERT INTO boss_auth_settings (id, manager_device_lock) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET manager_device_lock = EXCLUDED.manager_device_lock,
         updated_at = now()`, [enabled]);
    if (!enabled) return { ok: true };
    // Bind current device for this Manager so enabling never locks them out here.
    let deviceToken: string | undefined;
    let deviceId: string | null = null;
    if (ctx.deviceToken) {
      const d = await client.query(
        "SELECT * FROM boss_devices WHERE token_hash=$1 AND user_id=$2",
        [hashSessionToken(ctx.deviceToken), actor.id]);
      if (d.rows[0]) {
        deviceId = String(d.rows[0].id);
        await client.query(
          `UPDATE boss_devices SET status='approved', approved_by=$2, approved_at=now(),
             last_seen_at=now(), last_ip=$3 WHERE id=$1`,
          [deviceId, actor.username, ctx.ip || ""]);
      }
    }
    if (!deviceId) {
      const dev = await insertDevice(client, actor.id, "approved",
        ctx.ip || "", ctx.userAgent || "", actor.username);
      deviceId = dev.id; deviceToken = dev.token;
    }
    // Attach current session to this device; sign out other Manager sessions.
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) {
      await client.query(
        "UPDATE boss_sessions SET device_id=$2 WHERE token_hash=$1",
        [hashSessionToken(token), deviceId]);
      await client.query(
        "DELETE FROM boss_sessions WHERE user_id=$1 AND token_hash <> $2",
        [actor.id, hashSessionToken(token)]);
    }
    return { ok: true, deviceToken };
  } finally { client.release(); }
}
