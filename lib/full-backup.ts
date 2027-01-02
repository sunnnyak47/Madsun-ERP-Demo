import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { finished } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import type { PoolClient } from "pg";
import { ensureAlertTables } from "./alerts";
import { ensureAuthTables } from "./auth";
import { getPool } from "./db";
import { ensureErrorTable } from "./monitoring";
import { ensurePhotoTables } from "./photos";
import { ensurePoSentTable } from "./po-send";
import { healthCheck, writeAudit } from "./server-state";

/**
 * Desktop app ka poora backup: hisaab, staff login, photo, audit log, sab ek file mein.
 * (Website wala JSON backup sirf factory ka data rakhta hai.)
 * File = gzip kiye hue JSON lines: pehli line header, phir har row, aakhri line ginti + sha256.
 * Kisi bhi computer par chalti hai, Mac ho ya Windows.
 */
const FORMAT = "madsun-full-backup", FORMAT_VERSION = 1, KEEP_DAYS = 30;
/** Login session doosre computer par nahi jaate; snapshot andar ke data ki hi copy hain. */
const SKIP = new Set(["boss_sessions", "boss_login_attempts", "boss_backup_snapshots"]);
const AUTO = /^madsun-auto-\d{4}-\d{2}-\d{2}-\d{6}\.madsun$/;
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

const dataDir = () => {
  const dir = process.env.MADSUN_DATA_DIR;
  if (!dir) throw new Error("Full backup works only in the desktop app.");
  return dir;
};
export const backupDir = () => path.join(dataDir(), "backups");
const settingsFile = () => path.join(dataDir(), "settings.json");

interface Settings { secondFolder?: string; lastVersion?: string; secondError?: string; secondAt?: string }
async function readSettings(): Promise<Settings> {
  try { return JSON.parse(await readFile(settingsFile(), "utf8")) as Settings; } catch { return {}; }
}
async function saveSettings(change: Settings) {
  const next = { ...await readSettings(), ...change };
  await writeFile(settingsFile() + ".part", JSON.stringify(next), { mode: 0o600 });
  await rename(settingsFile() + ".part", settingsFile());
}

async function ensureAll() {
  await healthCheck();
  const client = await getPool().connect();
  try { await ensureAuthTables(client); } finally { client.release(); }
  await ensurePhotoTables(); await ensureAlertTables(); await ensureErrorTable(); await ensurePoSentTable();
}

async function tableColumns(client: PoolClient): Promise<Record<string, string[]>> {
  const r = await client.query(
    `SELECT c.table_name AS t, c.column_name AS c FROM information_schema.columns c
     JOIN information_schema.tables b ON b.table_schema = c.table_schema AND b.table_name = c.table_name
     WHERE c.table_schema = 'public' AND b.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.ordinal_position`);
  const out: Record<string, string[]> = {};
  for (const x of r.rows) if (!SKIP.has(x.t)) (out[x.t] ??= []).push(x.c);
  return out;
}

/** readline in do nishaan ko bhi nayi line maanta hai. */
const oneLine = (json: string) => json.replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

const stamp = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

async function writeBackup(file: string) {
  const client = await getPool().connect();
  const part = `${file}.${randomUUID().slice(0, 8)}.part`;
  const gz = createGzip(), out = createWriteStream(part, { mode: 0o600 });
  gz.on("error", (e) => out.destroy(e));
  out.on("error", (e) => gz.destroy(e));
  const done = finished(gz.pipe(out));
  done.catch(() => undefined); // neeche await hota hai
  const hash = createHash("sha256");
  let rows = 0;
  const line = async (text: string, counted = true) => {
    if (counted) hash.update(text + "\n");
    if (gz.destroyed) { await done; throw new Error("Backup file could not be written."); }
    if (!gz.write(text + "\n")) await Promise.race([new Promise((r) => gz.once("drain", r)), done]);
  };
  try {
    // Ek hi pal ki tasveer: beech mein koi entry save kare to bhi backup mila hua rahega.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tables = await tableColumns(client);
    await line(JSON.stringify({ format: FORMAT, formatVersion: FORMAT_VERSION,
      appVersion: process.env.MADSUN_APP_VERSION || "", createdAt: new Date().toISOString(), tables }));
    for (const t of Object.keys(tables)) {
      const batch = t === "boss_document_photos" ? 5 : 500;
      await client.query(`DECLARE bk NO SCROLL CURSOR FOR SELECT row_to_json(x)::text AS j FROM public.${ident(t)} x`);
      for (;;) {
        const r = await client.query(`FETCH ${batch} FROM bk`);
        for (const x of r.rows) { rows++; await line(`${JSON.stringify(t)}\t${oneLine(x.j)}`); }
        if (r.rows.length < batch) break;
      }
      await client.query("CLOSE bk");
    }
    await client.query("COMMIT");
    await line(JSON.stringify({ end: true, rows, sha256: hash.digest("hex") }), false);
    gz.end(); await done;
    const fh = await open(part, "r+");
    try { await fh.sync(); } finally { await fh.close(); }
    await scan(part); // likhne ke baad wapas padh kar milao
    await rename(part, file);
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    gz.destroy(); out.destroy();
    await unlink(part).catch(() => undefined);
    throw e;
  } finally { client.release(); }
}

