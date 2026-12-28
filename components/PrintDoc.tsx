"use client";
import type { FirmSnapshot } from "@/lib/types";
import { amountInWords } from "@/lib/amount-words";

/**
 * Tally-style long A4 print document (Sunny's reference photo, 27 Dec 2026),
 * modern clean version: centred title, boxed party blocks top-left,
 * document meta grid top-right, tall item table
 * (Sl No. | Description of Goods | Quantity | Rate | per | Amount),
 * charges rows, total qty + ₹ total, Notes, amount in words, PAN,
 * "for <Firm>" authorised signatory, Printed By + Date & Time of Printing,
 * "This is a Computer Generated Document". One family look for PO, GRN,
 * gate entry, issue slip, rejection note, challan and dispatch.
 */
export interface PrintParty {
  label: string; name: string; address?: string; gstin?: string;
  state?: string; stateCode?: string; phone?: string; email?: string;
}
export interface PrintLine {
  description: string; sub?: string; qty: number; unit: string;
  rate?: number; amount?: number;
}
export interface PrintDocProps {
  title: string;
  firm: FirmSnapshot;
  parties: PrintParty[];               // top-left blocks (Invoice To / Supplier / …)
  meta: [string, string][];            // top-right grid pairs
  lines: PrintLine[];
  showRate: boolean;
  charges?: [string, number][];        // e.g. Packing Charges, IGST
  totalLabel?: string;
  notes: string[];
  printedBy?: string;
  signatoryFor?: string;               // defaults to firm name
  extraSignatures?: string[];          // e.g. Store Keeper, Receiver
  children?: React.ReactNode;          // photo count note etc.
}

const money = (n: number) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = (n: number) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export default function PrintDoc(props: PrintDocProps) {
  const { firm, lines, showRate } = props;
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const linesTotal = lines.reduce((s, l) => s + (l.amount ?? (l.rate ?? 0) * l.qty), 0);
  const chargesTotal = (props.charges ?? []).reduce((s, [, v]) => s + v, 0);
  const grandTotal = linesTotal + chargesTotal;
  const printedAt = new Date().toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const metaPairs: [string, string][] = [];
  for (let i = 0; i < props.meta.length; i += 2)
    metaPairs.push([props.meta[i]?.[1] ?? "", props.meta[i + 1]?.[1] ?? ""]);
  const metaLabels: [string, string][] = [];
  for (let i = 0; i < props.meta.length; i += 2)
    metaLabels.push([props.meta[i]?.[0] ?? "", props.meta[i + 1]?.[0] ?? ""]);

  return (
    <div className="tally-doc">
      <h1 className="tally-title">{props.title}</h1>
      <div className="tally-box">
        <div className="tally-top">
          <div className="tally-parties">
            {props.parties.map((p, i) => (
              <div className="tally-party" key={i}>
                <div className="tally-party-label">{p.label}</div>
                <div className="tally-party-name">{p.name || "-"}</div>
                {p.address && <div className="tally-party-line">{p.address}</div>}
                {p.gstin && <div className="tally-party-line">GSTIN/UIN&nbsp;&nbsp;:&nbsp; {p.gstin}</div>}
                {(p.state || p.stateCode) && (
                  <div className="tally-party-line">
                    State Name{p.state ? ` : ${p.state}` : ""}{p.stateCode ? `, Code : ${p.stateCode}` : ""}
                  </div>)}
                {p.phone && <div className="tally-party-line">Phone : {p.phone}</div>}
                {p.email && <div className="tally-party-line">E-Mail : {p.email}</div>}
              </div>
            ))}
          </div>
          <div className="tally-meta">
            {metaLabels.map(([l1, l2], i) => (
              <div className="tally-meta-row" key={i}>
                <div className="tally-meta-cell">
                  <div className="tally-meta-label">{l1}</div>
                  <div className="tally-meta-value">{metaPairs[i][0] || " "}</div>
                </div>
                <div className="tally-meta-cell">
                  <div className="tally-meta-label">{l2}</div>
                  <div className="tally-meta-value">{metaPairs[i][1] || " "}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <table className="tally-table">
          <thead>
            <tr>
              <th className="tally-sl">Sl<br />No.</th>
              <th className="tally-desc">Description of Goods</th>
              <th className="tally-num">Quantity</th>
              {showRate && <><th className="tally-num">Rate</th><th className="tally-per">per</th><th className="tally-num">Amount</th></>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="tally-line">
                <td className="tally-sl">{i + 1}</td>
                <td className="tally-desc">
                  <strong>{l.description}</strong>
                  {l.sub && <div className="tally-sub">{l.sub}</div>}
                </td>
                <td className="tally-num"><strong>{qtyFmt(l.qty)} {l.unit}</strong></td>
                {showRate && <>
                  <td className="tally-num">{l.rate !== undefined ? money(l.rate) : ""}</td>
                  <td className="tally-per">{l.unit}</td>
                  <td className="tally-num"><strong>{money(l.amount ?? (l.rate ?? 0) * l.qty)}</strong></td>
                </>}
              </tr>
            ))}
            <tr className="tally-fill"><td colSpan={showRate ? 6 : 3} /></tr>
            {showRate && (props.charges ?? []).map(([label, value], i) => (
              <tr key={"c" + i} className="tally-charge">
                <td colSpan={5} className="tally-charge-label">{label}</td>
                <td className="tally-num"><strong>{money(value)}</strong></td>
              </tr>
            ))}
            <tr className="tally-total">
              <td colSpan={2} className="tally-total-label">{props.totalLabel ?? "Total"}</td>
              <td className="tally-num"><strong>{qtyFmt(totalQty)}</strong></td>
              {showRate && <><td /><td /><td className="tally-num tally-grand">₹ {money(grandTotal)}</td></>}
            </tr>
          </tbody>
        </table>

        <div className="tally-notes">
          {props.notes.map((note, i) => (
            <div key={i}><span>Note {i + 1}</span><span>:&nbsp; {note}</span></div>
          ))}
        </div>

        {showRate && (
          <div className="tally-words">
            <div className="tally-words-label">Amount Chargeable (in words)</div>
            <div className="tally-words-value">{amountInWords(grandTotal)}</div>
            <div className="tally-eoe">E. &amp; O.E</div>
          </div>
        )}

        <div className="tally-sign-row">
          <div className="tally-pan">
            {firm.pan && <>Company&apos;s PAN&nbsp;&nbsp;&nbsp;:&nbsp; <strong>{firm.pan}</strong></>}
            {firm.bankDetails && <div className="tally-bank">{firm.bankDetails}</div>}
            {firm.terms && <div className="tally-bank">{firm.terms}</div>}
            {(props.extraSignatures ?? []).map((s, i) => (
              <div className="tally-extra-sign" key={i}>{s} ______________________</div>
            ))}
            {props.children}
          </div>
          <div className="tally-signatory">
            <div>for <strong>{props.signatoryFor ?? firm.name}</strong></div>
            <div className="tally-sign-space" />
            <div className="tally-sign-label">Authorised Signatory</div>
          </div>
        </div>
      </div>
      <div className="tally-footer">
        <span>Printed By&nbsp;&nbsp;&nbsp;:&nbsp; {props.printedBy || "-"}</span>
        <span>Date &amp; Time of Printing&nbsp;&nbsp;&nbsp;:&nbsp; {printedAt}</span>
      </div>
      <div className="tally-computer">This is a Computer Generated Document</div>
    </div>
  );
}
