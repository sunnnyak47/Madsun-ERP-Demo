"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";
import { PhotoCountNote } from "@/components/PhotoAttach";

export default function PrintDispatch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user, role } = useStore();
  const d = db.dispatches.find((x) => x.id === id);
  if (!d) return <><h1>Dispatch note not found</h1><p><Link href="/dispatch">← Dispatch</Link></p></>;
  const item = (itemId: string) => db.items.find((i) => i.id === itemId);
  const cust = db.customers.find((c) => c.id === d.customerId);
  const firm = firmForDoc(db, d);
  return (
    <>
      <p className="no-print flex"><Link href="/dispatch">← Dispatch</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Dispatch Note</button></p>
      <PrintDoc
        title="Dispatch Note"
        firm={firm}
        parties={[
          { label: "Dispatched From (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode, phone: firm.phone, email: firm.email },
          { label: "Billing Address (Invoice To)", name: firm.name, address: firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Consignee (Ship to)", name: role === "manager" ? (cust?.name ?? "-") : "Customer",
            address: role === "manager" ? cust?.address : undefined,
            gstin: role === "manager" ? cust?.gst : undefined,
            phone: role === "manager" ? cust?.phone : undefined },
        ]}
        meta={[
          ["Dispatch No.", d.number], ["Dated", fmtDate(d.date)],
          ["Customer Order No.", d.orderNumber], ["Dispatched Through", d.transporter || "-"],
          ["LR No.", d.lrNumber || "-"], ["Vehicle No.", d.vehicle || "-"],
          ["Tax Invoice", d.invoiced ? `Raised ${d.invoiceNumber ?? ""}` : "To be raised (Accounts)"],
          ["Prepared By", d.createdBy ? `@${d.createdBy}` : "-"],
        ]}
        lines={d.lines.map((l) => ({
          description: item(l.itemId)?.name ?? l.itemId,
          sub: `${item(l.itemId)?.code ?? ""}${l.gradeId ? ` · Grade: ${(db.grades ?? []).find((g) => g.id === l.gradeId)?.name ?? l.gradeId}` : ""}${l.packingQty ? ` · Packing: ${l.packingQty} bags` : ""}${l.weightKg ? ` · Weight: ${l.weightKg} kg` : ""}${l.serials.length ? ` · Serial: ${l.serials.join(", ")}` : ""}`,
          qty: l.qty, unit: item(l.itemId)?.unit ?? "",
        }))}
        showRate={false}
        totalLabel="Total Quantity Dispatched"
        notes={["Proof of sale for Accounts — tax invoice and e-way bill are raised in accounts software."]}
        printedBy={user?.username}
        extraSignatures={["Driver / Receiver"]}
      >
        <PhotoCountNote docType="dispatch" docId={id} />
      </PrintDoc>
    </>
  );
}
