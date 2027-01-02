"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import QuoteForm from "@/components/QuoteForm";
import { quotes } from "@/lib/costing";
import { useStore } from "@/lib/store";

export default function NewQuotation() { return <Suspense fallback={null}><New /></Suspense>; }
function New() {
  const { db, ready, role } = useStore();
  const number = useSearchParams().get("from");
  if (!ready) return null;
  if (role !== "manager") return <div className="card"><h1>Quotations</h1><p>Only the Manager can see quotations.</p></div>;
  const from = quotes(db).find((o) => o.number === number);
  return <><p style={{ margin: 0 }}><Link href="/quotations">All quotations</Link></p><h1>New quotation</h1>
    {from && <p className="muted">Copied from {from.number}. Check the steel rate before you save.</p>}<QuoteForm from={from} /></>;
}
