"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import PrintDoc from "@/components/PrintDoc";

export default function PrintIssue({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user } = useStore();
  const m = db.movements.find((x) => x.id === id);
  if (!m) return <><h1>Slip not found</h1><p><Link href="/issue">← Issue</Link></p></>;
  const item = db.items.find((i) => i.id === m.itemId);
  const job = db.jobs.find((j) => j.id === m.jobId);
  const assembly = db.assemblyJobs.find((a) => a.id === m.jobId);
  const firm = firmForDoc(db, m);
  return (
    <>
      <p className="no-print flex"><Link href="/issue">← Issue</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Slip</button></p>
      <PrintDoc
        title={`${m.type} Slip`}
        firm={firm}
        parties={[
          { label: "Issued From (Delivery Address)", name: firm.name, address: firm.deliveryAddress || firm.billingAddress || firm.address, gstin: firm.gstin, state: firm.state, stateCode: firm.stateCode },
          { label: "Issued To", name: job ? `${job.code} — ${job.name}` : assembly ? assembly.number : (m.receiver || "-"),
            address: m.department ? `Department: ${m.department}` : undefined },
        ]}
        meta={[
          ["Slip No.", m.number], ["Dated", fmtDate(m.date)],
          ["Job / Machine", job ? job.code : assembly ? assembly.number : "-"],
          ["Receiver", m.receiver || "-"],
          ["Department", m.department || "-"], ["Issued By", m.createdBy ? `@${m.createdBy}` : "-"],
          ["Reason", m.reason || "-"], ["Reference", m.refDoc || "-"],
        ]}
        lines={[{ description: item?.name ?? m.itemId,
          sub: `${item?.code ?? ""} · Bin ${item?.binLocation ?? "-"} · Store ${item?.storeNumber || "-"}`,
          qty: m.qty, unit: item?.unit ?? "" }]}
        showRate={false}
        notes={["Material issued from store stock against the job / receiver above."]}
        printedBy={user?.username}
        extraSignatures={["Store Keeper", "Receiver"]}
      />
    </>
  );
}
