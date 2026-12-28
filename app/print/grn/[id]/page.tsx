"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";
import { PhotoCountNote } from "@/components/PhotoAttach";

export default function PrintGRN({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user } = useStore();
  const grn = db.grns.find((g) => g.id === id);
  if (!grn) return <><h1>GRN not found</h1><p><Link href="/purchase">← Purchase</Link></p></>;
  const po = db.pos.find((p) => p.id === grn.poId);
  const gate = db.gateEntries.find((g) => g.id === grn.gateEntryId);
  const supplier = db.suppliers.find((s) => s.id === po?.supplierId);
  const firm = firmForDoc(db, grn.firmSnapshot ? grn : po);
  return (
    <>
      <p className="no-print flex"><Link href="/purchase">← Purchase</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print GRN</button></p>
      <PrintDoc
        title="Goods Receipt Note"
        firm={firm}
        parties={[
          { label: "Received At (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode, phone: firm.phone },
          { label: "Billing Address (Invoice To)", name: firm.name, address: firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Supplier (Bill from)", name: supplier?.name ?? "-", address: supplier?.address, gstin: supplier?.gst, phone: supplier?.phone },
        ]}
        meta={[
          ["GRN No.", grn.number], ["Dated", fmtDate(grn.date)],
          ["Against PO No.", po?.number ?? "-"], ["Gate Entry No.", gate?.number ?? "-"],
          ["Supplier Invoice", gate?.supplierInvoice ?? "-"], ["Vehicle No.", gate?.vehicle ?? "-"],
          ["Gate Type", gate?.kind ?? "Normal"], ["Supplier Bill", grn.billReceived ? `Received ${grn.billNumber ?? ""}` : "Not received"],
        ]}
        lines={grn.lines.map((l) => {
          const it = db.items.find((x) => x.id === l.itemId);
          return { description: it?.name ?? l.itemId,
            sub: `${it?.code ?? ""} · Bin ${it?.binLocation ?? "-"} · Store ${it?.storeNumber || "-"} · Rejected ${l.rejectedQty} ${it?.unit ?? ""}`,
            qty: l.acceptedQty, unit: it?.unit ?? "" };
        })}
        showRate={false}
        totalLabel="Total Accepted"
        notes={[
          "Accepted quantity added to store stock. Rejected quantity (if any) is on a separate rejection note.",
          "Copy to Accounts with PO and supplier bill for payment matching.",
        ]}
        printedBy={user?.username}
        extraSignatures={["Store Keeper", "Quality Inspector"]}
      >
        <PhotoCountNote docType="grn" docId={id} />
      </PrintDoc>
    </>
  );
}
