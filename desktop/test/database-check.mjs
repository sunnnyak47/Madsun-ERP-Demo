/** Sirf database: banana, kholna, band karna, dobara kholna. node test/database-check.mjs <postgres ka bin folder> */
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { cp } from "node:fs/promises"; // cpSync Windows par Hindi naam bigaad deta hai
import net from "node:net";
import os from "node:os";
import path from "node:path";
const { Database } = createRequire(import.meta.url)("../database.js");
const base = mkdtempSync(path.join(os.tmpdir(), "madsun db "));
const answers = (port) => new Promise((r) => { const s = net.connect(port, "127.0.0.1", () => { s.destroy(); r(true); }); s.on("error", () => r(false)); });
async function check(name, binDir = path.resolve(process.argv[2])) {
  const db = new Database({ binDir, dataDir: path.join(base, name) });
  const t = Date.now();
  try {
    await db.start(); const first = await answers(db.port); await db.stop();
    await db.start(); const again = await answers(db.port); await db.stop();
    console.log(first && again ? "PASS" : "FAIL", name, `${Date.now() - t}ms`); if (!first || !again) process.exitCode = 1;
  } catch (e) { console.log("FAIL", name, `${Date.now() - t}ms`, e.message, e.output ?? ""); process.exitCode = 1; await db.stop().catch(() => undefined); }
}
await check("one");
await check("सनी ਸੰਨੀ");
// Windows par app bhi user ke naam wale folder mein hi install hoti hai
const copy = path.join(base, "ਐਪ", "postgres"); await cp(path.dirname(path.resolve(process.argv[2])), copy, { recursive: true, verbatimSymlinks: true });
await check("दोनों", path.join(copy, "bin"));
