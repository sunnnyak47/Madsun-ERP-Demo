"use client";
import React from "react";
export const Badge = ({ children, tone = "grey" }: { children: React.ReactNode; tone?: string }) =>
  <span className={`badge badge-${tone}`}>{children}</span>;

export const statusTone = (s: string) =>
  /closed|approved|qc done|completed/i.test(s) ? "green"
  : /pending|awaiting|partial|open|in progress/i.test(s) ? "amber"
  : /rejected|cancelled/i.test(s) ? "red" : "grey";

export function StockCell({ stock, reorder, unit }: { stock: number; reorder: number; unit: string }) {
  const cls = stock <= 0 ? "stock-zero" : stock <= reorder ? "stock-low" : "";
  return <span className={cls}>{stock.toLocaleString("en-IN")} {unit}{stock <= 0 ? " — OUT" : stock <= reorder ? " — LOW" : ""}</span>;
}
export const Field = ({ label, children }: { label: string; children: React.ReactNode }) =>
  <label className="field"><span>{label}</span>{children}</label>;
