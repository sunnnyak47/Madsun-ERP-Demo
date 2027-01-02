"use strict";
/**
 * Madsun ERP desktop app. Sab kuch isi computer par:
 *   database (PostgreSQL) -> server (Next) -> window (Electron)
 * Internet ka taala do jagah hai: yahan window par, aur net-guard.js mein server par.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, utilityProcess } = require("electron");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Database, freePort } = require("./database.js");
const { Clock, clockText } = require("./clock.js");

app.setName("Madsun ERP");
// Test ke liye alag data folder; aam istemal mein ~/Library/Application Support/Madsun ERP
if (process.env.MADSUN_TEST_DATA_DIR) app.setPath("userData", process.env.MADSUN_TEST_DATA_DIR);
// Windows: Roaming folder office server par copy ho sakta hai, database wahan nahi hona chahiye.
else if (process.platform === "win32" && process.env.LOCALAPPDATA) app.setPath("userData", path.join(process.env.LOCALAPPDATA, "Madsun ERP"));
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("disable-component-update");
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND , EXCLUDE 127.0.0.1");

const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, "build");
const dataDir = app.getPath("userData");
const serverDir = path.join(resources, "server");
const key = randomBytes(32).toString("hex"), cronKey = randomBytes(32).toString("hex");
const HOME_PORT = 47615;
let builtAt = 0;
try { builtAt = Number(fs.readFileSync(path.join(serverDir, "built-at.txt"), "utf8")) || 0; } catch { /* purani build */ }
const clock = new Clock(dataDir, builtAt);

let db, server, win, origin = "", stopping = false, timer, serverLog;
const log = (text) => {
  try {
    const file = path.join(dataDir, "logs", "app.log");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > 5_000_000) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(file, `${new Date().toISOString()} ${text}\n`);
  } catch { /* log ke bina bhi app chale */ }
};
process.on("uncaughtException", (e) => { log(`uncaught: ${e.stack}`); });
process.on("unhandledRejection", (e) => { log(`rejection: ${e instanceof Error ? e.stack : e}`); });

const clean = (env) => Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));

const api = (url, body, timeout = 120000) => fetch(origin + url, {
  method: body ? "POST" : "GET",
  headers: { "x-madsun-app": key, authorization: `Bearer ${cronKey}`, "Content-Type": "application/json" },
  body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout),
});

