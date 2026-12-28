"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";
import { PhotoCountNote } from "@/components/PhotoAttach";

export default function PrintRejection({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user } = useStore();
  const rej = db.rejections.find((r) => r.id === id);
  if (!rej) return <><h1>Rejection note not found</h1><p><Link href="/purchase">← Purchase</Link></p></>;
  const po = db.pos.find((p) => p.id === rej.poId);
  const grn = db.grns.find((g) => g.id === rej.grnId);
  const gate = db.gateEntries.find((g) => g.id === (rej.gateEntryId || grn?.gateEntryId));
  const supplier = db.suppliers.find((s) => s.id === po?.supplierId);
  const challan = db.challans.find((c) => c.id === rej.challanId);
  const firm = firmForDoc(db, rej.firmSnapshot ? rej : po);
  return (
    <>
      <p className="no-print flex"><Link href="/purchase">← Purchase</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Rejection Note</button></p>
      <PrintDoc
        title="Rejection Note"
        firm={firm}
        parties={[
          { label: "Rejected At (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Supplier (Return To)", name: supplier?.name ?? "-", address: supplier?.address, gstin: supplier?.gst, phone: supplier?.phone },
        ]}
        meta={[
          ["Rejection Note No.", rej.number], ["Dated", fmtDate(rej.date)],
          ["Against PO No.", po?.number ?? "-"], ["Gate Entry No.", gate?.number ?? "-"],
          ["GRN No.", grn?.number ?? "-"], ["Supplier Invoice", gate?.supplierInvoice ?? "-"],
          ["Return Challan", challan?.number ?? "Pending"],
          ["Debit Note", rej.debitNoteNumber ? `${rej.debitNoteNumber}${rej.debitNoteAmount ? " · " + inr(rej.debitNoteAmount) : ""}` : "Pending (Accounts)"],
        ]}
        lines={rej.lines.map((l) => {
          const it = db.items.find((x) => x.id === l.itemId);
          return { description: it?.name ?? l.itemId, sub: `${it?.code ?? ""} · Fault: ${l.fault}`,
            qty: l.qty, unit: it?.unit ?? "" };
        })}
        showRate={false}
        totalLabel="Total Rejected"
        notes={[
          "Rejected quantity was NOT added to store stock (GRN is for accepted quantity only).",
          `Material is returned to supplier${challan ? ` on delivery challan ${challan.number}` : " on a delivery challan"}.`,
          "Copy to Accounts with return challan for debit note. Copy to Supplier with returned material.",
        ]}
        printedBy={user?.username}
        extraSignatures={["Store Keeper", "Quality Inspector", "Supplier Acknowledgement"]}
      >
        <PhotoCountNote docType="rejection" docId={id} />
      </PrintDoc>
    </>
  );
}
