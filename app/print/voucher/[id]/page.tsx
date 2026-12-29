"use client";
import Link from "next/link";
import { use } from "react";
import { useStore } from "@/lib/store";
import { fmtDate, inr } from "@/lib/types";
import { firmForDoc } from "@/lib/firms";
import { voucherPrintData } from "@/lib/forging";
import { amountInWords } from "@/lib/amount-words";

/**
 * Voucher print — payment, receipt, journal, contra, debit/credit note,
 * sales/purchase invoice sab. Har line par account code ke saath.
 */
export default function PrintVoucher({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user, role } = useStore();
  const v = (db.vouchers ?? []).find((x) => x.id === id);
  const data = voucherPrintData(db, id);
  if (!v || !data) return <><h1>Voucher not found</h1>
    <p><Link href="/accounts">← Accounts</Link></p></>;
  if (role === "store_keeper") return <><h1>Accounts</h1>
    <div className="alert alert-info">Voucher print Manager aur Purchase ke liye hai.</div></>;
  const firm = firmForDoc(db, {});
  return (
    <>
      <p className="no-print flex"><Link href="/accounts">← Accounts</Link>
        <button className="btn btn-sm" onClick={() => window.print()}>
          Print {v.type} Voucher</button>
        {v.type === "Payment" && v.chequeNumber &&
          <Link className="btn btn-sm btn-ghost" href={`/print/cheque/${v.id}`}>
            Cheque Print</Link>}
      </p>
      <div className="print-doc">
        <div style={{ textAlign: "center" }}>
          <h2 style={{ margin: 0 }}>{firm.name}</h2>
          <div className="muted">{firm.billingAddress || firm.address}
            {firm.gstin ? ` · GSTIN ${firm.gstin}` : ""}</div>
          <h3 style={{ letterSpacing: ".12em", textTransform: "uppercase" }}>
            {v.type} Voucher</h3>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <div><b>Voucher No.:</b> {data.number}</div>
            <div><b>Date:</b> {fmtDate(data.date)}</div>
            <div><b>Status:</b> {v.status}</div>
          </div>
          <div>
            {data.party && <div><b>Party:</b> [{data.party.code}] {data.party.name}
              {data.party.gstin ? ` · GSTIN ${data.party.gstin}` : ""}</div>}
            {v.chequeNumber && <div><b>Cheque:</b> {v.chequeNumber}
              {v.bankName ? ` · ${v.bankName}` : ""}
              {v.chequeDate ? ` · ${fmtDate(v.chequeDate)}` : ""}</div>}
            <div><b>Prepared by:</b> {v.createdBy ?? "-"}</div>
          </div>
        </div>
        <p className="mt"><b>Narration:</b> {data.narration}</p>
        <div className="table-wrap mt"><table>
          <thead><tr><th>Account Code</th><th>Account</th><th>Note</th>
            <th>Debit ₹</th><th>Credit ₹</th></tr></thead>
          <tbody>
            {data.lines.map((l, i) => (
              <tr key={i}><td>{l.accountCode}</td><td>{l.accountName}</td>
                <td>{l.note ?? ""}</td>
                <td>{l.debit ? inr(l.debit) : ""}</td>
                <td>{l.credit ? inr(l.credit) : ""}</td></tr>))}
            <tr><td colSpan={3}><b>Total</b></td>
              <td><b>{inr(data.totalDebit)}</b></td>
              <td><b>{inr(data.totalCredit)}</b></td></tr>
          </tbody>
        </table></div>
        <p className="mt"><b>Amount in words:</b> {amountInWords(data.totalDebit)}</p>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 48 }}>
          <span>Prepared By{user?.username ? ` (@${user.username})` : ""}</span>
          <span>Checked By</span>
          <span>Authorised Signatory — for {firm.name}</span>
        </div>
        <p className="muted mt">This is a Computer Generated Document · DEMO</p>
      </div>
    </>
  );
}
