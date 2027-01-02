"use client";
import Link from "next/link";
import { use } from "react";
import PrintDoc from "@/components/PrintDoc";
import { rs } from "@/components/QuoteCost";
import { buyerName, partName, quoteOf, quotes } from "@/lib/costing";
import { firmForDoc } from "@/lib/firms";
import { STATE_NAMES, stateCodeOf } from "@/lib/gst";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";

/** Customer ka kaagaz: lagat aur profit yahan kabhi nahi chhapte. */
export default function PrintQuotation({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const { db, ready, role, user } = useStore();
  const op = quotes(db).find((o) => o.number === decodeURIComponent(number));
  if (!ready) return null;
  if (!op || role !== "manager") return <><h1>Quotation not found</h1><p><Link href="/quotations">All quotations</Link></p></>;
  const d = quoteOf(op), firm = firmForDoc(db, null), customer = db.customers.find((c) => c.id === op.customerId), item = db.items.find((i) => i.id === op.itemId);
  const steel = db.items.find((i) => i.id === d.rawItemId)?.name ?? "", code = stateCodeOf(customer?.gst, customer?.stateCode);
  return (
    <>
      <p className="no-print flex"><Link href={`/quotations/${op.number}`}>Back to {op.number}</Link><button className="btn btn-sm" onClick={() => window.print()}>Print quotation</button></p>
      <PrintDoc title="Quotation" firm={firm}
        parties={[
          { label: "From", name: firm.name, address: firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode, phone: firm.phone, email: firm.email },
          { label: "To", name: buyerName(db, op), address: customer?.address, gstin: customer?.gst, state: STATE_NAMES[code], stateCode: code, phone: customer?.phone, email: customer?.email },
        ]}
        meta={[["Quotation No.", op.number], ["Dated", fmtDate(op.date)], ["Valid Till", fmtDate(d.validTill)], ["Drawing No.", d.drawing || "-"], ["Delivery", d.delivery || "-"], ["Payment", d.payment || "-"]]}
        lines={[{ description: partName(db, op), sub: [item?.code, steel, `${d.cost.pieceKg} kg each`].filter(Boolean).join(", "), qty: op.qty, unit: "Nos", rate: op.rate }]}
        charges={d.dieBy === "customer" && d.cost.dieCost > 0 ? [["Die cost (one time)", d.cost.dieCost]] : []}
        showRate totalLabel="Total (excluding GST)"
        notes={[
          `GST is extra at ${item?.gstRate ?? 18}%.`,
          ...(d.showSteel ? [`This rate is based on steel at ${rs(d.cost.steelRate)} per kg. If the steel rate changes, the piece rate will change with it.`] : []),
          `This rate is for an order of ${op.qty.toLocaleString("en-IN")} pieces and is valid till ${fmtDate(d.validTill)}.`,
        ]}
        printedBy={user?.username} />
    </>
  );
}
