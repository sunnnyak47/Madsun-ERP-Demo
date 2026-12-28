"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";
import { PhotoCountNote } from "@/components/PhotoAttach";

export default function PrintChallan({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user } = useStore();
  const c = db.challans.find((x) => x.id === id);
  if (!c) return <><h1>Challan not found</h1><p><Link href="/challans">← Challans</Link></p></>;
  const item = (itemId: string) => db.items.find((i) => i.id === itemId);
  const firm = firmForDoc(db, c);
  return (
    <>
      <p className="no-print flex"><Link href="/challans">← Challans</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Challan</button></p>
      <PrintDoc
        title={`Delivery Challan — ${c.kind}`}
        firm={firm}
        parties={[
          { label: "Dispatched From (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode, phone: firm.phone },
          { label: "Billing Address (Invoice To)", name: firm.name, address: firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Consignee (Ship to)", name: c.partyName, address: c.partyType },
        ]}
        meta={[
          ["Challan No.", c.number], ["Dated", fmtDate(c.date)],
          ["Purpose", c.purpose], ["Challan Type", c.kind],
          ["Expected Return", c.expectedReturnDate ? fmtDate(c.expectedReturnDate) : "-"],
          ["Status", c.status],
          ["Against Rejection", db.rejections.find((r) => r.id === c.rejectionId)?.number ?? "-"],
          ["Prepared By", c.createdBy ? `@${c.createdBy}` : "-"],
        ]}
        lines={c.lines.map((l) => ({
          description: item(l.itemId)?.name ?? l.itemId,
          sub: `${item(l.itemId)?.code ?? ""} · Returned ${l.returnedQty} · Scrapped ${l.scrappedQty}${l.returnItemId ? ` · received back as ${item(l.returnItemId)?.name}` : ""}`,
          qty: l.qty, unit: item(l.itemId)?.unit ?? "",
        }))}
        showRate={false}
        totalLabel="Total Quantity Sent"
        notes={[c.kind === "Returnable"
          ? "Material sent for job work / repair / demo only — not a sale. To be returned by the expected date above."
          : "Material sent out non-returnable — not a sale invoice."]}
        printedBy={user?.username}
        extraSignatures={["Received By"]}
      >
        <PhotoCountNote docType="challan" docId={id} />
      </PrintDoc>
    </>
  );
}