async function portFree(port) {
  const net = require("node:net");
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

async function startServer(databaseUrl) {
  const port = await portFree(HOME_PORT) ? HOME_PORT : await freePort();
  origin = `http://127.0.0.1:${port}`;
  server = utilityProcess.fork(path.join(__dirname, "server-entry.js"), [], {
    cwd: serverDir, stdio: "pipe", serviceName: "Madsun ERP server",
    // Computer ke apne env (koi key ya email setting) server tak nahi jaate.
    env: clean({
      PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, TZ: process.env.TZ,
      SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP,
      NODE_ENV: "production", APP_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
      HOSTNAME: "127.0.0.1", PORT: String(port), DATABASE_URL: databaseUrl, CRON_SECRET: cronKey,
      MADSUN_OFFLINE: "1", MADSUN_APP_KEY: key, MADSUN_SERVER_DIR: serverDir, MADSUN_DATA_DIR: dataDir,
      MADSUN_APP_VERSION: app.getVersion(), npm_package_version: app.getVersion(),
    }),
  });
  serverLog = (d) => log(`server: ${String(d).trim()}`);
  server.stdout.on("data", serverLog);
  server.stderr.on("data", serverLog);
  let died = false;
  server.once("exit", (code) => {
    died = true; log(`server exit ${code}`);
    if (!stopping && win) void serverCrashed();
  });
  for (let i = 0; ; i++) {
    if (died) throw new Error("The app server did not start.");
    try { const r = await api("/api/health"); if (r.ok) return; if (i > 60) throw new Error("The database did not answer."); }
    catch (e) { if (i > 240) throw e; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function serverCrashed() {
  dialog.showMessageBoxSync(win, { type: "error", message: "Madsun ERP stopped and will open again.",
    detail: "Entries that were saved are safe. Check the last entry after it opens." });
  app.relaunch(); app.quit();
}

/** false = user app band karke ghadi theek karega. */
async function checkClock() {
  const c = clock.check();
  if (c.problem) {
    log(`clock ${c.problem} last ${c.lastSeen}`);
    const r = await dialog.showMessageBox(win, { type: "warning", ...clockText(c), buttons: ["Close the app", "The date is correct"], defaultId: 0, cancelId: 0 });
    if (r.response !== 1) return false;
  }
  clock.accept();
  return true;
}

/** Har ghante: aaj ka backup na hua ho to ab, aur alert ki jaanch. */
async function hourly() {
  if (stopping || !win) return;
  if (!await checkClock()) { app.quit(); return; }
  for (const [url, body] of [["/api/desktop/backup", { action: "auto" }], ["/api/cron/backup"], ["/api/cron/alerts"]])
    try { const r = await api(url, body); if (!r.ok) log(`${url} ${r.status} ${await r.text()}`); } catch (e) { log(`${url} ${e}`); }
}

const ours = (url) => { try { return new URL(url).origin === origin; } catch { return false; } };

function lockNetwork(ses) {
  ses.setSpellCheckerEnabled(false); // dictionary internet se aati hai
  ses.webRequest.onBeforeRequest((d, done) => {
    const ok = ours(d.url) || /^(data|blob|devtools|file):/.test(d.url);
    if (!ok) log(`blocked ${d.url.slice(0, 80)}`);
    done({ cancel: !ok });
  });
  ses.webRequest.onBeforeSendHeaders((d, done) =>
    done({ requestHeaders: ours(d.url) ? { ...d.requestHeaders, "x-madsun-app": key } : d.requestHeaders }));
  ses.setPermissionRequestHandler((_w, permission, done) => done(permission === "clipboard-sanitized-write"));
}

function makeWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 380, minHeight: 560, show: false, backgroundColor: "#f5f7fa", title: "Madsun ERP",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ours(url)) void win.loadURL(url);
    else dialog.showMessageBox(win, { message: "This button needs the internet.", detail: "Madsun ERP works offline, so it was not opened." });
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => { if (!ours(url)) e.preventDefault(); });
  win.webContents.on("render-process-gone", (_e, d) => { log(`window gone ${d.reason}`); if (!stopping) win?.reload(); });
}

/* ---- Browser ka prompt() Electron mein nahi hota; wahi kaam is chhoti window se. ---- */
ipcMain.on("prompt", (event, { message, value }) => {
  const parent = BrowserWindow.fromWebContents(event.sender);
  const box = new BrowserWindow({
    parent, modal: true, width: 460, height: 230, useContentSize: true, resizable: false, minimizable: false, maximizable: false, show: false,
    webPreferences: { preload: path.join(__dirname, "prompt-preload.js"), contextIsolation: true, sandbox: true },
  });
  let answer = null;
  const reply = (e, text) => { if (e.sender === box.webContents) { answer = typeof text === "string" ? text : null; box.close(); } };
  const ready = (e, height) => { if (e.sender === box.webContents) { box.setContentSize(460, Math.min(560, Math.max(150, Math.ceil(height)))); box.show(); } };
  ipcMain.on("prompt-answer", reply); ipcMain.on("prompt-ready", ready);
  box.on("closed", () => {
    ipcMain.off("prompt-answer", reply); ipcMain.off("prompt-ready", ready);
    event.returnValue = answer; // jawab milne tak page ruka rehta hai, bilkul prompt() jaisa
    parent?.focus();
  });
  box.webContents.once("did-finish-load", () => box.webContents.send("prompt-show", { message: String(message ?? ""), value: String(value ?? "") }));
  void box.loadFile(path.join(__dirname, "prompt.html"));
});

/** alert() aur confirm(): Windows par Electron ke apne dialog ke baad kabhi kabhi type karna band ho jaata hai. */
ipcMain.on("ask", (event, { message, confirm }) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  const r = dialog.showMessageBoxSync(w, { type: confirm ? "question" : "info", message: String(message ?? ""), noLink: true,
    buttons: confirm ? ["OK", "Cancel"] : ["OK"], defaultId: 0, cancelId: confirm ? 1 : 0 });
  event.returnValue = r === 0;
  w?.webContents.focus();
});

