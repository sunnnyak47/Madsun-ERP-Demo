"use strict";
/** electron-builder server ke node_modules chhod deta hai, isliye hum khud copy karte hain (signing se pehle). */
const { cpSync, existsSync } = require("node:fs");
const path = require("node:path");
exports.default = async ({ appOutDir, packager, electronPlatformName }) => {
  const to = electronPlatformName === "darwin"
    ? path.join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents/Resources") : path.join(appOutDir, "resources");
  for (const d of ["server", "postgres"])
    cpSync(path.join(__dirname, "../build", d), path.join(to, d), { recursive: true, verbatimSymlinks: true });
  for (const f of ["server/server.js", "server/node_modules/next/package.json", "server/node_modules/pg/package.json", "server/.next-desktop/BUILD_ID", "server/.next-desktop/static", "server/public/fonts"])
    if (!existsSync(path.join(to, f))) throw new Error(`Packed app is missing ${f}`);
};
