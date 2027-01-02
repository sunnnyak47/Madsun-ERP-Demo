"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";
import type { TaxInvoiceLine } from "@/lib/types";
import { dispatchBill } from "@/lib/billing";
import { r2, STATE_NAMES } from "@/lib/gst";
import { amountInWords } from "@/lib/amount-words";

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const COPIES = ["Original for Recipient", "Duplicate for Transporter", "Triplicate for Supplier"];

/** GST Tax Invoice — sab ank dispatch.invoice ki jami hui copy se, yahan kuch nahi ginta. */
export default function PrintInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { db, user, role } = useStore();
  const [copies, setCopies] = useState(1);
  const back = <Link href="/dispatch">← Dispatch</Link>;
  if (role !== "manager") return <><h1>Tax Invoice</h1><p>Only the Manager can open tax invoices. {back}</p></>;
  const d = db.dispatches.find((x) => x.id === id);
  if (!d) return <><h1>Invoice not found</h1><p>{back}</p></>;
  if (!d.invoiced) return <><h1>No tax invoice yet</h1><p>{d.number} has not been billed. Create the invoice on the Dispatch page. {back}</p></>;
  const inv = dispatchBill(db, d).invoice;
  const { firm, customer, interState } = inv;
  const state = (code: string) => `${STATE_NAMES[code] ?? "-"}, Code : ${code}`;
  const tax = r2(inv.cgst + inv.sgst + inv.igst);

  // HSN + rate ke hisaab se tax summary
  const hsn = new Map<string, Pick<TaxInvoiceLine, "hsn" | "gstRate" | "taxable" | "cgst" | "sgst" | "igst">>();
  for (const l of inv.lines) {
    const g = hsn.get(`${l.hsn}|${l.gstRate}`) ?? { hsn: l.hsn, gstRate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    for (const k of ["taxable", "cgst", "sgst", "igst"] as const) g[k] = r2(g[k] + l[k]);
    hsn.set(`${l.hsn}|${l.gstRate}`, g);
  }
  const units = new Set(inv.lines.map((l) => l.unit));
  const meta: [string, string][] = [
    ["Invoice No.", d.invoiceNumber ?? "-"], ["Dated", d.invoicedDate ? fmtDate(d.invoicedDate) : "-"],
    ["Dispatch Note", `${d.number} · ${fmtDate(d.date)}`], ["Buyer's Order No.", d.orderNumber || "-"],
    ["Dispatched Through", d.transporter || "-"], ["LR No.", d.lrNumber || "-"],
    ["Vehicle No.", d.vehicle || "-"], ["E-way Bill No.", d.ewayBillNumber ?? "-"],
    ["Place of Supply", state(customer.stateCode)], ["Reverse Charge", "No"],
  ];

  return (
    <>
      <p className="no-print flex">{back}
        <select aria-label="Copies to print" style={{ width: "auto" }} value={copies} onChange={(e) => setCopies(+e.target.value)}>
          <option value={1}>1 copy (Original)</option>
          <option value={2}>2 copies</option>
          <option value={3}>3 copies (Original, Transporter, Supplier)</option>
        </select>
        <button className="btn btn-sm" onClick={() => window.print()}>Print Tax Invoice</button></p>
      {COPIES.slice(0, copies).map((copy) => (
        <div className="tally-doc invoice-doc" key={copy}>
          <div className="invoice-copy">{copy}</div>
          <h1 className="tally-title">Tax Invoice</h1>
          <div className="tally-box">
            <div className="tally-top">
              <div className="tally-parties">
                <div className="tally-party">
                  <div className="tally-party-name">{firm.name}</div>
                  <div className="tally-party-line">{firm.billingAddress || firm.address}</div>
                  <div className="tally-party-line">GSTIN/UIN&nbsp;:&nbsp;<strong>{firm.gstin}</strong></div>
                  <div className="tally-party-line">State Name : {firm.state || STATE_NAMES[firm.stateCode] || "-"}, Code : {firm.stateCode}</div>
                  {firm.phone && <div className="tally-party-line">Phone : {firm.phone}</div>}
                  {firm.email && <div className="tally-party-line">E-Mail : {firm.email}</div>}
                </div>
                <div className="tally-party">
                  <div className="tally-party-label">Buyer (Bill to / Ship to)</div>
                  <div className="tally-party-name">{customer.name}</div>
                  <div className="tally-party-line">{customer.address}{customer.pincode && !customer.address.includes(customer.pincode) ? ` - ${customer.pincode}` : ""}</div>
                  <div className="tally-party-line">GSTIN/UIN&nbsp;:&nbsp;<strong>{customer.gst || "Unregistered"}</strong></div>
                  <div className="tally-party-line">State Name : {state(customer.stateCode)}</div>
                  {customer.phone && <div className="tally-party-line">Phone : {customer.phone}</div>}
                </div>
              </div>
              <div className="tally-meta">
                {Array.from({ length: meta.length / 2 }, (_, i) => (
                  <div className="tally-meta-row" key={i}>
                    {[meta[i * 2], meta[i * 2 + 1]].map(([label, value]) => (
                      <div className="tally-meta-cell" key={label}>
                        <div className="tally-meta-label">{label}</div>
                        <div className="tally-meta-value">{value}</div>
                      </div>))}
                  </div>))}
              </div>
            </div>

            <div className="invoice-scroll"><table className="tally-table">
              <thead><tr>
                <th className="tally-sl">Sl<br />No.</th><th className="tally-desc">Description of Goods</th>
                <th>HSN</th><th className="tally-num">GST</th><th className="tally-num">Quantity</th>
                <th className="tally-num">Rate</th><th className="tally-per">per</th><th className="tally-num">Amount</th>
              </tr></thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={i} className="tally-line">
                    <td className="tally-sl">{i + 1}</td>
                    <td className="tally-desc"><strong>{l.name}</strong>
                      <div className="tally-sub">{[l.code, l.gradeName].filter(Boolean).join(" · ")}</div></td>
                    <td className="tally-num">{l.hsn}</td><td className="tally-num">{l.gstRate}%</td>
                    <td className="tally-num"><strong>{qtyFmt(l.qty)} {l.unit}</strong></td>
                    <td className="tally-num">{money(l.rate)}</td><td className="tally-per">{l.unit}</td>
                    <td className="tally-num"><strong>{money(l.taxable)}</strong></td>
                  </tr>))}
                <tr className="tally-fill invoice-fill"><td colSpan={8} /></tr>
                {([["Taxable Value", inv.taxable, true],
                  ["CGST", inv.cgst, !interState], ["SGST", inv.sgst, !interState], ["IGST", inv.igst, interState],
                  ["Round Off", inv.roundOff, inv.roundOff !== 0]] as [string, number, boolean][])
                  .filter(([, , show]) => show).map(([label, value]) => (
                    <tr key={label}><td colSpan={7} className="tally-charge-label">{label}</td>
                      <td className="tally-num"><strong>{money(value)}</strong></td></tr>))}
                <tr className="tally-total">
                  <td colSpan={4} className="tally-total-label">Total</td>
                  <td className="tally-num">{units.size === 1 ? `${qtyFmt(inv.lines.reduce((s, l) => s + l.qty, 0))} ${inv.lines[0].unit}` : ""}</td>
                  <td colSpan={3} className="tally-num tally-grand">₹ {money(inv.total)}</td>
                </tr>
              </tbody>
            </table></div>

            <div className="tally-words">
              <div className="tally-words-label">Amount Chargeable (in words)</div>
              <div className="tally-words-value">{amountInWords(inv.total)}</div>
              <div className="tally-eoe">E. &amp; O.E</div>
              {inv.advance > 0 && <div>Advance adjusted : ₹ {money(inv.advance)} · <strong>Balance payable : ₹ {money(r2(inv.total - inv.advance))}</strong></div>}
            </div>

            <div className="invoice-scroll"><table className="tally-table invoice-hsn">
              <thead><tr><th>HSN/SAC</th><th>Taxable Value</th>
                {interState ? <><th>IGST %</th><th>IGST</th></>
                  : <><th>CGST %</th><th>CGST</th><th>SGST %</th><th>SGST</th></>}
                <th>Total Tax</th></tr></thead>
              <tbody>{[...hsn.values()].map((g) => (
                <tr key={g.hsn + g.gstRate}><td>{g.hsn}</td><td className="tally-num">{money(g.taxable)}</td>
                  {interState ? <><td className="tally-num">{g.gstRate}%</td><td className="tally-num">{money(g.igst)}</td></>
                    : <><td className="tally-num">{r2(g.gstRate / 2)}%</td><td className="tally-num">{money(g.cgst)}</td>
                      <td className="tally-num">{r2(g.gstRate / 2)}%</td><td className="tally-num">{money(g.sgst)}</td></>}
                  <td className="tally-num">{money(r2(g.cgst + g.sgst + g.igst))}</td></tr>))}
              </tbody>
            </table></div>
            <div className="tally-notes"><div>Tax Amount (in words) : <strong>{amountInWords(tax)}</strong></div></div>

            <div className="tally-sign-row">
              <div className="tally-pan">
                {firm.pan && <div>Company&apos;s PAN : <strong>{firm.pan}</strong></div>}
                {firm.bankDetails && <div className="tally-bank"><strong>Bank Details</strong>{"\n"}{firm.bankDetails}</div>}
                {firm.terms && <div className="tally-bank"><strong>Terms</strong>{"\n"}{firm.terms}</div>}
                <div className="tally-bank"><strong>Declaration</strong>{"\n"}We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</div>
              </div>
              <div className="tally-signatory">
                <div>for <strong>{firm.name}</strong></div><div className="tally-sign-space" />
                <div className="tally-sign-label">Authorised Signatory</div>
              </div>
            </div>
          </div>
          <div className="tally-footer"><span>Printed By&nbsp;:&nbsp;{user?.username ?? "-"}</span>
            <span>This is a Computer Generated Invoice</span></div>
        </div>))}
    </>
  );
}
