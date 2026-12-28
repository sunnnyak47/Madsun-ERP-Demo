"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";
import { PhotoCountNote } from "@/components/PhotoAttach";

export default function PrintGate({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user } = useStore();
  const gate = db.gateEntries.find((g) => g.id === id);
  if (!gate) return <><h1>Gate entry not found</h1><p><Link href="/purchase">← Purchase</Link></p></>;
  const po = db.pos.find((p) => p.id === gate.poId);
  const supplier = db.suppliers.find((s) => s.id === po?.supplierId);
  const firm = firmForDoc(db, gate.firmSnapshot ? gate : po);
  return (
    <>
      <p className="no-print flex"><Link href="/purchase">← Purchase</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Gate Entry</button></p>
      <PrintDoc
        title="Gate Entry"
        firm={firm}
        parties={[
          { label: "Received At (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Supplier", name: supplier?.name ?? "-", address: supplier?.address, gstin: supplier?.gst, phone: supplier?.phone },
        ]}
        meta={[
          ["Gate Entry No.", gate.number], ["Dated", fmtDate(gate.date)],
          ["Against PO No.", po?.number ?? "-"], ["Gate Type", gate.kind ?? "Normal"],
          ["Supplier Invoice / Challan", gate.supplierInvoice], ["Vehicle No.", gate.vehicle],
          ["Status", gate.status], ["", ""],
        ]}
        lines={gate.lines.map((l) => {
          const it = db.items.find((x) => x.id === l.itemId);
          return { description: it?.name ?? l.itemId, sub: it?.code, qty: l.qty, unit: it?.unit ?? "" };
        })}
        showRate={false}
        totalLabel="Total Received at Gate"
        notes={["Stock is NOT added on gate entry. Stock adds only after QC and GRN."]}
        printedBy={user?.username}
        extraSignatures={["Gate / Store Keeper", "Driver"]}
      >
        <PhotoCountNote docType="gate" docId={id} />
      </PrintDoc>
    </>
  );
}