interface Header { format: string; formatVersion: number; appVersion: string; createdAt: string; tables: Record<string, string[]> }
const BAD = "This backup file is damaged or incomplete. Nothing was changed.";

/** File ko line-line padhta hai; aakhir mein ginti aur sha256 milata hai. */
async function scan(file: string, onRow?: (table: string, json: string) => Promise<void>, onHeader?: (h: Header) => Promise<void>) {
  const src = createReadStream(file), gun = createGunzip();
  src.on("error", (e) => gun.destroy(e));
  const lines = createInterface({ input: src.pipe(gun), crlfDelay: Infinity });
  const hash = createHash("sha256");
  let header: Header | null = null, rows = 0, ended = false, streamError: unknown = null;
  gun.on("error", (e) => { streamError = e; lines.close(); });
  try {
    for await (const text of lines) {
      if (ended) throw new Error(BAD);
      if (!header) {
        try { header = JSON.parse(text) as Header; } catch { throw new Error("This is not a Madsun backup file."); }
        if (header.format !== FORMAT || !header.tables) throw new Error("This is not a Madsun backup file.");
        if (header.formatVersion > FORMAT_VERSION) throw new Error("This backup is from a newer app. Update this app first.");
        hash.update(text + "\n");
        await onHeader?.(header);
        continue;
      }
      if (text.startsWith("{")) {
        const end = JSON.parse(text) as { rows: number; sha256: string };
        if (end.rows !== rows || end.sha256 !== hash.digest("hex")) throw new Error(BAD);
        ended = true; continue;
      }
      const tab = text.indexOf("\t");
      if (tab < 0) throw new Error(BAD);
      hash.update(text + "\n"); rows++;
      await onRow?.(JSON.parse(text.slice(0, tab)) as string, text.slice(tab + 1));
    }
  } catch (e) {
    // kati hui ya kharab gzip: zlib ka angrezi code user ko mat dikhao
    if (!String((e as { code?: string }).code ?? "").startsWith("Z_")) throw e;
    streamError = e;
  } finally { src.destroy(); gun.destroy(); }
  if (streamError && !header) throw new Error("This is not a Madsun backup file.");
  if (streamError || !header || !ended) throw new Error(BAD);
  return { header, rows };
}

async function stateMark(): Promise<string> {
  // audit log har save, login aur photo par badhta hai
  const r = await getPool().query("SELECT COALESCE(max(id), 0)::text AS v FROM boss_audit_log");
  return r.rows[0].v as string;
}

async function copySecond(file: string) {
  const { secondFolder } = await readSettings();
  if (!secondFolder) return;
  try {
    const target = path.join(secondFolder, path.basename(file));
    await copyFile(file, target + ".part");
    await scan(target + ".part");
    await rename(target + ".part", target);
    await saveSettings({ secondError: "", secondAt: new Date().toISOString() });
  } catch {
    await saveSettings({ secondError: "The last backup could not be copied to the second folder. Is the pen drive connected?" });
  }
}

let running: Promise<unknown> = Promise.resolve();
/** Do backup ek saath kabhi nahi. */
function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const next = running.then(fn, fn);
  running = next.catch(() => undefined);
  return next;
}

export const makeBackup = (kind: "auto" | "manual" | "before-restore", actor: string) => oneAtATime(async () => {
  await mkdir(backupDir(), { recursive: true, mode: 0o700 });
  await ensureAll();
  const mark = await stateMark();
  const file = path.join(backupDir(), `madsun-${kind}-${stamp()}.madsun`);
  await writeBackup(file);
  await saveSettings({ lastVersion: mark });
  await copySecond(file);
  if (kind === "auto") {
    // Sirf apne aap bane purane backup hatte hain; haath se bane kabhi nahi.
    // Aakhri 10, aur uske pehle har din ka aakhri wala, 30 din tak.
    const auto = (await readdir(backupDir())).filter((f) => AUTO.test(f)).sort().reverse();
    const days = new Map<string, string>();
    for (const f of auto) if (!days.has(f.slice(12, 22))) days.set(f.slice(12, 22), f);
    const keep = new Set([...auto.slice(0, 10), ...[...days.values()].slice(0, KEEP_DAYS)]);
    for (const f of auto.filter((x) => !keep.has(x))) await unlink(path.join(backupDir(), f)).catch(() => undefined);
  } else await writeAudit(actor, "full_backup", "state", `Full backup saved: ${path.basename(file)}`);
  return path.basename(file);
});

