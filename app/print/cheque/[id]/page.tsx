"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import { voucherPrintData } from "@/lib/forging";
import { amountInWords } from "@/lib/amount-words";

/**
 * Cheque print format — Payment voucher se. Bank cheque leaf par
 * print karne se pehle ek plain paper par alignment test kar lo;
 * har bank ka leaf size alag hota hai.
 */
export default function PrintCheque({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, role } = useStore();
  const v = (db.vouchers ?? []).find((x) => x.id === id);
  const data = voucherPrintData(db, id);
  if (!v || !data) return <><h1>Voucher not found</h1>
    <p><Link href="/accounts">← Accounts</Link></p></>;
  if (role === "store_keeper") return <><h1>Accounts</h1>
    <div className="alert alert-info">Cheque print Manager aur Purchase ke liye hai.</div></>;
  const firm = firmForDoc(db, {});
  const payee = v.payeeName || data.party?.name || "";
  const amount = data.cheque?.amount ?? data.totalCredit;
  return (
    <>
      <p className="no-print flex"><Link href="/accounts">← Accounts</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Cheque</button>
        <Link className="btn btn-sm btn-ghost" href={`/print/voucher/${v.id}`}>
          Voucher Print</Link>
      </p>
      <p className="no-print muted">Bank cheque leaf par print karne se pehle ek
        plain paper par test print karke alignment check kar lo.</p>
      <div className="print-doc" style={{ maxWidth: 760 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div><b>{v.bankName || "Bank"}</b>
            <div className="muted">{firm.name}</div></div>
          <div style={{ textAlign: "right" }}>
            <div>Date: <b>{fmtDate(v.chequeDate ?? v.date)}</b></div>
            <div>Cheque No.: <b>{v.chequeNumber ?? "—"}</b></div>
          </div>
        </div>
        <div className="mt" style={{ fontSize: 17 }}>
          Pay <b style={{ borderBottom: "1.5px solid #344054", padding: "0 12px" }}>
            {payee || "________________________"}</b> or Bearer
        </div>
        <div className="mt" style={{ fontSize: 15 }}>
          Rupees <b style={{ borderBottom: "1.5px solid #344054", padding: "0 12px" }}>
            {amountInWords(amount)}</b>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between",
          alignItems: "flex-end", marginTop: 28 }}>
          <div className="muted">A/c Payee only · Voucher {v.number}
            {data.party ? ` · [${data.party.code}] ${data.party.name}` : ""}</div>
          <div style={{ border: "1.5px solid #344054", borderRadius: 6,
            padding: "10px 18px", fontSize: 19 }}>
            ₹ <b>{inr(amount).replace("₹", "").trim()}</b>
          </div>
        </div>
        <div style={{ textAlign: "right", marginTop: 44 }}>
          <div>for {firm.name}</div>
          <div className="muted" style={{ marginTop: 28 }}>Authorised Signatory</div>
        </div>
      </div>
    </>
  );
}
