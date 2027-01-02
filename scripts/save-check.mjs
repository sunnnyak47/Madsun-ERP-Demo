// Save, chhupa rate aur patch ki jaanch. Chalao: npm run test:save
// Koi database nahi chhoota.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = mkdtempSync(join(tmpdir(), "madsun-save-"));
// tsc emit kar deta hai; asli type check `npx tsc --noEmit` hai.
spawnSync("npx", ["tsc", "lib/server-state.ts", "lib/seed-forging.ts",
  "--outDir", out, "--module", "commonjs", "--target", "es2022",
  "--esModuleInterop", "--skipLibCheck", "--strict", "false",
  "--moduleResolution", "node10",
], { cwd: root, stdio: "pipe" });
for (const f of readdirSync(out).filter((f) => f.endsWith(".js"))) {
  const p = join(out, f);
  writeFileSync(p, readFileSync(p, "utf8").replace(/\.ts"/g, '.js"'));
}
symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "dir");
const require = createRequire(import.meta.url);
const { maskForRole } = require(join(out, "server-state.js"));
const { applyPatch, diffState } = require(join(out, "patch.js"));
const { normalizeDB } = require(join(out, "phase2.js"));
const { seedForgeFactory } = require(join(out, "seed-forging.js"));

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const sorted = (x) => JSON.stringify(x, (_, v) => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
const full = normalizeDB(seedForgeFactory());

console.log("1. Patch: lagane par hamesha wahi data bane");
{
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const lists = Object.keys(full).filter((k) => Array.isArray(full[k]));
  let bad = 0, touched = 0;
  for (let t = 0; t < 120; t++) {
    const next = clone(full);
    for (let e = 0; e < 1 + rnd(5); e++) {
      const k = lists[rnd(lists.length)], a = next[k], i = rnd(Math.max(1, a.length));
      const rec = typeof a[0] === "string" ? `new ${t}-${e}` : { id: `new-${t}-${e}`, note: "x" };
      const op = rnd(5);
      if (op === 0) a.unshift(rec);
      else if (op === 1) a.push(rec);
      else if (op === 2) a.splice(i, 0, rec);
      else if (op === 3) a.splice(i, 1);
      else if (a[i] && typeof a[i] === "object") a[i].note = `edit ${t}`;
      else a.reverse();
      touched++;
    }
    next.counters.PR = t;
    if (rnd(4) === 0) next.ledger.reverse();
    // clone = internet par jaate waqt JSON banna
    if (sorted(applyPatch(full, clone(diffState(full, next)))) !== sorted(next)) bad++;
  }
  check(`120 alag badlaav (${touched} edit) theek lage`, bad === 0, `${bad} galat`);
  check("kuch na badle to patch khaali", Object.keys(diffState(full, clone(full))).length === 0);
  const before = JSON.stringify(full), one = clone(full);
  one.items[0].binLocation = "Z9"; one.ledger.push({ ...one.ledger[0], id: "new-l" });
  const size = JSON.stringify(diffState(full, one)).length;
  check("ek entry ka patch 5 KB se chhota", size < 5000, String(size));
  applyPatch(full, clone(diffState(full, one)));
  check("patch purane data ko nahi chhedta", JSON.stringify(full) === before);
  const throws = (p) => { try { applyPatch(full, p); return false; } catch { return true; } };
  check("galat patch rukta hai", throws({ items: 5 }) && throws({ counters: { l: {} } }) &&
    throws({ items: { l: { add: [[99999, { id: "x" }]] } } }) && throws(JSON.parse('{"__proto__":{"v":{}}}')));
}

console.log("2. Rate browser tak nahi pahunchta");
for (const role of ["store_keeper", "purchase"]) {
  const seen = maskForRole(clone(full), role);
  check(`${role}: bikri ka rate nahi`, seen.dispatches.length > 0
    && seen.dispatches.every((d) => !d.invoice && d.lines.every((l) => l.rate === undefined))
    && seen.salesReturns.every((r) => r.rate === undefined) && seen.grades.every((g) => !g.saleRate));
  check(`${role}: mazdoori nahi`, !seen.forgingOps.some((o) => o.kind === "PieceRatePayment"));
}
{
  const found = new Map();
  const walk = (x, p) => {
    for (const [k, v] of Object.entries(x ?? {})) {
      const at = Array.isArray(x) ? p : `${p}.${k}`;
      if (v && typeof v === "object") walk(v, at);
      else if (typeof v === "number" && v > 0 && p !== ".counters" && !/^(gstRate|tdsRate)$/.test(k)
        && /rate|cost|price|value|taxable|amount|payable|advance|^tds/i.test(k)) found.set(at, v);
      else if (typeof v === "string" && v.includes("₹")) found.set(at, v.slice(0, 70));
    }
  };
  walk(maskForRole(clone(full), "store_keeper"), "");
  check("store_keeper: kahin bhi paisa nahi", found.size === 0, JSON.stringify([...found]));
  check("manager ko sab dikhta hai", maskForRole(full, "manager").dispatches.some((d) => d.lines.some((l) => l.rate > 0)));
}
console.log(`\nSave check: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