/** Roz ek, aur app band hote waqt agar kuch badla ho. */
export async function autoBackup(closing: boolean): Promise<string | null> {
  const files = (await readdir(backupDir()).catch(() => [] as string[])).filter((f) => AUTO.test(f)).sort();
  const today = stamp().slice(0, 10);
  const doneToday = files.some((f) => f.includes(today));
  if (closing ? (await readSettings()).lastVersion === await stateMark() && doneToday : doneToday) return null;
  return makeBackup("auto", "system");
}

export async function backupStatus() {
  const names = (await readdir(backupDir()).catch(() => [] as string[])).filter((f) => f.endsWith(".madsun"));
  const files = await Promise.all(names.map(async (name) => {
    const s = await stat(path.join(backupDir(), name));
    return { name, path: path.join(backupDir(), name), size: s.size, at: s.mtime.toISOString() };
  }));
  const s = await readSettings();
  return { folder: backupDir(), files: files.sort((a, b) => b.at.localeCompare(a.at)),
    secondFolder: s.secondFolder || "", secondError: s.secondError || "", secondAt: s.secondAt || "" };
}

export async function setSecondFolder(folder: string) {
  if (folder) {
    if (path.resolve(folder) === path.resolve(backupDir())) throw new Error("Choose a different folder, best on a pen drive or second disk.");
    const test = path.join(folder, `.madsun-test-${randomUUID()}`);
    try { await writeFile(test, "ok"); await unlink(test); } catch { throw new Error("This folder cannot be written to. Choose another one."); }
  }
  await saveSettings({ secondFolder: folder, secondError: "", secondAt: "" });
}

/** Poora data badalta hai. Ya sab wapas aata hai, ya kuch nahi badalta. */
export async function restoreFull(file: string, actor: string, keepCurrent: boolean) {
  if (!path.isAbsolute(file) || !file.endsWith(".madsun")) throw new Error("Choose a file that ends with .madsun");
  await stat(file).catch(() => { throw new Error("The backup file was not found."); });
  await scan(file); // pehle poori file jaancho
  await ensureAll();
  const safety = keepCurrent ? await makeBackup("before-restore", actor) : null;
  return oneAtATime(async () => {
    // Usi pal alert ya koi screen data padh rahi ho to Postgres ek ko rok deta hai: poora kaam dobara karo.
    for (let attempt = 1; ; attempt++) {
      try { return await restoreOnce(file, actor, safety); }
      catch (e) {
        if (attempt >= 8 || !["40P01", "55P03"].includes((e as { code?: string }).code ?? "")) throw e;
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  });
}

async function restoreOnce(file: string, actor: string, safety: string | null) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    const here = await tableColumns(client);
    const counts: Record<string, number> = {};
    let tables: Record<string, string[]> = {}, table = "", batch: string[] = [], size = 0;
    const flush = async () => {
      if (!batch.length) return;
      const cols = tables[table].map(ident).join(",");
      await client.query(
        `INSERT INTO public.${ident(table)} (${cols})
         SELECT ${cols} FROM json_populate_recordset(NULL::public.${ident(table)}, $1::json)`, [`[${batch.join(",")}]`]);
      counts[table] = (counts[table] ?? 0) + batch.length;
      batch = []; size = 0;
    };
    const { header } = await scan(file, async (t, json) => {
      if (t !== table) { await flush(); table = t; }
      if (!tables[t]) throw new Error(BAD);
      batch.push(json); size += json.length;
      if (batch.length >= 500 || size > 8_000_000) await flush();
    }, async (h) => {
      tables = h.tables;
      for (const [t, cols] of Object.entries(tables))
        if (!here[t] || cols.some((c) => !here[t].includes(c)))
          throw new Error("This backup is from a newer app. Update this app first.");
      await client.query("SET LOCAL session_replication_role = replica"); // rishte poori file ke baad milte hain
      await client.query(`TRUNCATE ${Object.keys(here).map((t) => `public.${ident(t)}`).join(",")} RESTART IDENTITY CASCADE`);
    });
    await flush();
    for (const t of Object.keys(tables)) {
      const n = (await client.query(`SELECT count(*)::int AS n FROM public.${ident(t)}`)).rows[0].n as number;
      if (n !== (counts[t] ?? 0)) throw new Error(BAD);
    }
    const seqs = await client.query(
      `SELECT table_name AS t, column_name AS c, pg_get_serial_sequence('public.' || quote_ident(table_name), column_name) AS s
       FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'`);
    for (const q of seqs.rows) if (q.s)
      await client.query(`SELECT setval($1::regclass, COALESCE((SELECT max(${ident(q.c)}) FROM public.${ident(q.t)}), 0) + 1, false)`, [q.s]);
    // Naye computer par Manager khud band na ho jaye: device lock dobara chalu karna hoga.
    await client.query("UPDATE boss_auth_settings SET manager_device_lock = FALSE");
    await client.query("COMMIT");
    await writeAudit(actor, "full_restore", "state", `Full backup of ${header.createdAt} restored from ${path.basename(file)}`);
    return { createdAt: header.createdAt, safety };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* closed */ }
    throw e;
  } finally { client.release(); }
}
