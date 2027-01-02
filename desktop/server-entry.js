"use strict";
/** Next server ko chalata hai, sirf isi app ke liye. main.js isse fork karta hai. */
require("./net-guard.js");
const http = require("node:http");
const path = require("node:path");
const { timingSafeEqual } = require("node:crypto");

// Is computer ka doosra program ya browser yeh pata khole to kuch nahi milega.
const key = Buffer.from(process.env.MADSUN_APP_KEY || "");
delete process.env.MADSUN_APP_KEY;
const create = http.createServer;
http.createServer = function (...args) {
  const server = create.apply(this, args);
  const emit = server.emit;
  server.emit = function (name, req, res) {
    if (name === "upgrade") { req.destroy(); return true; }
    if (name === "request") {
      const got = Buffer.from(String(req.headers["x-madsun-app"] || ""));
      delete req.headers["x-madsun-app"];
      if (!key.length || got.length !== key.length || !timingSafeEqual(got, key)) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Open Madsun ERP from its app.");
        return true;
      }
    }
    return emit.apply(this, arguments);
  };
  return server;
};
require(path.join(process.env.MADSUN_SERVER_DIR, "server.js"));
