/** Next ko desktop ke liye banata hai aur database ke saath desktop/build mein rakhta hai. */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), root = path.resolve(here, "..");
const target = process.env.MADSUN_TARGET || `${process.platform}-${process.arch}`;
const out = path.join(here, "build");
// Next is file ko desktop ke pate se badal deta hai; website ke liye wapas waisi hi rakho.
const envFile = path.join(root, "next-env.d.ts"), envText = readFileSync(envFile);
try { execFileSync(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "build"], {
  cwd: root, stdio: "inherit", env: { ...process.env, MADSUN_DESKTOP_BUILD: "1", DATABASE_URL: "", POSTGRES_URL: "", NEXT_TELEMETRY_DISABLED: "1" } }); }
finally { writeFileSync(envFile, envText); }
for (const d of ["server", "postgres"]) rmSync(path.join(out, d), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const copy = (a, b, filter) => cpSync(a, b, { recursive: true, verbatimSymlinks: true, filter });
const standalone = path.join(root, ".next-desktop/standalone");
// Sirf chalne wali cheezein. .env, git aur desktop ka apna code kabhi pack mein nahi.
for (const f of ["server.js", "package.json", "node_modules", ".next-desktop"])
  copy(path.join(standalone, f), path.join(out, "server", f), (src) => !/(^|[\\/])\.env|node_modules[\\/](typescript|sharp|@img)([\\/]|$)/.test(src));
copy(path.join(root, ".next-desktop/static"), path.join(out, "server/.next-desktop/static"));
copy(path.join(root, "public"), path.join(out, "server/public"));
const pg = path.join(here, "node_modules/@embedded-postgres", target.replace("win32", "windows"), "native");
if (!existsSync(pg)) throw new Error(`Database files for ${target} are not installed.`);
// initdb ko share chahiye; header aur static library nahi.
copy(pg, path.join(out, "postgres"), (src) => !/\.(a|h|sql\.sample|lib)$|[\\/](include|pkgconfig|pgxs|doc|man|locale)([\\/]|$)/.test(src));
writeFileSync(path.join(out, "server/built-at.txt"), String(Date.now()));
if (target.startsWith("win32")) {
  const bin = path.join(out, "postgres/bin");
  for (const f of readdirSync(bin)) if (/^(wx|testplug|libcurl|libecpg|libpgtypes|libxslt)/i.test(f)) rmSync(path.join(bin, f));
  // Database ko Microsoft ki runtime chahiye. Bina internet wale PC par woh na ho to app khulti hi nahi, isliye saath do.
  const crt = process.env.MADSUN_VCREDIST;
  if (!crt) throw new Error("Set MADSUN_VCREDIST to the x64 Microsoft.VC*.CRT folder.");
  for (const f of ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll"]) cpSync(path.join(crt, f), path.join(bin, f));
}
if (target.startsWith("darwin")) {
  // Package mein har library teen naam se teen baar hai; sirf jo naam sach mein lagte hain wahi rakho.
  const lib = path.join(out, "postgres/lib"), need = new Set();
  const visit = (file) => {
    for (const m of execFileSync("otool", ["-L", file], { encoding: "utf8" }).matchAll(/@(?:loader_path|rpath|executable_path)[^\s]*?([^/\s]+\.dylib)/g))
      if (!need.has(m[1]) && existsSync(path.join(lib, m[1]))) { need.add(m[1]); visit(path.join(lib, m[1])); }
  };
  for (const d of ["postgres/bin", "postgres/lib/postgresql"]) for (const f of readdirSync(path.join(out, d), { withFileTypes: true }))
    if (f.isFile() && (d.endsWith("bin") || f.name.endsWith(".dylib"))) visit(path.join(out, d, f.name));
  for (const f of readdirSync(lib)) if (f.endsWith(".dylib") && !need.has(f)) rmSync(path.join(lib, f));
  // Har file mein Intel aur Apple chip dono ka code hai; sirf is Mac wala rakho.
  const arch = target.endsWith("arm64") ? "arm64" : "x86_64";
  for (const d of ["postgres/bin", "postgres/lib", "postgres/lib/postgresql"]) for (const f of readdirSync(path.join(out, d), { withFileTypes: true })) {
    const file = path.join(out, d, f.name);
    if (!f.isFile() || !(d.endsWith("bin") || f.name.endsWith(".dylib"))) continue;
    if (execFileSync("lipo", ["-archs", file], { encoding: "utf8" }).trim().split(" ").length > 1)
      execFileSync("lipo", [file, "-thin", arch, "-output", file]);
  }
}
console.log("ready", readdirSync(out).join(", "));
