"use client";
import Link from "next/link";
import { useState } from "react";
import type { DB } from "@/lib/types";
import { inr } from "@/lib/types";
import { controlTower, dailySummaryText, waLink } from "@/lib/owner-control";
import { Badge } from "@/components/ui";

/**
 * "Aaj Kya Atka Hai" — owner ki pehli screen. Har atki cheez ₹ value aur
 * kitne din se atki hai ke saath, ek-tap action ke saath.
 * Store Keeper ko ₹ nahi dikhta (showMoney=false) — sirf qty/din dikhte hain.
 */
export function ControlTower({ db, showMoney }: { db: DB; showMoney: boolean }) {
  const rows = controlTower(db);
  return (
    <section className="card" id="control-tower">
      <h2>🎯 Aaj Kya Atka Hai — Owner Control Tower</h2>
      <p className="muted">
        Factory ki saari atki cheezein ek jagah{showMoney ? ", ₹ value ke saath" : ""}.
        Jo chookta tha, ab dikhega. Har line par ek tap mein action.
      </p>
      {rows.length === 0 ? (
        <p className="alert alert-ok">✅ Aaj kuch atka nahi hai — approval, QC, challan, bill, stock sab clear.</p>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Atki cheez</th>{showMoney && <th className="right">₹ Value</th>}<th>Kitne din se</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key} className={r.tone === "red" ? "row-zero" : "row-low"}>
              <td><strong>{r.icon} {r.title}</strong><div className="muted">{r.detail}</div></td>
              {showMoney && <td className="right"><strong>{r.value !== null ? inr(Math.round(r.value)) : "—"}</strong></td>}
              <td>{r.days > 0 ? <Badge tone={r.days >= 7 ? "red" : "amber"}>{r.days} din</Badge> : <Badge tone="red">Aaj hi</Badge>}</td>
              <td><Link className="btn btn-sm" href={r.href}>{r.action} →</Link></td>
            </tr>))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

/** Daily Owner Summary — ek button se WhatsApp-ready text (paid API nahi). */
export function DailySummary({ db, showMoney }: { db: DB; showMoney: boolean }) {
  const text = dailySummaryText(db, showMoney);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      const el = document.getElementById("daily-summary-text") as HTMLTextAreaElement | null;
      el?.select();
      document.execCommand?.("copy");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };
  return (
    <section className="card" id="daily-summary">
      <h2>📲 Daily Owner Summary — Shaam 6 Baje Wali Report</h2>
      <p className="muted">
        Aaj ki purchase, issue, production, low stock, job-worker balance aur atki
        cheezein — ek ready message. Copy karo ya WhatsApp par seedha bhejo.
      </p>
      <textarea id="daily-summary-text" readOnly value={text} rows={12}
        style={{ width: "100%", fontFamily: "inherit", padding: 10, borderRadius: 8 }}
        aria-label="Daily owner summary text" />
      <div className="flex mt">
        <button type="button" className="btn" onClick={copy}>
          {copied ? "✅ Copy ho gaya" : "📋 Summary Copy Karo"}
        </button>
        <a className="btn btn-ghost" href={waLink(undefined, text)} target="_blank" rel="noreferrer">
          💬 WhatsApp Par Bhejo
        </a>
      </div>
    </section>
  );
}
