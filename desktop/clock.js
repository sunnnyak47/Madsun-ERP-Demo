"use strict";
/**
 * Bina internet wale computer ki ghadi koi theek nahi karta (bios battery khatam ho to saal tak badal jaata hai),
 * aur invoice, voucher, backup sab usi tareekh par chalte hain. Isliye har baar pichhli baar se milao.
 */
const fs = require("node:fs");
const path = require("node:path");
const HOUR = 3600_000, DAY = 24 * HOUR;

/** null = theek. Warna wajah. lastSeen: app ne aakhri baar kaunsa samay dekha; builtAt: app bani kab. */
function clockProblem({ now, lastSeen, builtAt, offsetMinutes, offsetAccepted }) {
  if (builtAt && now < builtAt - DAY) return "old";
  if (lastSeen && now < lastSeen - 10 * 60_000) return "back";
  if (lastSeen && now > lastSeen + 45 * DAY) return "ahead";
  if (offsetMinutes !== 330 && offsetMinutes !== offsetAccepted) return "zone";
  return null;
}

class Clock {
  constructor(dataDir, builtAt) { this.file = path.join(dataDir, "clock.json"); this.builtAt = builtAt; }
  read() { try { return JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { return {}; } }
  check(now = Date.now(), offsetMinutes = -new Date(now).getTimezoneOffset()) {
    const s = this.read();
    return { problem: clockProblem({ now, offsetMinutes, builtAt: this.builtAt, ...s }), lastSeen: s.lastSeen, offsetMinutes };
  }
  /** Theek lage ya user "sahi hai" bole tabhi yaad rakho. */
  accept(now = Date.now(), offsetAccepted = -new Date(now).getTimezoneOffset()) {
    try { fs.writeFileSync(this.file, JSON.stringify({ lastSeen: now, offsetAccepted })); } catch { /* agli baar */ }
  }
}

const show = (t) => new Date(t).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" });
function clockText({ problem, lastSeen, offsetMinutes }, now = Date.now()) {
  const why = {
    old: "This date is before this app was made.",
    back: `This is earlier than the last time the app was used: ${lastSeen ? show(lastSeen) : ""}.`,
    ahead: `The app was last used on ${lastSeen ? show(lastSeen) : ""}, more than 45 days before this.`,
    zone: `This computer is not set to India time (it is ${offsetMinutes >= 0 ? "+" : "-"}${Math.floor(Math.abs(offsetMinutes) / 60)}:${String(Math.abs(offsetMinutes) % 60).padStart(2, "0")}, India is +5:30).`,
  }[problem];
  return { message: `Check the date: ${show(now)}`, detail: `${why}\n\nBills and accounts use this date. If it is wrong, close the app, correct the date and time in the computer settings, then open the app again.` };
}
module.exports = { Clock, clockProblem, clockText };
