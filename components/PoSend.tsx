"use client";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "@/lib/store";

interface SentRow {
  id: string; channel: string; recipient: string; status: string;
  sentBy: string; createdAt: string;
}
const CHANNEL_LABEL: Record<string, string> = {
  email: "Email", whatsapp: "WhatsApp", pdf_download: "PDF download",
};
const STATUS_LABEL: Record<string, string> = {
  sent: "sent", failed: "failed", "not-configured": "email not configured",
  "suppressed-staging": "staging — not sent", link_opened: "link opened",
  downloaded: "downloaded",
};

/** One-click PO to supplier: Email (PDF attached) / WhatsApp / PDF. */
export default function PoSend({ poId, poNumber, supplierEmail, supplierWhatsapp }: {
  poId: string; poNumber: string; supplierEmail: string; supplierWhatsapp: string;
}) {
  const { offline } = useStore();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(supplierEmail || "");
  const [whatsapp, setWhatsapp] = useState(supplierWhatsapp || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<SentRow[]>([]);

  const loadLog = useCallback(async () => {
    try {
      const r = await fetch(`/api/po/${poId}/send`);
      const j = await r.json().catch(() => ({}));
      if (r.ok) setLog(j.log ?? []);
    } catch { /* ignore */ }
  }, [poId]);
  useEffect(() => { void loadLog(); }, [loadLog]);

  const sent = log.some((l) =>
    (l.channel === "email" && l.status === "sent") || l.channel === "whatsapp");

  const send = async (channel: "email" | "whatsapp") => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await fetch(`/api/po/${poId}/send`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, to: channel === "email" ? email : whatsapp }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Sending the PO failed.");
      else {
        setMsg(j.message);
        if (channel === "whatsapp" && j.link) window.open(j.link, "_blank");
      }
      await loadLog();
    } finally { setBusy(false); }
  };

  return (
    <span className="photo-attach">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(!open)}>
        {offline ? "PO PDF" : `Send to supplier${sent ? " (sent)" : ""}`}
      </button>
      {sent && <span className="badge badge-green" style={{ marginLeft: 6 }}>Sent to supplier</span>}
      {open && (
        <span className="po-send-panel" style={{ display: "block" }}>
          <strong>{offline ? `${poNumber} PDF` : `Send ${poNumber} to supplier`}</strong>
          {err && <span className="alert alert-error photo-err" style={{ display: "block", marginTop: 8 }}>{err}</span>}
          {msg && <span className="alert alert-ok photo-err" style={{ display: "block", marginTop: 8 }}>{msg}</span>}
          {!offline && <><label className="field" style={{ marginTop: 10 }}><span>Supplier Email</span>
            <input type="email" inputMode="email" autoComplete="email" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="supplier@example.com" /></label>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void send("email")}>
            {busy ? "Sending…" : "Email PO (with PDF)"}
          </button>
          <label className="field" style={{ marginTop: 12 }}><span>Supplier WhatsApp Number</span>
            <input type="tel" inputMode="tel" autoComplete="tel" value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)} placeholder="98140 00000" /></label></>}
          <span className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
            {!offline && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void send("whatsapp")}>
              Send on WhatsApp
            </button>}
            <a className="btn btn-ghost btn-sm" href={`/api/po/${poId}/pdf`}
              onClick={() => setTimeout(() => void loadLog(), 1500)}>
              Download PO PDF
            </a>
          </span>
          <span className="muted photo-note">
            {offline ? "This software works without internet. Print the PDF, or copy it to a pen drive."
              : "A ready message will open on WhatsApp; download the PDF and attach it in the chat (the WhatsApp link does not attach the PDF automatically)."}
          </span>
          {log.length > 0 && (
            <span className="po-sent-log" style={{ display: "block" }}>
              <strong>Sending record:</strong>
              {log.slice(0, 5).map((l) => (
                <span key={l.id} style={{ display: "block" }}>
                  {new Date(l.createdAt).toLocaleString("en-IN")} · {CHANNEL_LABEL[l.channel] || l.channel}
                  {l.recipient ? ` → ${l.recipient}` : ""} · {STATUS_LABEL[l.status] || l.status} · @{l.sentBy}
                </span>
              ))}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
