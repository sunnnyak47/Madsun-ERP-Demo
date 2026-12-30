"use client";
import Link from "next/link";
import { use, useState } from "react";
import { Field } from "@/components/ui";
import { defaultFirmOf } from "@/lib/firms";
import { jobByNumber } from "@/lib/job-card";
import { certificate, ELEMENTS, saveChemistry } from "@/lib/quality";
import { useStore } from "@/lib/store";
import { fmtDate } from "@/lib/types";

const n = (v: number, d = 2) => v.toLocaleString("en-IN", { maximumFractionDigits: d });
const NONE = "Not recorded";

/** Test certificate: sirf wahi chhapta hai jo jaanch mein darj hua. Khaali cheez "Not recorded" dikhti hai. */
export default function CertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const key = decodeURIComponent(use(params).id);
  const { db, ready, role } = useStore();
  if (!ready) return null;
  const back = jobByNumber(db, key) ? <Link href={`/job-cards/${key}`}>Back to {key}</Link> : <Link href="/quality">Back to Quality</Link>;
  if (role !== "manager") return <><h1>Test certificate</h1><p>Only the Manager can print certificates. {back}</p></>;
  const c = certificate(db, key);
  if ("error" in c) return <><h1>No certificate</h1><p>{c.error} {back}</p></>;
  const firm = defaultFirmOf(db), customer = db.customers.find((x) => x.id === c.customerId);
  const item = db.items.find((i) => i.id === c.itemId), steel = db.items.find((i) => i.id === c.steelId);
  const chem = ELEMENTS.filter((e) => c.chemistry?.[e] !== undefined);
  const meta: [string, string][] = [
    ["Certificate No.", c.number], ["Date", fmtDate(c.date)], ["Order No.", c.order || "-"], ["Invoice No.", c.invoice ? `${c.invoice}${c.invoiceDate ? `, ${fmtDate(c.invoiceDate)}` : ""}` : "-"],
  ];
  const tests: [string, string, string][] = [
    ["Hardness", `${n(c.lo)} to ${n(c.hi)} ${c.unit}`, c.high !== undefined && c.high > c.low ? `${n(c.low)} to ${n(c.high)} ${c.unit}` : `${n(c.low)} ${c.unit}`],
    [`Crack check${c.method ? `, ${c.method}` : ""}`, "No crack", c.crack || NONE],
    ["Size check with drawing", "As per drawing", c.size || NONE],
    ["Pieces tested", "-", c.tested ? n(c.tested, 0) : NONE],
  ];
  return (
    <>
      <div className="no-print"><p className="flex">{back}<button className="btn btn-sm" onClick={() => window.print()}>Print certificate</button></p>
        <Chemistry key={c.heat} heat={c.heat} steelId={c.steelId} has={chem.length > 0} now={c.chemistry ?? {}} /></div>
      <div className="tally-doc cert-doc" data-no-translate>
        <h1 className="tally-title">Test Certificate</h1>
        <div className="tally-box">
          <div className="tally-top">
            <div className="tally-parties">
              <div className="tally-party"><div className="tally-party-name">{firm.name}</div><div className="tally-party-line">{firm.address}</div>
                {firm.phone && <div className="tally-party-line">Phone : {firm.phone}</div>}</div>
              <div className="tally-party"><div className="tally-party-label">Customer</div>
                <div className="tally-party-name">{customer?.name ?? "-"}</div>{customer?.address && <div className="tally-party-line">{customer.address}</div>}</div>
            </div>
            <div className="tally-meta">{[0, 2].map((i) => <div className="tally-meta-row" key={i}>{meta.slice(i, i + 2).map(([a, b]) => (
              <div className="tally-meta-cell" key={a}><div className="tally-meta-label">{a}</div><div className="tally-meta-value">{b}</div></div>))}</div>)}</div>
          </div>
          <Block title="Goods" head={["Item", "Pieces", "Weight of one piece", "Total weight"]}
            rows={[[`${item?.name ?? "-"}${item?.code ? ` (${item.code})` : ""}`, n(c.pieces, 0), `${n(c.pieceKg, 3)} kg`, `${n(c.pieces * c.pieceKg)} kg`]]} />
          <Block title="Steel" head={["Steel", "Heat number", "Mill certificate", "Heat treatment"]}
            rows={[[steel?.name ?? "-", c.heat || NONE, c.mill || NONE, c.heatTreated === "Yes" ? "Done" : c.heatTreated === "No" ? "Not needed" : NONE]]} />
          {chem.length > 0 ? <Block title="Chemistry (%), from the mill certificate" head={[...chem]} rows={[chem.map((e) => n(c.chemistry![e]!, 4))]} />
            : <div className="tally-notes">Chemistry : see mill certificate {c.mill || NONE}</div>}
          <Block title={`Test results, test ${c.test}`} head={["Check", "Required", "Found"]} rows={tests} />
          <div className="tally-notes"><strong>Result : Pass</strong>
            <span>We certify that the goods above were made from the heat shown, and that the results are from our own records of this lot.</span></div>
          <div className="tally-sign-row"><div className="tally-pan">Tested by : <strong>{c.tester || "-"}</strong></div>
            <div className="tally-signatory"><div>for <strong>{firm.name}</strong></div><div className="tally-sign-space" /><div className="tally-sign-label">Quality in charge</div></div></div>
        </div>
      </div>
    </>);
}
const Block = ({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) => (
  <div className="cert-block"><div className="cert-title">{title}</div><div className="invoice-scroll"><table className="tally-table">
    <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table></div></div>);

function Chemistry({ heat, steelId, has, now }: { heat: string; steelId: string; has: boolean; now: Partial<Record<string, number>> }) {
  const { act, saving } = useStore();
  const [open, setOpen] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(ELEMENTS.map((e) => [e, now[e] === undefined ? "" : String(now[e])])));
  if (!heat) return <div className="alert alert-info">No heat number is recorded for this lot, so the certificate cannot show its steel.</div>;
  if (!open) return <p><button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>{has ? "Change chemistry" : "Add chemistry of the steel"}</button></p>;
  return (
    <form className="card" noValidate onSubmit={(e) => { e.preventDefault(); const x = act((d) => saveChemistry(d, heat, steelId, f)); setErr(x); if (!x) setOpen(false); }}>
      <h2>Chemistry of heat <span data-no-translate>{heat}</span></h2><p className="muted">Copy the percent from the mill certificate. It prints on every certificate of this heat.</p>
      <div className="form-grid cert-chem">{ELEMENTS.map((x) => <Field key={x} label={`${x} (%)`}><input type="number" min="0" step="any" inputMode="decimal" value={f[x]} onChange={(e) => setF({ ...f, [x]: e.target.value })} /></Field>)}</div>
      {err && <div className="alert alert-error" role="alert">{err}</div>}
      <div className="flex mt"><button className="btn" disabled={saving}>Save chemistry</button><button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Close</button></div>
    </form>);
}
