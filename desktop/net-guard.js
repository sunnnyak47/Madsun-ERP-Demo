"use strict";
/**
 * Server ke andar internet ka taala: yeh process sirf isi computer se baat kar sakta hai.
 * Galti se bhi koi code bahar jude to yahin rukega.
 */
const net = require("node:net");
const dgram = require("node:dgram");
const local = (h) => !h || h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = first && typeof first === "object" ? first.host
    : typeof args[1] === "string" ? args[1] : undefined;
  if (!local(host)) {
    const e = Object.assign(new Error("Madsun ERP is offline: outside connections are blocked."), { code: "EOFFLINE" });
    process.nextTick(() => this.destroy(e));
    return this;
  }
  return connect.apply(this, args);
};
dgram.Socket.prototype.send = function () { throw new Error("Madsun ERP is offline."); };
