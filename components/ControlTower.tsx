"use client";
import { useStore } from "@/lib/store";
import Link from "next/link";
import { useState } from "react";
import type { DB } from "@/lib/types";
import { inr } from "@/lib/types";
import { controlTower, dailySummaryText, waLink } from "@/lib/owner-control";
import { Badge } from "@/components/ui";

/**
 * "What is pending today" — the owner's first screen. Every pending item
 * with its ₹ value and how many days it has been pending, with one-tap action.
 * Store Keeper does not see ₹ (showMoney=false) — only quantity/days.
 */
export function ControlTower({ db, showMoney }: { db: DB; showMoney: boolean }) {
  const rows = controlTower(db);
  return (
    <section className="card" id="control-tower">
      <h2>Pending Actions — Owner Control Tower</h2>
      <p className="muted">
        Everything pending in the factory in one place{showMoney ? ", with ₹ values" : ""}.
        Nothing slips through unnoticed. One tap on any row to act.
      </p>
      {rows.length === 0 ? (
        <p className="alert alert-ok"><Badge tone="green">OK</Badge> Nothing is pending today — approvals, QC, challans, bills and stock are all clear.</p>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Pending item</th>{showMoney && <th className="right">₹ Value</th>}<th>Pending since</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key} className={r.tone === "red" ? "row-zero" : "row-low"}>
              <td><strong>{r.title}</strong><div className="muted">{r.detail}</div></td>
              {showMoney && <td className="right"><strong>{r.value !== null ? inr(Math.round(r.value)) : "—"}</strong></td>}
              <td>{r.days > 0 ? <Badge tone={r.days >= 7 ? "red" : "amber"}>{r.days} days</Badge> : <Badge tone="red">Today</Badge>}</td>
              <td><Link className="btn btn-sm" href={r.href}>{r.action} →</Link></td>
            </tr>))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}

/** Daily Owner Summary — WhatsApp-ready text from one button (no paid API). */
export function DailySummary({ db, showMoney }: { db: DB; showMoney: boolean }) {
  const { offline } = useStore();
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
      <h2>Daily Owner Summary — 6 PM Report</h2>
      <p className="muted">
        Today's purchases, issues, production, low stock, job-worker balances and
        pending items — one ready-to-send message. {offline ? "Copy it from here." : "Copy it or send it directly on WhatsApp."}
      </p>
      <textarea id="daily-summary-text" readOnly value={text} rows={12}
        style={{ width: "100%", fontFamily: "inherit", padding: 10, borderRadius: 8 }}
        aria-label="Daily owner summary text" />
      <div className="flex mt">
        <button type="button" className="btn" onClick={copy}>
          {copied ? "Copied" : "Copy Summary"}
        </button>
        {!offline && <a className="btn btn-ghost" href={waLink(undefined, text)} target="_blank" rel="noreferrer">
          Send on WhatsApp
        </a>}
      </div>
    </section>
  );
}
