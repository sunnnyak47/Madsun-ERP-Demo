/**
 * Install ki hui app ko asli user ki tarah chalata hai. Mac aur Windows dono.
 * MADSUN_EXE = app ki file, MADSUN_OUT = screenshot ka folder. Port 47615 aur 3100 khaali hone chahiye.
 */
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { cp } from "node:fs/promises"; // cpSync Windows par Hindi naam bigaad deta hai
import { createServer, request } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { _electron } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "../.."), win32 = process.platform === "win32";
let exe = process.env.MADSUN_EXE;
const out = path.resolve(process.env.MADSUN_OUT || os.tmpdir());
mkdirSync(out, { recursive: true });
const base = mkdtempSync(path.join(os.tmpdir(), "madsun test ")); // naam mein space jaan-boojh kar
const H = "http://127.0.0.1:47615", wait = (ms) => new Promise((r) => setTimeout(r, ms)), started = Date.now();
let failed = 0;
const ok = (n, v, x = "") => { console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s ${v ? "PASS" : "FAIL"} ${n} ${v ? "" : JSON.stringify(x)?.slice(0, 600)}`); if (!v) failed++; };
const dataDir = (name) => { const d = path.join(base, name); mkdirSync(d, { recursive: true }); return d; };
const run = promisify(execFile);

async function open(dir, url, before) {
  const app = await _electron.launch({ executablePath: exe, timeout: 90000, env: { ...process.env, MADSUN_TEST_DATA_DIR: dir } });
  await before?.(app);
  const win = await app.firstWindow();
  try { await win.waitForURL(url, { timeout: 120000 }); }
  catch (e) { try { console.log(readFileSync(path.join(dir, "logs/app.log"), "utf8").slice(-3000)); } catch { /* log nahi bana */ } throw e; }
  return { app, win };
}
const START = /47615\/(login)?$/;
async function setup(win) {
  const i = win.locator("input");
  await i.nth(0).fill("Demo Manager"); await i.nth(1).fill("manager"); await i.nth(2).fill("demo1234"); await i.nth(3).fill("demo1234");
  await win.click("button.auth-btn"); await win.waitForSelector(".sidebar", { timeout: 40000 });
}
async function login(win) {
  if (!/login/.test(win.url())) return;
  const i = win.locator("input");
  await i.nth(0).fill("manager"); await i.nth(1).fill("demo1234");
  await win.click("form button"); await win.waitForSelector(".sidebar", { timeout: 40000 });
}
const call = (win, u, b) => win.evaluate(async ([u, b]) => {
  const r = await fetch(u, { method: b ? "POST" : "GET", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
}, [u, b]);
const db = async (w) => (await call(w, "/api/state")).j.db;
const sum = (x) => createHash("sha256").update(JSON.stringify(x, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)).digest("hex").slice(0, 12);

/** [pid, command] */
function processes() {
  const text = win32
    ? execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.ExecutablePath) $($_.CommandLine)\" }"], { maxBuffer: 1e8 }).toString()
    : execFileSync("ps", ["-axo", "pid,command"]).toString();
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => [parseInt(l, 10), l]);
}
const appRoot = win32 ? path.dirname(exe) : exe.split("/Contents/")[0];
const ours = () => processes().filter(([pid, l]) => pid !== process.pid && l.includes(appRoot) && !/app-check/.test(l));
function outside(pids) {
  if (win32) {
    // "  TCP  apna:port  bahar:port  ESTABLISHED  pid"; LISTENING ka bahar 0.0.0.0:0 hota hai
    return execFileSync("netstat", ["-ano"]).toString().split(/\r?\n/).filter((l) => { const c = l.trim().split(/\s+/);
      return c[0] === "TCP" && pids.includes(Number(c.at(-1))) && !/^(127\.|\[::1\]|0\.0\.0\.0:|\[::\]:)/.test(c[2]); });
  }
  let t = ""; try { t = execFileSync("lsof", ["-nP", "-a", "-i", "-p", pids.join(",")]).toString(); } catch (e) { t = String(e.stdout); }
  return t.split("\n").slice(1).filter((l) => l && !/127\.0\.0\.1|\[::1\]/.test(l));
}

/** HTTP wale flow test bina badle isi app ke server par. */
async function proxy(app, win) {
  const k = app.evaluate(({ session }) => new Promise((r) => session.defaultSession.webRequest.onSendHeaders((d) => { if (d.requestHeaders["x-madsun-app"]) r(d.requestHeaders["x-madsun-app"]); })));
  await wait(300); await call(win, "/api/health");
  const key = await k;
  const s = createServer((q, a) => {
    const p = request({ host: "127.0.0.1", port: 47615, path: q.url, method: q.method, headers: { ...q.headers, "x-madsun-app": key } }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a); });
    q.pipe(p); p.on("error", () => a.destroy());
  });
  await new Promise((r) => s.listen(3100, r));
  return s;
}

async function main() {
  console.log(os.version(), os.release(), os.arch(), exe);
  const one = dataDir("one"), two = dataDir("two"), usb = dataDir("usb");
  let t = Date.now(), { app, win } = await open(one, /setup/);
  ok(`pehli baar khula: ${((Date.now() - t) / 1000).toFixed(1)}s`, true);
  const errs = [];
  win.on("pageerror", (e) => errs.push(e.message)); win.on("console", (m) => m.type() === "error" && errs.push(`${m.text()} ${win.url()}`));
  await win.screenshot({ path: path.join(out, "1-setup.png") });
  await setup(win); ok("login bana", true);
  ok("doosra program server nahi khol sakta", (await fetch(H + "/login")).status === 403);
  ok("window se internet band", await win.evaluate(() => fetch("https://example.com").then(() => false, () => true)));

  const P = await proxy(app, win);
  for (const f of ["api", "plan-api", "trial-api"]) {
    const r = await run(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(here, "flows", `${f}.mjs`)], { cwd: root, env: { ...process.env, S: base }, timeout: 300000 }).catch((e) => e);
    const x = (r.stdout || "") + (r.stderr || "");
    ok(`kaam ka chakkar ${f}: ${(x.match(/PASS/g) || []).length} pass`, !/FAIL|Error/.test(x) && /PASS/.test(x), x.split("\n").filter((l) => /FAIL|Error/.test(l)).slice(0, 4).join(" | ") || x.slice(0, 400));
  }
  P.close();
  await win.goto(H + "/"); await login(win); await win.waitForSelector(".sidebar");
  await call(win, "/api/admin", { action: "factory-live", live: false, confirm: "DEMO MODE" });
  ok("demo wapas", (await call(win, "/api/state", { reset: true, confirm: "RESET", niche: "forging" })).s === 200);
  await win.goto(H + "/"); await win.waitForSelector(".sidebar"); await wait(1500); errs.length = 0;
  await win.screenshot({ path: path.join(out, "2-dashboard.png") });
  const links = await win.$$eval("nav a", (a) => [...new Set(a.map((x) => x.getAttribute("href")))]), bad = [];
  for (const l of links) {
    await win.click(`nav a[href="${l}"]`); await win.waitForTimeout(500);
    const x = await win.innerText("main"), m = x.match(/application error|something went wrong|could not reach|\bNaN\b|\bundefined\b/i);
    if (x.length < 60 || m) bad.push([l, m?.[0], x.length]);
  }
  ok(`${links.length} screens`, links.length > 20 && !bad.length, bad);
  ok("screen par koi error nahi", !errs.length, errs.slice(0, 4));
  await win.click('nav a[href="/job-cards"]'); await wait(900); await win.screenshot({ path: path.join(out, "3-job-cards.png") });
  ok("Hindi, Punjabi font", (await win.evaluate(async () => {
    await Promise.all([document.fonts.load('16px "Noto Sans Devanagari"', "हिन्दी"), document.fonts.load('16px "Noto Sans Gurmukhi"', "ਪੰਜਾਬੀ"), document.fonts.load("16px Inter", "₹A")]);
    return [...document.fonts].filter((f) => f.status === "loaded").length; })) >= 4);

  // Edit: 7 chhoti window, Hindi/Punjabi naam; phir confirm wali window
  await win.click('nav a[href="/items"]'); await win.waitForSelector("main table button:has-text('Edit')");
  const code = (await win.innerText("main table tbody tr td")).trim(), name = "हुक ਹੁੱਕ \u2028 \"2\" ton";
  const answers = (async () => { for (let n = 0; n < 7; n++) {
    const p = await app.waitForEvent("window", { timeout: 30000 });
    await p.waitForFunction(() => document.getElementById("message").textContent); await p.waitForTimeout(250);
    if (n === 0) { await p.screenshot({ path: path.join(out, "4-prompt.png") }); await p.fill("#value", name); }
    await p.click("button[type=submit]").catch(() => undefined);
  } })();
  await win.locator("main table button:has-text('Edit')").first().click({ noWaitAfter: true });
  await answers; await win.waitForTimeout(2000);
  ok("Edit ki 7 window, Hindi naam save", (await db(win)).items.find((i) => i.code === code)?.name === name);
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (_w, o) => { globalThis.asked = o.message; return globalThis.reply ?? 1; }; });
  const gone = async () => { const q = await app.evaluate(() => globalThis.asked || ""); return (await db(win)).items.some((i) => i.deleted && q.includes(i.name)); };
  const press = async () => { await win.locator("main table button:has-text('Deactivate')").first().click({ noWaitAfter: true }); await win.waitForTimeout(1500); };
  await press(); const kept = !(await gone());
  await app.evaluate(() => { globalThis.reply = 0; }); await press();
  ok("confirm: Cancel par kuch nahi, OK par kaam", kept && await gone(), [kept, await app.evaluate(() => globalThis.asked)]);

  const d = await db(win);
  const ph = await win.evaluate(async (id) => {
    const c = document.createElement("canvas"); c.width = c.height = 300; const g = c.getContext("2d");
    for (let i = 0; i < 3000; i++) { g.fillStyle = `hsl(${i * 7},80%,50%)`; g.fillRect(Math.random() * 300, Math.random() * 300, 9, 9); }
    const f = new FormData(); f.append("docType", "grn"); f.append("docId", id); f.append("photo", new File([await new Promise((r) => c.toBlob(r, "image/jpeg"))], "a.jpg", { type: "image/jpeg" }));
    const r = await fetch("/api/photos", { method: "POST", body: f }); return { s: r.status, j: await r.json() };
  }, d.grns[0].id);
  const photoSum = (w) => w.evaluate(async (id) => { const r = await fetch("/api/photos/" + id); return `${r.status}:${[...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))]}`; }, ph.j.photo?.id);
  const photo = await photoSum(win); ok("photo", ph.s === 200 && photo.startsWith("200"), ph);
  const pdf = await win.evaluate(async (id) => { const r = await fetch(`/api/po/${id}/pdf`); return [r.status, new TextDecoder().decode((await r.arrayBuffer()).slice(0, 5))]; }, d.pos[0].id);
  ok("PO PDF", pdf[0] === 200 && pdf[1] === "%PDF-", pdf);
  await win.goto(`${H}/print/invoice/${d.dispatches.at(-1).id}`); await wait(1500);
  await win.screenshot({ path: path.join(out, "5-invoice.png") });
  const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({ pageSize: "A4", printBackground: true })).toString("base64"));
  writeFileSync(path.join(out, "invoice.pdf"), Buffer.from(b64, "base64")); ok("invoice PDF", b64.length > 20000, b64.length);
  const list = ours(), ext = outside(list.map(([p]) => p));
  ok(`${list.length} process, bahar ka koi connection nahi`, list.length > 3 && !ext.length, ext);

  // entry save, phir turant sab kuch zabardasti band (bijli jaane jaisa)
  await win.goto(H + "/items"); await win.waitForSelector("main table tbody tr"); await wait(1500);
  await win.locator("label:has-text('Item Code') input").fill("CRASH-1"); await win.locator("label:has-text('Item Name') input").fill("Crash test");
  const saved = win.waitForResponse((x) => x.url().endsWith("/api/state") && x.request().method() === "POST");
  await win.click("button:has-text('Add Item')");
  ok("entry save", (await saved).status() === 200);
  const before = sum(await db(win));
  void win.evaluate(() => { void fetch("/api/desktop/backup", { method: "POST", headers: { "content-type": "application/json" }, body: '{"action":"now"}' }); }).catch(() => undefined);
  await wait(120);
  for (const [p] of ours()) try { process.kill(p, "SIGKILL"); } catch { /* gaya */ }
  await wait(3000);
  ({ app, win } = await open(one, START)); await login(win);
  ok("achanak band ke baad data poora wahi", sum(await db(win)) === before);
  const mainPid = await app.evaluate(() => process.pid); // Windows par app.process() sirf launcher hai
  console.log("     main", mainPid, "launcher", app.process().pid);
  process.kill(mainPid, "SIGKILL"); await wait(3000);
  console.log("     bacha hua:", ours().map(([p, l]) => `${p} ${l.match(/--type=\S+|postgres\S*/)?.[0] ?? "main"}`).join(", ").slice(0, 400));
  ({ app, win } = await open(one, START)); await login(win);
  ok("sirf app mari, database chalta raha: tab bhi khula", sum(await db(win)) === before);

  // backup, doosri copy, naya computer
  await call(win, "/api/desktop/backup", { action: "folder", path: usb });
  const bk = await call(win, "/api/desktop/backup", { action: "now" });
  ok("backup aur doosri copy", bk.s === 200 && readdirSync(usb).includes(bk.j.file), bk);
  await win.goto(H + "/admin"); await wait(1500); await win.screenshot({ path: path.join(out, "6-backup.png") });
  await app.close(); await wait(1500);
  ok("band hone par kuch chalta nahi raha", !ours().length, ours().map(([, l]) => l.slice(0, 200)));

  ({ app, win } = await open(two, /setup/));
  const file = path.join(usb, bk.j.file), raw = readFileSync(file), hurt = Buffer.from(raw); hurt[Math.floor(raw.length * 0.6)] ^= 0xff;
  writeFileSync(path.join(usb, "bad.madsun"), hurt);
  const no = await call(win, "/api/desktop/backup", { action: "restore", path: path.join(usb, "bad.madsun"), confirm: "RESTORE" });
  ok(`kharab file nahi li: ${no.j.error}`, no.s === 400);
  const rs = await call(win, "/api/desktop/backup", { action: "restore", path: file, confirm: "RESTORE" }); ok("naye computer par wapas", rs.s === 200, rs);
  await app.close(); ({ app, win } = await open(two, /login/)); await login(win);
  ok("data aur photo bilkul wahi", sum(await db(win)) === before && await photoSum(win) === photo);
  const mac = await call(win, "/api/desktop/backup", { action: "restore", path: path.join(here, "mac-backup.madsun"), confirm: "RESTORE" });
  ok("Mac par bana backup yahan khula", mac.s === 200, mac);
  await app.close(); ({ app, win } = await open(two, /login/)); await login(win);
  ok("Mac ka data dikha", (await db(win)).items.some((i) => /हुक ਹੁੱਕ/.test(i.name)));
  await app.close();

  // ghadi galat
  const clock = path.join(two, "clock.json"), future = JSON.stringify({ lastSeen: Date.now() + 5 * 86400000 });
  const mock = (reply) => (a) => a.evaluate(({ dialog }, r) => { dialog.showMessageBox = async (_w, o) => { globalThis.clockAsked = o; return { response: r }; }; }, reply);
  writeFileSync(clock, future);
  ({ app, win } = await open(two, START, mock(1)));
  const asked = await app.evaluate(() => globalThis.clockAsked);
  ok("galat tareekh par poochha, haan par khula", /Check the date/.test(asked?.message ?? ""), asked); await app.close();
  writeFileSync(clock, future);
  const shut = await _electron.launch({ executablePath: exe, env: { ...process.env, MADSUN_TEST_DATA_DIR: two } });
  const exit = new Promise((r) => shut.process().once("exit", () => r(true))); await mock(0)(shut);
  ok("'Close the app' par band", await Promise.race([exit, wait(40000).then(() => false)]));

  // Windows par user ka naam Hindi mein ho to folder bhi waisa hota hai
  try {
    const h = dataDir("सनी"), there = path.join(base, "ਐਪ");
    if (win32) { await cp(appRoot, there, { recursive: true }); exe = path.join(there, path.basename(exe)); }
    ({ app, win } = await open(h, /setup/)); ok("Hindi naam wala folder", true); await app.close(); }
  catch (e) { ok("Hindi naam wala folder", false, String(e).slice(0, 200)); for (const [p] of ours()) try { process.kill(p, "SIGKILL"); } catch { /* gaya */ } }
  console.log(failed ? `${failed} FAIL` : "SAB PASS"); process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log("FAIL ruk gaya", e.stack?.slice(0, 1500)); for (const [p] of ours()) try { process.kill(p, "SIGKILL"); } catch { /* gaya */ } process.exit(1); });
