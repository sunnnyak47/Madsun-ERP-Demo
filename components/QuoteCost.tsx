"use client";
import type { Sheet } from "@/lib/costing";

export const rs = (v: number) => `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Ek piece ki lagat se rate tak. Sirf factory ke liye, customer ke print par nahi jata. */
export function CostTable({ sheet, rate }: { sheet: Sheet; rate: number }) {
  const left = rate - sheet.cost;
  return (
    <table className="profit-table"><tbody>
      {sheet.lines.filter((l) => l.amount || l.label === "Die").map((l) => <tr key={l.label}><td>{l.label}{l.note && <div className="muted">{l.note}</div>}</td><td className="num">{rs(l.amount)}</td></tr>)}
      {sheet.office > 0 && <tr><td>Office, rent and repairs</td><td className="num">{rs(sheet.office)}</td></tr>}
      <tr className="profit-total"><td><strong>Total cost</strong></td><td className="num"><strong>{rs(sheet.cost)}</strong></td></tr>
      <tr><td>{left < 0 ? "Loss" : "Profit"}{rate > 0 && <div className="muted">{rs(left / rate * 100)} out of every ₹100</div>}</td><td className={`num ${left < 0 ? "loss" : ""}`}>{rs(left)}</td></tr>
      <tr className="profit-total"><td><strong>Rate for one piece</strong></td><td className="num"><strong>{rs(rate)}</strong></td></tr>
    </tbody></table>
  );
}
