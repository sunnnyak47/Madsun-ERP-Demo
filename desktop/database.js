"use strict";
/** App ke andar ka PostgreSQL: pehli baar banata hai, phir kholta aur band karta hai. */
const { execFile } = require("node:child_process");
const { createHash, randomBytes } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const exe = (n) => process.platform === "win32" ? `${n}.exe` : n;
const run = (file, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 120000, windowsHide: true, ...opts }, (error, stdout, stderr) =>
    error ? reject(Object.assign(error, { output: `${stdout}\n${stderr}` })) : resolve(stdout));
});
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once("error", reject);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/**
 * Windows par PostgreSQL Hindi/Punjabi naam wale folder nahi khol sakta (user ka naam hi waisa ho to sab kuch usi mein hai).
 * Isliye ProgramData mein English naam ka junction, jo asli folder par hi jaata hai. Data aur uski permission wahin rehti hai.
 */
function plainPath(real) {
  if (process.platform !== "win32" || /^[\x20-\x7e]*$/.test(real)) return real;
  const home = path.join(process.env.ProgramData || "C:\\ProgramData", "MadsunERP");
  const link = path.join(home, createHash("sha256").update(real.toLowerCase()).digest("hex").slice(0, 16));
  const same = () => { try { return fs.realpathSync.native(link).toLowerCase() === fs.realpathSync.native(real).toLowerCase(); } catch { return false; } };
  if (same()) return link;
  fs.mkdirSync(home, { recursive: true });
  try { if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link); } catch { /* pehle se nahi tha */ }
  fs.symlinkSync(real, link, "junction");
  if (!same()) throw new Error("The path to the data folder could not be prepared.");
  return link;
}

const tail = (f) => { try { return fs.readFileSync(f, "utf8").slice(-1500).trim(); } catch { return ""; } };

class Database {
  constructor({ binDir, dataDir }) {
    fs.mkdirSync(dataDir, { recursive: true });
    binDir = path.join(plainPath(path.dirname(binDir)), path.basename(binDir));
    dataDir = plainPath(dataDir);
    this.bin = (n) => path.join(binDir, exe(n));
    this.dir = path.join(dataDir, "database");
    this.secret = path.join(dataDir, "database.key");
    this.log = path.join(dataDir, "logs", "database.log");
    this.env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, LC_ALL: "C" };
  }

  async create() {
    const password = randomBytes(32).toString("hex");
    const fresh = `${this.dir}.new`;
    // Pehli shuruaat beech mein ruk gayi thi: adhoora folder hatao, usme koi data nahi hota.
    fs.rmSync(fresh, { recursive: true, force: true });
    fs.writeFileSync(this.secret, password, { mode: 0o600 });
    await run(this.bin("initdb"), ["-D", fresh, "-U", "madsun", "--pwfile", this.secret, "--auth=scram-sha-256",
      "--encoding=UTF8", "--locale=C", "--data-checksums"], { env: this.env });
    fs.appendFileSync(path.join(fresh, "postgresql.conf"), [
      "", "# Madsun ERP", "listen_addresses = '127.0.0.1'", "unix_socket_directories = ''", "max_connections = 20",
      "timezone = 'UTC'", "log_timezone = 'UTC'", "log_min_messages = warning", "shared_buffers = 128MB",
      // Bijli chali jaye to bhi save hui entry disk par pakki ho.
      "fsync = on", "synchronous_commit = on", "full_page_writes = on",
      // Mac par sirf fsync_writethrough, Windows par fsync (FlushFileBuffers) disk ki apni cache bhi khaali karwata hai.
      ...({ darwin: ["wal_sync_method = fsync_writethrough"], win32: ["wal_sync_method = fsync"] }[process.platform] ?? []), "",
    ].join("\n"));
    // Windows par antivirus nayi files ko kuch pal pakad leta hai.
    for (let i = 0; ; i++) {
      try { fs.renameSync(fresh, this.dir); break; }
      catch (e) { if (i >= 20 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e; await new Promise((r) => setTimeout(r, 500)); }
    }
  }

  async running() {
    try { await run(this.bin("pg_ctl"), ["status", "-D", this.dir], { env: this.env }); return true; } catch { return false; }
  }

  async start() {
    fs.mkdirSync(path.dirname(this.log), { recursive: true });
    if (!fs.existsSync(path.join(this.dir, "PG_VERSION"))) {
      if (fs.existsSync(this.dir)) throw new Error("The database folder is incomplete. It was not touched.");
      await this.create();
    } else if (!fs.existsSync(this.secret)) throw new Error("The file database.key is missing from the data folder.");
    // Pichhli baar app achanak band hui to database chalta reh sakta hai.
    if (await this.running()) await this.stop();
    try { if (fs.statSync(this.log).size > 5_000_000) fs.renameSync(this.log, `${this.log}.old`); } catch { /* pehli baar */ }
    this.port = await freePort();
    // Pipe nahi, file: warna pg_ctl ke baad bhi database iske pipe ko pakde rakhta hai.
    const note = path.join(path.dirname(this.log), "database-start.log"), out = fs.openSync(note, "w");
    await new Promise((resolve, reject) => {
      const { spawn } = require("node:child_process");
      const p = spawn(this.bin("pg_ctl"), ["start", "-D", this.dir, "-l", this.log, "-w", "-t", "90", "-o", `-p ${this.port}`],
        { env: this.env, stdio: ["ignore", out, out], windowsHide: true });
      p.once("error", reject);
      p.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`The database did not start (code ${code}).\n${tail(note)}\n${tail(this.log)}`)));
    }).finally(() => fs.closeSync(out));
    const password = fs.readFileSync(this.secret, "utf8").trim();
    return `postgres://madsun:${password}@127.0.0.1:${this.port}/postgres?sslmode=disable`;
  }

  async stop() {
    await run(this.bin("pg_ctl"), ["stop", "-D", this.dir, "-m", "fast", "-w", "-t", "60"], { env: this.env })
      .catch(async (e) => { if (await this.running()) throw e; });
  }
}
module.exports = { Database, freePort };
