"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";

export default function PrintPO({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, role, user } = useStore();
  const po = db.pos.find((p) => p.id === id);
  if (!po) return <><h1>PO not found</h1><p><Link href="/purchase">← Purchase</Link></p></>;
  const supplier = db.suppliers.find((s) => s.id === po.supplierId);
  const firm = firmForDoc(db, po);
  const pr = db.prs.find((r) => r.id === po.prId);
  return (
    <>
      <p className="no-print flex"><Link href="/purchase">← Purchase</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print PO</button></p>
      <PrintDoc
        title="Purchase Order"
        firm={firm}
        parties={[
          { label: "Invoice To (Billing Address)", name: firm.name, address: firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode, phone: firm.phone, email: firm.email },
          { label: "Consignee (Ship to) — Delivery Address", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Supplier (Bill from)", name: supplier?.name ?? "-", address: supplier?.address, gstin: supplier?.gst, phone: supplier?.phone, email: supplier?.email },
        ]}
        meta={[
          ["PO No.", po.number], ["Dated", fmtDate(po.date)],
          ["Order No.", po.number], ["Mode/Terms of Payment", "As agreed"],
          ["Indent / PR No.", pr?.number ?? (po.directReason ? "Direct PO" : "-")], ["Expected Delivery", fmtDate(po.expectedDate)],
          ["Approved By", po.approvedBy], ["Other References", po.directReason ?? ""],
          ["Terms of Delivery", "Material accepted after quality inspection"], ["Status", po.status],
        ]}
        lines={po.lines.map((l) => {
          const it = db.items.find((x) => x.id === l.itemId);
          return { description: it?.name ?? l.itemId, sub: it?.code, qty: l.qty, unit: it?.unit ?? "", rate: l.rate };
        })}
        showRate={role !== "store_keeper"}
        totalLabel="Total (excluding GST)"
        notes={[
          "Please acknowledge the order by returning the copy duly signed as token of your acceptance.",
          "Invoice in duplicate should accompany the supply.",
          "Please quote this purchase order no. in all your purchase documents.",
          "Material will be accepted after quality inspection; rejected material will be returned with a rejection note.",
          "Test Certificate / Inspection Report to be sent along with invoice, where applicable.",
        ]}
        printedBy={user?.username}
      />
    </>
  );
}