const fromPage = (e) => ours(e.senderFrame?.url ?? "");
ipcMain.handle("choose-backup", async (e) => {
  if (!fromPage(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: "Choose a backup file", properties: ["openFile"],
    filters: [{ name: "Madsun backup", extensions: ["madsun"] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("choose-folder", async (e) => {
  if (!fromPage(e)) return null;
  const r = await dialog.showOpenDialog(win, { title: "Choose a folder for the second copy", properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("show-backups", async (e) => {
  if (!fromPage(e)) return;
  const dir = path.join(dataDir, "backups"); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  await shell.openPath(dir);
});
ipcMain.handle("restart", (e) => { if (fromPage(e)) { app.relaunch(); app.quit(); } });

async function savePdf() {
  if (!win) return;
  const r = await dialog.showSaveDialog(win, { title: "Save this page as PDF", defaultPath: path.join(app.getPath("documents"), "Madsun ERP.pdf"),
    filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (r.canceled || !r.filePath) return;
  try { await fs.promises.writeFile(r.filePath, await win.webContents.printToPDF({ pageSize: "A4", printBackground: true, preferCSSPageSize: true })); }
  catch (e) { dialog.showErrorBox("The PDF was not saved", e.message); }
}

function menu() {
  const mac = process.platform === "darwin";
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ label: "Madsun ERP", submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] }] : []),
    { label: "File", submenu: [
      { label: "Print…", accelerator: "CmdOrCtrl+P", click: () => win?.webContents.print({ printBackground: true }, (ok, why) => { if (!ok) log(`print: ${why}`); }) },
      { label: "Save as PDF…", accelerator: "CmdOrCtrl+Shift+P", click: () => void savePdf() },
      ...(mac ? [] : [{ type: "separator" }, { role: "quit" }])] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [
      { label: "Back", accelerator: "CmdOrCtrl+[", click: () => win?.webContents.navigationHistory.goBack() },
      { role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { label: "Help", submenu: [
      { label: "Open data folder", click: () => void shell.openPath(dataDir) },
      { label: "Show log file", click: () => shell.showItemInFolder(path.join(dataDir, "logs", "app.log")) }] },
  ]));
}

async function stopAll() {
  clearInterval(timer);
  if (server) {
    try { const r = await api("/api/desktop/backup", { action: "auto", closing: true }, 180000); if (!r.ok) log(`closing backup ${r.status} ${await r.text()}`); }
    catch (e) { log(`closing backup: ${e}`); }
    const gone = new Promise((r) => server.once("exit", r));
    server.kill();
    await Promise.race([gone, new Promise((r) => setTimeout(r, 5000))]);
  }
  if (db) await db.stop().catch((e) => log(`database stop: ${e}`));
}

async function start() {
  menu();
  lockNetwork(session.defaultSession);
  makeWindow();
  await win.loadFile(path.join(__dirname, "splash.html"));
  db = new Database({ binDir: path.join(resources, "postgres", "bin"), dataDir });
  const url = await db.start();
  if (stopping) return;
  await startServer(url);
  if (stopping || !win) return;
  log(`ready ${origin} version ${app.getVersion()}`);
  if (!await checkClock()) { app.quit(); return; } // galat tareekh par koi entry se pehle
  if (stopping || !win) return;
  await win.loadURL(origin);
  win.webContents.navigationHistory.clear();
  void hourly();
  timer = setInterval(() => void hourly(), 3600_000);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (e) => {
    if (stopping === "done") return;
    e.preventDefault();
    if (stopping) return;
    stopping = true;
    void stopAll().catch((x) => log(`stop: ${x}`)).finally(() => { stopping = "done"; app.quit(); });
  });
  app.whenReady().then(start).catch((e) => {
    log(`start failed: ${e.stack} ${e.output ?? ""}`);
    dialog.showErrorBox("Madsun ERP could not open", `${e.message}\n\nYour data was not changed. The log is in:\n${path.join(dataDir, "logs")}`);
    app.quit();
  });
}
