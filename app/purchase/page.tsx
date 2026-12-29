"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStore, uid, nextNumber, addLedger, stockOf } from "@/lib/store";
import { fmtDate, inr, isOpenPO, todayISO } from "@/lib/types";
import { Badge, Field, statusTone } from "@/components/ui";
import PhotoAttach from "@/components/PhotoAttach";
import PoSend from "@/components/PoSend";
import { useFilterParam, scrollToId } from "@/lib/use-filter";
import FilterBanner from "@/components/FilterBanner";
import FirmSelect from "@/components/FirmSelect";
import { stampFirm } from "@/lib/firms";
import { deadStockOf, openPoCover, lastPoRate } from "@/lib/owner-control";

export default function Purchase() {
  const { db, act, role, user, saving } = useStore();
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const [note, setNote] = useState<{ section: string; err: string | null; msg: string | null }>({ section: "", err: null, msg: null });
  const [filter, setFilter] = useFilterParam();
  useEffect(() => {
    if (filter === "pending-pr") scrollToId("pr-section");
    if (filter === "open-pos") scrollToId("po-section");
    if (filter === "qc-pending") scrollToId("qc-section");
    if (filter === "gate-entry") scrollToId("gate-section");
  }, [filter]);
  const SectionNote = ({ id }: { id: string }) => note.section === id ? (<>
    {note.err && <div className="alert alert-error" role="alert">{note.err}</div>}
    {note.msg && <div className="alert alert-ok" role="status">{note.msg}</div>}
  </>) : null;
  const item = (id: string) => db.items.find((i) => i.id === id);
  const supplier = (id: string) => db.suppliers.find((s) => s.id === id)?.name ?? "-";
  // Har click ka jawab usi section mein dikhega jahan button hai — page ke
  // top par chhupa error "button dead hai" jaisa lagta tha (Sunny, 27 Dec).
  const done = (e: string | null, ok: string, section = "") => {
    setErr(e); setMsg(e ? null : ok);
    if (section) { setNote({ section, err: e, msg: e ? null : ok }); scrollToId(section); }
  };

  /* PR form */
  const [pr, setPr] = useState({ itemId: "", qty: "", reason: "" });
  const createPR = () => done(act((d) => {
    const it = d.items.find((i) => i.id === (pr.itemId || d.items[0]?.id));
    if (!it || +pr.qty <= 0) return "Select item and enter quantity.";
    const pendingOnPO = d.pos.filter((p) => isOpenPO(p))
      .flatMap((p) => p.lines).filter((l) => l.itemId === it.id)
      .reduce((s, l) => s + Math.max(0, l.qty - l.receivedQty), 0);
    if (pendingOnPO >= +pr.qty)
      return `Open PO already covers this shortage — ${pendingOnPO} ${it.unit} of ${it.name} is pending delivery. Duplicate PR not created.`;
    d.prs.unshift({ id: uid(), number: nextNumber(d, "PR"), date: todayISO(), itemId: it.id, qty: +pr.qty,
      requestedBy: user ? `${user.displayName} (@${user.username})` : "Store",
      reason: pr.reason || "Stock requirement", status: "Pending Approval" });
  }), "Purchase Requisition created. Manager approval is now needed.", "pr-section");

  const decidePR = (id: string, ok: boolean) => done(act((d) => {
    if (role !== "manager") return "Only the Manager can approve a Purchase Requisition.";
    const r = d.prs.find((x) => x.id === id); if (r) r.status = ok ? "Approved" : "Rejected";
  }), ok ? "PR approved. Purchase / Store Keeper ab isse PO bana sakte hain." : "PR rejected.", "pr-section");

  /* PO form */
  const approvedPRs = db.prs.filter((p) => p.status === "Approved");
  const [po, setPo] = useState({ prId: "", supplierId: "", expectedDate: todayISO(), directReason: "", firmId: "" });
  const [poLines, setPoLines] = useState([{ itemId: "", qty: "", rate: "" }]);
  // PR par pehle se kitni qty PO ho chuki hai (cancelled nahi ginta,
  // short-closed sirf received ginta hai — balance dobara order ho sakta hai).
  const prCommitted = (prId: string, excludePoId?: string) => db.pos
    .filter((x) => x.prId === prId && x.id !== excludePoId && x.status !== "Cancelled")
    .flatMap((x) => x.lines.map((l) => ({ ...l, status: x.status })))
    .reduce((s, l) => s + (l.status === "Short Closed" ? l.receivedQty : l.qty), 0);
  const loadPR = (prId: string) => {
    setPo({ ...po, prId });
    const r = db.prs.find((x) => x.id === prId);
    if (r) {
      const balance = Math.max(0, r.qty - prCommitted(r.id));
      setPoLines([{ itemId: r.itemId, qty: String(balance), rate: String(item(r.itemId)?.rate ?? "") }]);
    }
  };
  const createPO = () => done(act((d) => {
    if (!po.prId && role !== "manager")
      return "PO bina approved PR ke nahi ban sakta. Pehle PR Manager se approve karwao — direct PO sirf Manager reason ke saath bana sakta hai.";
    if (!po.prId && !po.directReason.trim())
      return "Manager direct PO ke liye reason compulsory hai (PR kyun nahi hai).";
    if (po.prId) {
      const r0 = d.prs.find((x) => x.id === po.prId);
      if (!r0 || r0.status !== "Approved") return "Selected PR Manager-approved nahi hai. PO blocked.";
    }
    const supplierId = po.supplierId || d.suppliers[0]?.id;
    const lines = poLines.filter((l) => +l.qty > 0).map((l) => ({
      itemId: l.itemId || d.items[0].id, qty: +l.qty, rate: +l.rate || 0, receivedQty: 0 }));
    if (!supplierId || lines.length === 0) return "Select supplier and add at least one item line with quantity.";
    if (po.prId) {
      const r = d.prs.find((x) => x.id === po.prId)!;
      const extra = lines.find((l) => l.itemId !== r.itemId);
      if (extra) return `PO mein sirf approved PR wala item (${item(r.itemId)?.name}) ja sakta hai. Doosra item chahiye to uska alag PR approve karwao.`;
      const poQty = lines.reduce((s, l) => s + l.qty, 0);
      const already = prCommitted(r.id);
      if (already + poQty > r.qty)
        return `PO qty ${poQty} approved PR ${r.number} ki qty ${r.qty} se zyada hai (pehle se PO par ${already}). Approved se zyada PO nahi banega — zyada chahiye to naya PR Manager se approve karwao.`;
    }
    const number = nextNumber(d, "PO");
    const newPo = { id: uid(), number, date: todayISO(), supplierId, prId: po.prId || undefined,
      directReason: po.prId ? undefined : po.directReason.trim(),
      expectedDate: po.expectedDate, lines, status: "Open" as const,
      approvedBy: po.prId ? (d.prs.find((x) => x.id === po.prId)?.decidedBy || "Manager") : (user?.username || "Manager") };
    stampFirm(d, newPo, po.firmId || undefined);
    d.pos.unshift(newPo);
    const r = d.prs.find((x) => x.id === po.prId); if (r) r.status = "PO Created";
    return undefined;
  }), "Purchase Order created and released to supplier. Maal aaye to Step 3 mein Gate Entry karo.", "po-section");


  /* PO cancel / short-close / amend — sirf Manager, reason compulsory */
  const [managePoId, setManagePoId] = useState("");
  const [manageReason, setManageReason] = useState("");
  const [amendLines, setAmendLines] = useState<{ itemId: string; qty: string; rate: string }[]>([]);
  const [amendDate, setAmendDate] = useState("");
  const managePO = db.pos.find((x) => x.id === managePoId);
  const openManage = (poId: string) => {
    const target = db.pos.find((x) => x.id === poId);
    setManagePoId(poId); setManageReason("");
    setAmendLines(target?.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qty), rate: String(l.rate) })) ?? []);
    setAmendDate(target?.expectedDate ?? todayISO());
    setTimeout(() => scrollToId("po-manage"), 60);
  };
  const closePO = (mode: "Cancelled" | "Short Closed") => {
    const e = act((d) => {
      if (role !== "manager") return "PO cancel/short-close sirf Manager kar sakta hai.";
      const target = d.pos.find((x) => x.id === managePoId);
      if (!target) return "Pehle PO select karo.";
      if (!manageReason.trim()) return `${target.number}: ${mode === "Cancelled" ? "cancel" : "short-close"} ka reason compulsory hai.`;
      const awaiting = d.gateEntries.some((g) => g.poId === target.id && g.status === "Awaiting QC" && g.kind !== "Replacement");
      if (awaiting) return `${target.number}: gate par maal QC pending hai — pehle QC/GRN karo, phir PO band karo.`;
      const received = target.lines.reduce((s, l) => s + l.receivedQty, 0);
      if (mode === "Cancelled" && received > 0)
        return `${target.number}: kuch maal receive ho chuka hai — Cancel nahi, Short Close karo.`;
      if (mode === "Short Closed" && received <= 0)
        return `${target.number}: kuch receive hi nahi hua — Short Close nahi, Cancel karo.`;
      target.status = mode;
      target.closureReason = manageReason.trim();
      target.closedBy = user?.username;
      target.closedDate = todayISO();
      // PR balance ke liye wapas Approved — balance qty ka naya PO ban sakega.
      if (target.prId) {
        const r = d.prs.find((x) => x.id === target.prId);
        if (r && r.status === "PO Created") r.status = "Approved";
      }
    });
    done(e, mode === "Cancelled"
      ? `${managePO?.number} cancel ho gaya. Stock par koi asar nahi (maal aaya hi nahi tha) — PR balance ke liye wapas Approved ho gaya, audit log mein darj hai.`
      : `${managePO?.number} short-close ho gaya. Jo receive hua woh stock mein hai, baaki qty band — PR balance ke liye wapas Approved, audit log mein darj hai.`, "po-section");
    if (!e) { setManagePoId(""); setManageReason(""); }
  };
  const amendPO = () => {
    const e = act((d) => {
      if (role !== "manager") return "PO amend sirf Manager kar sakta hai.";
      const target = d.pos.find((x) => x.id === managePoId);
      if (!target) return "Pehle PO select karo.";
      if (!manageReason.trim()) return `${target.number}: amend ka reason compulsory hai.`;
      const changes: string[] = [];
      target.lines.forEach((l, i) => {
        const nextQty = +amendLines[i]?.qty || 0;
        const nextRate = +amendLines[i]?.rate || 0;
        const awaitingQty = d.gateEntries
          .filter((g) => g.poId === target.id && g.status === "Awaiting QC" && g.kind !== "Replacement")
          .flatMap((g) => g.lines).filter((x) => x.itemId === l.itemId)
          .reduce((s, x) => s + x.qty, 0);
        if (nextQty < l.receivedQty + awaitingQty)
          changes.push(`__BLOCK__${item(l.itemId)?.name}: qty ${nextQty} received + gate par aaye ${l.receivedQty + awaitingQty} se kam nahi ho sakti.`);
        if (nextQty !== l.qty) changes.push(`${item(l.itemId)?.name} qty ${l.qty} → ${nextQty}`);
        if (nextRate !== l.rate) changes.push(`${item(l.itemId)?.name} rate ${l.rate} → ${nextRate}`);
        l.qty = nextQty; l.rate = nextRate;
      });
      const blocked = changes.find((c) => c.startsWith("__BLOCK__"));
      if (blocked) return blocked.replace("__BLOCK__", "");
      if (amendDate && amendDate !== target.expectedDate) {
        changes.push(`Expected date ${target.expectedDate} → ${amendDate}`);
        target.expectedDate = amendDate;
      }
      if (!changes.length) return "Kuch badla hi nahi — qty, rate ya expected date badlo, phir amend karo.";
      if (target.prId) {
        const r = d.prs.find((x) => x.id === target.prId);
        if (r) {
          const mine = target.lines.filter((l) => l.itemId === r.itemId).reduce((s, l) => s + l.qty, 0);
          if (prCommitted(r.id, target.id) + mine > r.qty)
            return `${target.number}: amend qty approved PR ${r.number} ki qty ${r.qty} se zyada hai. Zyada chahiye to naya PR approve karwao.`;
        }
      }
      target.amendments = [...(target.amendments ?? []), {
        date: todayISO(), by: user?.username ?? "manager",
        reason: manageReason.trim(), changes,
      }];
      if (target.lines.every((l) => l.receivedQty >= l.qty)) target.status = "Closed";
      else if (target.lines.some((l) => l.receivedQty > 0)) target.status = "Partially Received";
    });
    done(e, `${managePO?.number} amend ho gaya — kya badla aur kyun, audit log mein darj hai. Supplier ko naya PO print/WhatsApp bhej do.`, "po-section");
    if (!e) { setManagePoId(""); setManageReason(""); }
  };

  /* Gate entry */
  const openPOs = db.pos.filter((p) => isOpenPO(p));
  // Replacement pending = rejected/returned qty − replacement gate qty already
  // received against it. Fully-replaced notes leave the list, and a fresh
  // rejection (e.g. 5 pcs rejected inside a replacement) shows up here with
  // its own pending qty so the chain visibly moves forward.
  const replacementPending = (sourceId: string, itemId: string, totalQty: number) =>
    totalQty - db.gateEntries
      .filter((g) => g.kind === "Replacement" &&
        (g.replacementForRejectionId === sourceId || g.replacementForPurchaseReturnId === sourceId))
      .flatMap((g) => g.lines).filter((l) => l.itemId === itemId)
      .reduce((s, l) => s + l.qty, 0);
  const replacementSources = [
    ...db.rejections.map((r) => {
      const pending = r.lines.map((l) => ({ ...l, pending: replacementPending(r.id, l.itemId, l.qty) }))
        .filter((l) => l.pending > 0);
      return { value: "REJ:" + r.id, poId: r.poId, pending,
        label: `${r.number} — replacement pending ${pending.map((l) => `${item(l.itemId)?.name} × ${l.pending}`).join(", ")}` };
    }).filter((x) => x.pending.length > 0),
    ...db.purchaseReturns.map((r) => {
      const pending = r.lines.map((l) => ({ ...l, pending: replacementPending(r.id, l.itemId, l.qty) }))
        .filter((l) => l.pending > 0);
      return { value: "PRET:" + r.id, poId: db.grns.find((g) => g.id === r.grnId)?.poId ?? "", pending,
        label: `${r.number} — replacement pending ${pending.map((l) => `${item(l.itemId)?.name} × ${l.pending}`).join(", ")}` };
    }).filter((x) => x.pending.length > 0),
  ];
  const [gate, setGate] = useState({ poId: "", invoice: "", invoiceDate: todayISO(), transporter: "", vehicle: "", kind: "Normal", replacementFor: "" });
  const [gateQty, setGateQty] = useState<Record<string, string>>({});
  const [gateTouched, setGateTouched] = useState(false);
  const gatePOOptions = gate.kind === "Replacement" ? db.pos : openPOs;
  // PO khud select karna hoga — pehle PO chup-chaap select maan lene se
  // screen par "Select PO" dikhta tha aur qty kisi aur PO ki, click dead lagta tha.
  const gatePO = gate.poId ? db.pos.find((p) => p.id === gate.poId) : undefined;
  const createGate = () => {
    setGateTouched(true);
    let newGateId = ""; let newGateNumber = "";
    const e = act((d) => {
    const p = d.pos.find((x) => x.id === gatePO?.id);
    if (!p) return "Pehle Against PO select karo (upar dropdown), phir received qty bharo.";
    const lines = p.lines.map((l) => ({ itemId: l.itemId, qty: +(gateQty[l.itemId] ?? "") || 0 })).filter((l) => l.qty > 0);
    if (lines.length === 0) return "Received quantity bharo — jitna maal gate par aaya hai, item ke saamne qty likho.";
    if (gate.kind === "Replacement") {
      if (!gate.replacementFor) return "Select the rejection note / purchase return this replacement is for.";
      const src = replacementSources.find((x) => x.value === gate.replacementFor);
      for (const l of lines) {
        const pending = src?.pending.find((x) => x.itemId === l.itemId)?.pending ?? 0;
        if (l.qty > pending)
          return `${item(l.itemId)?.name}: replacement qty ${l.qty} is more than replacement pending ${pending}. Gate par jitna maal aaya hai utna hi likho.`;
      }
    } else {
      for (const l of lines) {
        const pending = (p.lines.find((x) => x.itemId === l.itemId)?.qty ?? 0) - (p.lines.find((x) => x.itemId === l.itemId)?.receivedQty ?? 0);
        if (l.qty > pending) return `${item(l.itemId)?.name}: received ${l.qty} is more than pending ${pending} on this PO. Replacement hai to Gate Type = Replacement chuno.`;
      }
    }
    const newGate = { id: uid(), number: nextNumber(d, "GE"), date: todayISO(), poId: p.id,
      kind: gate.kind as "Normal" | "Replacement",
      replacementForRejectionId: gate.replacementFor.startsWith("REJ:") ? gate.replacementFor.slice(4) : undefined,
      replacementForPurchaseReturnId: gate.replacementFor.startsWith("PRET:") ? gate.replacementFor.slice(5) : undefined,
      supplierInvoice: gate.invoice.trim() || "-", invoiceDate: gate.invoiceDate || undefined,
      transporter: gate.transporter.trim() || undefined,
      vehicle: gate.vehicle.trim() || "-", lines, status: "Awaiting QC" as const,
      firmId: p.firmId, firmSnapshot: p.firmSnapshot };
    d.gateEntries.unshift(newGate);
    newGateId = newGate.id; newGateNumber = newGate.number;
    }, "Please wait… gate entry save ho rahi hai");
    if (!e && newGateId) {
      // Seedha agla step kholo: Step 4 QC, yahi gate entry select karke.
      setQcGateId(newGateId); setQc({}); setFault("");
      setGateQty({}); setGateTouched(false);
      setBillReceived(!!gate.invoice.trim()); setBillNumber(gate.invoice.trim());
      done(null, `${newGateNumber} recorded — Material Arrived, QC Pending. Stock abhi nahi badha. Ab Step 4 mein Quality Check karo: accepted / rejected qty aur reason bharo, phir GRN banao.`, "qc-section");
    } else {
      done(e, "", "gate-section");
    }
  };

  /* QC -> GRN */
  const awaiting = db.gateEntries.filter((g) => g.status === "Awaiting QC");
  const [qcGateId, setQcGateId] = useState("");
  const [qc, setQc] = useState<Record<string, { acc: string; rej: string }>>({});
  const [fault, setFault] = useState("");
  const [qcInspector, setQcInspector] = useState("");
  const [qcRemarks, setQcRemarks] = useState("");
  const [billReceived, setBillReceived] = useState(false);
  const [billNumber, setBillNumber] = useState("");
  const [billDate, setBillDate] = useState(todayISO());
  const [qcTouched, setQcTouched] = useState(false);
  const [gateFilter, setGateFilter] = useState<"all" | "qc" | "done">("all");
  const qcGate = db.gateEntries.find((g) => g.id === (qcGateId || awaiting[0]?.id));
  const openQC = (gateId: string) => {
    const g = db.gateEntries.find((x) => x.id === gateId);
    setQcGateId(gateId); setQc({}); setFault(""); setQcTouched(false);
    setBillReceived(!!(g?.supplierInvoice && g.supplierInvoice !== "-"));
    setBillNumber(g?.supplierInvoice && g.supplierInvoice !== "-" ? g.supplierInvoice : "");
    setNote({ section: "qc-section", err: null, msg: g ? `${g.number} select ho gaya — total ${g.lines.reduce((a, l) => a + l.qty, 0)} qty aayi hai. Accepted / Rejected bharo, phir GRN banao.` : null });
    scrollToId("qc-section");
  };
  const doQC = () => {
    setQcTouched(true);
    let grnMade = ""; let rejMade = ""; let accTotal = 0; let rejTotal = 0;
    const qcErr = act((d) => {
    const g = d.gateEntries.find((x) => x.id === qcGate?.id);
    if (!g) return "No gate entry is waiting for QC.";
    const lines = g.lines.map((l) => ({
      itemId: l.itemId,
      acceptedQty: qc[l.itemId]?.acc === undefined ? l.qty : +qc[l.itemId].acc || 0,
      rejectedQty: +qc[l.itemId]?.rej || 0,
    }));
    for (const [idx, l] of lines.entries())
      if (l.acceptedQty + l.rejectedQty !== g.lines[idx].qty)
        return `${item(l.itemId)?.name}: accepted + rejected must equal gate quantity ${g.lines[idx].qty}.`;
    if (lines.some((l) => l.rejectedQty > 0) && !fault.trim())
      return "Rejected qty hai to rejection ka reason (Fault / Reason) likhna compulsory hai — neeche wala box bharo.";
    if (billReceived && !billNumber.trim())
      return "Bill Received tick kiya hai to supplier bill number bharo (gate entry wala invoice number chalega).";
    const grnNumber = nextNumber(d, "GRN");
    const grnId = uid();
    const poForFirm = d.pos.find((x) => x.id === g.poId);
    d.grns.unshift({ id: grnId, number: grnNumber, date: todayISO(), poId: g.poId, gateEntryId: g.id, lines,
      billReceived, billNumber: billReceived ? billNumber.trim() : undefined,
      billReceivedDate: billReceived ? (billDate || todayISO()) : undefined,
      qcInspector: qcInspector.trim() || undefined, qcRemarks: qcRemarks.trim() || undefined,
      firmId: poForFirm?.firmId, firmSnapshot: poForFirm?.firmSnapshot });
    const p = d.pos.find((x) => x.id === g.poId);
    for (const l of lines) {
      if (l.acceptedQty > 0)
        addLedger(d, l.itemId, grnNumber, "GRN", l.acceptedQty, 0, `Against ${p?.number ?? "PO"}`);
      const pl = p?.lines.find((x) => x.itemId === l.itemId);
      if (pl) pl.receivedQty = Math.min(pl.qty, pl.receivedQty + l.acceptedQty);
    }
    if (p && isOpenPO(p)) p.status = p.lines.every((l) => l.receivedQty >= l.qty) ? "Closed" : "Partially Received";
    const rejected = lines.filter((l) => l.rejectedQty > 0);
    if (rejected.length) {
      rejMade = nextNumber(d, "REJ");
      d.rejections.unshift({ id: uid(), number: rejMade, date: todayISO(), grnId, poId: g.poId, gateEntryId: g.id,
        firmId: poForFirm?.firmId, firmSnapshot: poForFirm?.firmSnapshot,
        lines: rejected.map((l) => ({ itemId: l.itemId, qty: l.rejectedQty, fault: fault.trim() })) });
    }
    g.status = "QC Done";
    g.qcInspector = qcInspector.trim() || undefined;
    g.qcRemarks = qcRemarks.trim() || undefined;
    grnMade = grnNumber;
    accTotal = lines.reduce((s, l) => s + l.acceptedQty, 0);
    rejTotal = lines.reduce((s, l) => s + l.rejectedQty, 0);
    }, "Please wait… GRN ban raha hai");
    if (!qcErr) { setQc({}); setQcGateId(""); setFault(""); setQcRemarks(""); }
    done(qcErr, rejTotal > 0
      ? `${grnMade} created — upar ${accTotal} accepted (quality check passed) stock mein gaya${billReceived ? ", bill received mark ho gaya" : ""}. Neeche ${rejTotal} rejected ka ${rejMade} rejection note ban gaya hai — replacement pending rahega, copy Accounts ko debit note ke liye.`
      : `${grnMade} created — ${accTotal} accepted (quality check passed) stock mein gaya${billReceived ? ", bill received mark ho gaya" : ""}, kuch reject nahi hua.`, "qc-section");
  };

  const shownPRs = filter === "pending-pr" ? db.prs.filter((r) => r.status === "Pending Approval") : db.prs;
  const shownPOs = filter === "open-pos" ? db.pos.filter((x) => isOpenPO(x)) : db.pos;

  return (
    <>
      <h1>Purchase — PR → PO → Gate → QC → GRN</h1>
      <p className="sub">Stock is added <strong>only after GRN</strong>. Partial delivery against one PO is allowed. You are logged in as <strong>{user?.displayName} ({role === "store_keeper" ? "Store Keeper" : role})</strong>.</p>
      {err && <div className="alert alert-error">{err}</div>}{msg && <div className="alert alert-ok">{msg}</div>}
      {filter === "pending-pr" && <FilterBanner title="PRs Waiting Approval" count={shownPRs.length} onClear={() => setFilter("")} />}
      {filter === "open-pos" && <FilterBanner title="Open Purchase Orders" count={shownPOs.length} onClear={() => setFilter("")} />}
      {filter === "qc-pending" && <FilterBanner title="QC Pending — Gate Entry ho gayi, Quality Check baaki hai" count={awaiting.length} onClear={() => setFilter("")} />}
      <div className="alert alert-info">Workflow: <strong>1 PR → 2 PO → 3 Gate Entry (material arrived) → 4 Quality Check → GRN</strong>. Gate entry ke baad stock nahi badhta — Step 4 mein accepted/rejected bharne par GRN banta hai aur accepted qty stock mein jaati hai.
      {awaiting.length > 0 && <> Abhi <strong>{awaiting.length} gate entry QC ke liye pending</strong> hai — <button type="button" className="btn btn-sm" onClick={() => openQC(awaiting[0].id)}>Step 4 QC kholo →</button></>}</div>

      <div className="grid grid-2">
        <section className="card" id="pr-section">
          <h2>1. Purchase Requisition (PR){filter === "pending-pr" ? ` — approval pending (${shownPRs.length})` : ""}</h2>
          <SectionNote id="pr-section" />
          <div className="form-grid">
            <Field label="Item"><select value={pr.itemId} onChange={(e) => setPr({ ...pr, itemId: e.target.value })}>
              <option value="">Select item…</option>
              {db.items.map((i) => <option key={i.id} value={i.id}>{i.name} (stock {stockOf(db, i.id)} {i.unit})</option>)}</select></Field>
            <Field label="Quantity"><input type="number" inputMode="decimal" min="0" value={pr.qty} onChange={(e) => setPr({ ...pr, qty: e.target.value })} /></Field>
            <Field label="Reason"><input value={pr.reason} onChange={(e) => setPr({ ...pr, reason: e.target.value })} /></Field>
          </div>
          {pr.itemId && (() => {
            const it = item(pr.itemId);
            if (!it) return null;
            const dead = deadStockOf(db, it.id);
            const cover = openPoCover(db, it.id);
            const stock = stockOf(db, it.id);
            const daysCover = it.avgDailyUse > 0 ? Math.round((stock / it.avgDailyUse) * 10) / 10 : null;
            return (<>
              {dead && <div className="alert alert-error" role="alert">
                ⚠ <strong>Ruko!</strong> {it.name} pehle se <strong>{dead.idleDays} din se pada hai</strong> —
                stock {dead.stock} {it.unit}{role !== "store_keeper" ? ` (${inr(Math.round(dead.value))} ka soya hua paisa)` : ""}.
                Phir bhi order karna hai to reason mein wajah likho.</div>}
              {cover.qty > 0 && <div className="alert alert-error" role="alert">
                ⚠ <strong>Duplicate purchase check:</strong> isi item ka {cover.qty} {it.unit} open PO
                {" "}{cover.numbers.join(", ")} par pehle se raaste mein hai.</div>}
              {daysCover !== null && daysCover <= 3 && !dead && <div className="alert alert-info" role="status">
                🛡️ Stockout Shield: {it.name} ka sirf <strong>{daysCover} din ka stock</strong> bacha hai
                ({stock} {it.unit}) — PR abhi banao, production rukegi nahi.</div>}
            </>);
          })()}
          <button className="btn" disabled={saving} onClick={createPR}>{saving ? "Please wait…" : "Create PR"}</button>
          <div className="table-wrap mt"><table className="pr-table">
            <thead><tr><th>PR</th><th>Item / Qty</th><th>Status</th><th></th></tr></thead>
            <tbody>{shownPRs.map((r) => (
              <tr key={r.id}><td>{r.number}<div className="muted">{fmtDate(r.date)}{r.auto ? " · Auto (reorder)" : ""}</div></td>
                <td>{item(r.itemId)?.name} — {r.qty} {item(r.itemId)?.unit}<div className="muted">{r.reason} · by {r.requestedBy}{r.decidedBy ? ` · decided by @${r.decidedBy}` : ""}</div></td>
                <td><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
                <td>{r.status === "Pending Approval" && <span className="flex approve-actions">
                  <button className="btn btn-sm" disabled={role !== "manager" || saving} title={role !== "manager" ? "Only Manager can approve" : ""} onClick={() => decidePR(r.id, true)}>{saving ? "Please wait…" : "Approve"}</button>
                  <button className="btn btn-sm btn-danger" disabled={role !== "manager"} onClick={() => decidePR(r.id, false)}>Reject</button></span>}
                </td></tr>))}
            </tbody></table></div>
          {shownPRs.length === 0 && <p className="muted mt">{filter === "pending-pr" ? "Koi PR approval ke liye pending nahi hai — sab decide ho chuke hain." : "Abhi koi PR nahi hai. Upar se pehla PR banao."}</p>}
          {role !== "manager" && <p className="muted">Approve/Reject sirf Manager kar sakta hai — aapko status dikh raha hai.</p>}
        </section>

        <section className="card" id="po-section">
          <h2>2. Purchase Order (PO){filter === "open-pos" ? ` — open (${shownPOs.length})` : ""}</h2>
          <SectionNote id="po-section" />
          <div className="form-grid">
            <Field label="Approved PR"><select value={po.prId} onChange={(e) => loadPR(e.target.value)}>
              <option value="">Select approved PR… (compulsory)</option>
              {approvedPRs.map((r) => <option key={r.id} value={r.id}>{r.number} — {item(r.itemId)?.name} × {r.qty}</option>)}</select></Field>
            <Field label="Supplier"><select value={po.supplierId} onChange={(e) => setPo({ ...po, supplierId: e.target.value })}>
              <option value="">Select supplier…</option>
              {db.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <FirmSelect value={po.firmId} onChange={(firmId) => setPo({ ...po, firmId })} label="Company / Firm (PO is company se jayega)" />
            <Field label="Expected Delivery"><input type="date" value={po.expectedDate} onChange={(e) => setPo({ ...po, expectedDate: e.target.value })} /></Field>
            {role === "manager" && !po.prId && <Field label="Direct PO Reason * (Manager only, no PR)"><input value={po.directReason} onChange={(e) => setPo({ ...po, directReason: e.target.value })} placeholder="e.g. Emergency breakdown purchase" /></Field>}
          </div>
          <p className="muted">Manager-approved PR: <strong>{approvedPRs.length}</strong> — upar dropdown se select karke PO banao. Purchase aur Store Keeper dono approved PR se PO bana sakte hain (ek hi banda store mein sab kaam karta hai). Bina PR direct PO sirf Manager, reason ke saath.</p>
          {po.prId && (() => {
            const r = db.prs.find((x) => x.id === po.prId);
            if (!r) return null;
            const already = prCommitted(r.id);
            const balance = Math.max(0, r.qty - already);
            const entered = poLines.filter((l) => l.itemId === r.itemId)
              .reduce((s, l) => s + (+l.qty || 0), 0);
            return entered > balance
              ? <div className="alert alert-error" role="alert">⛔ PO qty {entered} approved balance {balance} se zyada hai
                  ({r.number}: approved {r.qty}, pehle se PO par {already}). Approved se zyada PO nahi banega —
                  qty {balance} ya kam karo, ya naya PR approve karwao.</div>
              : <p className="muted">✅ {r.number}: approved {r.qty} {item(r.itemId)?.unit}
                  {already > 0 ? `, pehle se PO par ${already}` : ""} — ab zyada se zyada <strong>{balance} {item(r.itemId)?.unit}</strong> ka PO ban sakta hai.</p>;
          })()}
          {role === "store_keeper" && <p className="muted">Rate aapko nahi dikhega — PO mein item master wala sahi rate server khud laga dega.</p>}
          {poLines.map((l, idx) => (
            <div className="form-grid" key={idx}>
              <Field label={`Item ${idx + 1}`}><select value={l.itemId} onChange={(e) => { const c = [...poLines]; c[idx].itemId = e.target.value; c[idx].rate = String(item(e.target.value)?.rate ?? ""); setPoLines(c); }}>
                <option value="">Select item…</option>{db.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
              <Field label="Qty"><input type="number" inputMode="decimal" min="0" value={l.qty} onChange={(e) => { const c = [...poLines]; c[idx].qty = e.target.value; setPoLines(c); }} /></Field>
              {role !== "store_keeper" && <Field label="Rate (₹)"><input type="number" inputMode="decimal" min="0" value={l.rate} onChange={(e) => { const c = [...poLines]; c[idx].rate = e.target.value; setPoLines(c); }} /></Field>}
            </div>))}
          {role !== "store_keeper" && poLines.map((l, idx) => {
            if (!l.itemId || !(+l.rate > 0)) return null;
            const last = lastPoRate(db, l.itemId, po.supplierId || undefined) ?? lastPoRate(db, l.itemId);
            if (!last || +l.rate <= last.rate) return null;
            const it = item(l.itemId);
            const hikePct = Math.round(((+l.rate - last.rate) / last.rate) * 1000) / 10;
            const orderExtra = (+l.qty || 0) * (+l.rate - last.rate);
            const annual = Math.round((+l.rate - last.rate) * (it?.avgDailyUse || 0) * 300);
            return (
              <div className="alert alert-error" role="alert" key={"hike" + idx}>
                📈 <strong>Rate Badha!</strong> {it?.name} ka pichla rate {inr(last.rate)}/{it?.unit} tha
                ({last.poNumber}, {fmtDate(last.date)}), ab {inr(+l.rate)}/{it?.unit} — <strong>+{hikePct}%</strong>.
                {orderExtra > 0 && <> Is order par {inr(Math.round(orderExtra))} extra.</>}
                {annual > 0 && <> Saal bhar aise chala to ~{inr(annual)} extra (estimate).</>}
                {" "}Supplier se baat karke hi PO release karo.
              </div>);
          })}
          <div className="flex">
            <button className="btn btn-ghost" onClick={() => setPoLines([...poLines, { itemId: "", qty: "", rate: "" }])}>+ Add item line</button>
            <button className="btn" disabled={saving} onClick={createPO}>{saving ? "Please wait…" : "Release PO"}</button>
          </div>
          <div className="table-wrap mt"><table>
            <thead><tr><th>PO</th><th>Supplier / Lines</th><th>Expected</th><th>Status</th></tr></thead>
            <tbody>{shownPOs.map((p) => (
              <tr key={p.id}><td><Link href={`/print/po/${p.id}`}>{p.number}</Link><div className="muted">{fmtDate(p.date)}</div></td>
                <td>{supplier(p.supplierId)}<div className="muted">{p.lines.map((l) => {
                    const gateArrived = db.gateEntries.filter((g) => g.poId === p.id).flatMap((g) => g.lines).filter((x) => x.itemId === l.itemId).reduce((a, x) => a + x.qty, 0);
                    const rejected = db.grns.filter((g) => g.poId === p.id).flatMap((g) => g.lines).filter((x) => x.itemId === l.itemId).reduce((a, x) => a + x.rejectedQty, 0);
                    const replPending = db.rejections.filter((r) => r.poId === p.id).reduce((a, r) => a + replacementPending(r.id, l.itemId, r.lines.filter((x) => x.itemId === l.itemId).reduce((b, x) => b + x.qty, 0)), 0);
                    return `${item(l.itemId)?.name}: ordered ${l.qty} · gate arrived ${gateArrived} · accepted/GRN ${l.receivedQty} · rejected ${rejected} · replacement pending ${replPending} · balance ${Math.max(0, l.qty - l.receivedQty)}${role !== "store_keeper" ? ` @ ${inr(l.rate)}` : ""}`;
                  }).join(" | ")}</div></td>
                <td>{fmtDate(p.expectedDate)}</td><td><Badge tone={statusTone(p.status)}>{p.status}</Badge>
                  {isOpenPO(p) && <div style={{ marginTop: 6 }}><button className="btn btn-sm" onClick={() => { setGate({ ...gate, kind: "Normal", poId: p.id }); setGateQty({}); scrollToId("gate-section"); setMsg(`${p.number} select ho gaya — neeche Gate Entry mein received qty bharo.`); }}>Gate Entry</button></div>}
                  {p.closureReason && <div className="muted" style={{ marginTop: 4 }}>{p.status}: {p.closureReason}{p.closedBy ? ` — @${p.closedBy}` : ""}{p.closedDate ? `, ${fmtDate(p.closedDate)}` : ""}</div>}
                  {(p.amendments ?? []).map((a, i) => (
                    <div className="muted" key={i} style={{ marginTop: 4 }}>✏️ Amended {fmtDate(a.date)} @{a.by}: {a.changes.join("; ")} — {a.reason}</div>))}
                  {role === "manager" && isOpenPO(p) && <div style={{ marginTop: 6 }}>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => openManage(p.id)}>
                      ✏️ Amend / Cancel PO</button></div>}
                  {role !== "store_keeper" && <div style={{ marginTop: 6 }}><PoSend poId={p.id} poNumber={p.number}
                    supplierEmail={db.suppliers.find((s) => s.id === p.supplierId)?.email ?? ""}
                    supplierWhatsapp={db.suppliers.find((s) => s.id === p.supplierId)?.whatsapp || db.suppliers.find((s) => s.id === p.supplierId)?.phone || ""} /></div>}</td></tr>))}
            </tbody></table></div>
        </section>


          {role === "manager" && managePO && isOpenPO(managePO) && (
            <div className="card mt" id="po-manage" style={{ border: "2px solid #b45309" }}>
              <h3>{managePO.number} — Amend / Cancel / Short-Close (Manager)</h3>
              <p className="muted">Supplier ne qty/rate/date badla? <strong>Amend</strong> karo.
                Maal bilkul nahi aayega? <strong>Cancel</strong> (kuch receive na hua ho).
                Kuch aaya, baaki nahi aayega? <strong>Short-Close</strong>.
                Har action ka reason compulsory hai aur audit log mein jata hai.
                Cancel/short-close par PR balance ke liye wapas Approved ho jata hai —
                stock par koi ulta asar nahi padta.</p>
              {managePO.lines.map((l, i) => (
                <div className="form-grid" key={l.itemId}>
                  <Field label={`${item(l.itemId)?.name} — received ${l.receivedQty}/${l.qty}`}>
                    <input type="number" inputMode="decimal" min="0" aria-label="Amend qty"
                      value={amendLines[i]?.qty ?? ""} placeholder="Nayi qty"
                      onChange={(e) => { const c = [...amendLines]; c[i] = { ...c[i], qty: e.target.value }; setAmendLines(c); }} /></Field>
                  <Field label="Naya Rate (₹)"><input type="number" inputMode="decimal" min="0"
                    value={amendLines[i]?.rate ?? ""}
                    onChange={(e) => { const c = [...amendLines]; c[i] = { ...c[i], rate: e.target.value }; setAmendLines(c); }} /></Field>
                </div>))}
              <div className="form-grid">
                <Field label="Expected Delivery (nayi)"><input type="date" value={amendDate}
                  onChange={(e) => setAmendDate(e.target.value)} /></Field>
                <Field label="Reason * (compulsory)"><input value={manageReason}
                  onChange={(e) => setManageReason(e.target.value)}
                  placeholder="e.g. Supplier ne rate badhaya / maal nahi bhejega" /></Field>
              </div>
              <div className="flex" style={{ flexWrap: "wrap", gap: 8 }}>
                <button type="button" className="btn" disabled={saving} onClick={amendPO}>
                  {saving ? "Please wait…" : "✏️ Amend Save Karo"}</button>
                {managePO.lines.every((l) => l.receivedQty === 0)
                  ? <button type="button" className="btn btn-danger" disabled={saving} onClick={() => closePO("Cancelled")}>
                      🚫 PO Cancel Karo</button>
                  : <button type="button" className="btn btn-danger" disabled={saving} onClick={() => closePO("Short Closed")}>
                      ⏹ Short-Close Karo (baaki qty band)</button>}
                <button type="button" className="btn btn-ghost" onClick={() => setManagePoId("")}>Band Karo</button>
              </div>
            </div>)}

        <section className="card" id="gate-section">
          <h2>3. Gate Entry (material arrived)</h2>
          <SectionNote id="gate-section" />
          <p className="muted">PO select karo, supplier invoice number aur jitni qty aayi hai woh bharo. Save hote hi <strong>Step 4 Quality Check</strong> khul jayega — wahan accepted/rejected bhar kar GRN banega.</p>
          <div className="form-grid">
            <Field label="Gate Entry Type"><select value={gate.kind} onChange={(e) => setGate({ ...gate, kind: e.target.value, poId: "", replacementFor: "" })}>
              <option>Normal</option><option>Replacement</option></select></Field>
            {gate.kind === "Replacement" && <Field label="Replacement For (rejection / purchase return)"><select value={gate.replacementFor}
              onChange={(e) => { const src = replacementSources.find((x) => x.value === e.target.value); setGate({ ...gate, replacementFor: e.target.value, poId: src?.poId ?? "" }); setGateQty({}); }}>
              <option value="">Select rejection / return…</option>
              {replacementSources.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select></Field>}
            <div className={gateTouched && !gate.poId ? "field-invalid" : ""}>
            <Field label="Against PO *"><select aria-invalid={gateTouched && !gate.poId} value={gate.poId} onChange={(e) => { setGate({ ...gate, poId: e.target.value }); setGateQty({}); }}>
              <option value="">Select {gate.kind === "Replacement" ? "PO (closed bhi chalega)" : "open PO"}…</option>
              {gatePOOptions.map((p) => <option key={p.id} value={p.id}>{p.number} — {supplier(p.supplierId)} ({p.status}){p.firmSnapshot?.name ? ` · ${p.firmSnapshot.name}` : ""}</option>)}</select></Field>
            {gateTouched && !gate.poId && <div className="field-error">← Pehle PO select karo, tabhi qty bhar sakoge.</div>}
            </div>
            <Field label="Supplier Invoice / Challan No."><input value={gate.invoice} onChange={(e) => setGate({ ...gate, invoice: e.target.value })} placeholder="e.g. INV-1234" /></Field>
            <Field label="Invoice Date"><input type="date" value={gate.invoiceDate} onChange={(e) => setGate({ ...gate, invoiceDate: e.target.value })} /></Field>
            <Field label="Transporter (optional)"><input value={gate.transporter} onChange={(e) => setGate({ ...gate, transporter: e.target.value })} /></Field>
            <Field label="Vehicle No. (optional)"><input value={gate.vehicle} onChange={(e) => setGate({ ...gate, vehicle: e.target.value })} /></Field>
          </div>
          {!gatePO && <p className="muted">Upar PO select karte hi uske item aur pending qty yahan dikhenge.</p>}
          {gatePO?.lines.map((l) => (
            <div className="form-grid" key={l.itemId}>
              <Field label={`${item(l.itemId)?.name} — ${gate.kind === "Replacement"
                ? `replacement pending ${replacementSources.find((x) => x.value === gate.replacementFor)?.pending.find((x) => x.itemId === l.itemId)?.pending ?? 0}`
                : `pending ${l.qty - l.receivedQty}`} ${item(l.itemId)?.unit}`}>
                <input type="number" inputMode="decimal" min="0" placeholder="Qty received at gate" value={gateQty[l.itemId] ?? ""}
                  onChange={(e) => setGateQty({ ...gateQty, [l.itemId]: e.target.value })} /></Field>
            </div>))}
          <button className="btn" disabled={saving} onClick={createGate}>{saving ? "Please wait… gate entry save ho rahi hai" : "Record Gate Entry → Step 4 QC"}</button>
          <div className="flex mt" role="group" aria-label="Gate entry filter">
            <button type="button" className={`tab ${gateFilter === "all" ? "tab-active" : ""}`} onClick={() => setGateFilter("all")}>All Gate Entries ({db.gateEntries.length})</button>
            <button type="button" className={`tab ${gateFilter === "qc" ? "tab-active" : ""}`} onClick={() => setGateFilter("qc")}>QC Pending ({awaiting.length})</button>
            <button type="button" className={`tab ${gateFilter === "done" ? "tab-active" : ""}`} onClick={() => setGateFilter("done")}>GRN Done ({db.gateEntries.length - awaiting.length})</button>
          </div>
          <div className="table-wrap mt"><table>
            <thead><tr><th>Gate Entry</th><th>PO / Invoice</th><th>Qty</th><th>Status / Next Step</th></tr></thead>
            <tbody>{db.gateEntries.filter((g) => gateFilter === "all" || (gateFilter === "qc" ? g.status === "Awaiting QC" : g.status === "QC Done")).map((g) => (
              <tr key={g.id}><td><Link href={`/print/gate/${g.id}`}>{g.number}</Link> {g.kind === "Replacement" && <Badge tone="amber">Replacement</Badge>}<div className="muted">{fmtDate(g.date)} · {g.vehicle}</div></td>
                <td>{db.pos.find((p) => p.id === g.poId)?.number} · {g.supplierInvoice}</td>
                <td>{g.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", ")}</td>
                <td><Badge tone={statusTone(g.status)}>{g.status === "Awaiting QC" ? "Material Arrived — QC Pending" : "GRN Done"}</Badge>
                  {g.status === "Awaiting QC"
                    ? <div style={{ marginTop: 6 }}><button type="button" className="btn btn-sm" onClick={() => openQC(g.id)}>Step 4: QC Karo → GRN Banao</button></div>
                    : <div className="muted" style={{ marginTop: 6 }}>GRN {db.grns.find((x) => x.gateEntryId === g.id)?.number ?? ""} ban gaya</div>}
                  <div style={{ marginTop: 6 }}><PhotoAttach docType="gate" docId={g.id} label="Gate photo" /></div></td></tr>))}
            </tbody></table></div>
          <p className="muted">Tip: maal aate hi gate par photo laga dein — baad mein quantity/condition ka saboot rahega. Photo optional hai, kaam nahi rukega.</p>
        </section>

        <section className={`card ${awaiting.length > 0 ? "step-next" : ""}`} id="qc-section">
          <h2>4. Quality Check (QC) → Create GRN {awaiting.length > 0 && <Badge tone="amber">{awaiting.length} QC Pending</Badge>}</h2>
          <SectionNote id="qc-section" />
          <p className="muted">Gate par aaya maal yahan check hota hai: <strong>total arrived = accepted + rejected</strong>. Accepted upar GRN mein jayega (quality check passed, stock badhega), rejected neeche rejection note mein jayega.</p>
          {awaiting.length === 0 ? <p className="muted">Abhi koi gate entry QC ke liye pending nahi hai. Pehle Step 3 mein Gate Entry record karo — save hote hi ye step khul jayega.</p> : (<>
            <div className="form-grid">
              <Field label="Gate Entry (QC Pending)"><select value={qcGate?.id ?? ""} onChange={(e) => openQC(e.target.value)}>
                {awaiting.map((g) => <option key={g.id} value={g.id}>{g.number} — {db.pos.find((p) => p.id === g.poId)?.number} · Invoice {g.supplierInvoice} · Total {g.lines.reduce((a, l) => a + l.qty, 0)} qty{g.kind === "Replacement" ? " · Replacement" : ""}</option>)}</select></Field>
              <Field label="QC Inspector (optional)"><input value={qcInspector} onChange={(e) => setQcInspector(e.target.value)} placeholder="Check karne wale ka naam" /></Field>
            </div>
            {qcGate && <div className="qc-summary">
              <strong>{qcGate.number}</strong> · PO {db.pos.find((x) => x.id === qcGate.poId)?.number} · Supplier {supplier(db.pos.find((x) => x.id === qcGate.poId)?.supplierId ?? "")}
              {qcGate.firmSnapshot?.name ? <> · Company {qcGate.firmSnapshot.name}</> : null}
              <br />Supplier Invoice <strong>{qcGate.supplierInvoice}</strong>{qcGate.invoiceDate ? ` (${fmtDate(qcGate.invoiceDate)})` : ""} · Total arrived <strong>{qcGate.lines.reduce((a, l) => a + l.qty, 0)} qty</strong>
              {qcGate.kind === "Replacement" && <> · <Badge tone="amber">Replacement</Badge></>}
            </div>}
            {qcGate?.lines.map((l) => {
              const acc = qc[l.itemId]?.acc ?? String(l.qty);
              const rej = qc[l.itemId]?.rej ?? "0";
              // Accepted + Rejected hamesha gate qty ke barabar: ek badlo to
              // doosra khud adjust hota hai (105 gate, 5 rejected → 100 accepted).
              const setAcc = (v: string) => {
                const a = Math.min(l.qty, Math.max(0, +v || 0));
                setQc({ ...qc, [l.itemId]: { acc: v, rej: String(Math.round((l.qty - a) * 1000) / 1000) } });
              };
              const setRej = (v: string) => {
                const r = Math.min(l.qty, Math.max(0, +v || 0));
                setQc({ ...qc, [l.itemId]: { acc: String(Math.round((l.qty - r) * 1000) / 1000), rej: v } });
              };
              return (
              <div key={l.itemId}>
              <div className="form-grid">
                <Field label={`${item(l.itemId)?.name} — accepted (gate qty ${l.qty})`}>
                  <input type="number" inputMode="decimal" min="0" max={l.qty} value={acc}
                    onChange={(e) => setAcc(e.target.value)} /></Field>
                <Field label="Rejected qty">
                  <input type="number" inputMode="decimal" min="0" max={l.qty} value={rej}
                    onChange={(e) => setRej(e.target.value)} /></Field>
              </div>
              <p className="muted" style={{ marginTop: -6 }}>
                Gate {l.qty} = <strong>{+acc || 0} accepted</strong> + <strong>{+rej || 0} rejected</strong>
                {(+rej || 0) > 0 ? ` — rejected ${+rej} ka rejection note banega aur replacement pending rahega.` : ""}
              </p>
              </div>); })}
            {(() => {
              const rejTotalNow = (qcGate?.lines ?? []).reduce((a, l) => a + (+(qc[l.itemId]?.rej ?? "0") || 0), 0);
              const accTotalNow = (qcGate?.lines ?? []).reduce((a, l) => a + (+(qc[l.itemId]?.acc ?? String(l.qty)) || 0), 0);
              const accAmount = (qcGate?.lines ?? []).reduce((a, l) => {
                const rate = db.pos.find((x) => x.id === qcGate?.poId)?.lines.find((x) => x.itemId === l.itemId)?.rate ?? 0;
                return a + (+(qc[l.itemId]?.acc ?? String(l.qty)) || 0) * rate;
              }, 0);
              return (<>
              <div className="form-grid">
                <div className={qcTouched && rejTotalNow > 0 && !fault.trim() ? "field-invalid" : ""}>
                <Field label={`Rejection Reason / Fault${rejTotalNow > 0 ? " * (compulsory)" : " (rejection ho to compulsory)"}`}>
                  <input aria-invalid={qcTouched && rejTotalNow > 0 && !fault.trim()} value={fault} onChange={(e) => setFault(e.target.value)} placeholder="e.g. wrong size, damaged, faulty piece" /></Field>
                {qcTouched && rejTotalNow > 0 && !fault.trim() && <div className="field-error">← Rejected qty hai, reason likho tabhi GRN banega.</div>}
                </div>
                <Field label="QC Remarks (optional)"><input value={qcRemarks} onChange={(e) => setQcRemarks(e.target.value)} /></Field>
              </div>
              <div className="qc-summary">
                <strong>GRN calculation:</strong> Accepted (quality check passed) <strong>{accTotalNow} qty</strong>
                {role !== "store_keeper" && <> · Amount <strong>{inr(accAmount)}</strong></>}
                {" "}· Rejected <strong>{rejTotalNow} qty</strong>{rejTotalNow > 0 ? " — neeche rejection note banega, replacement pending rahega" : ""}
                <div className="flex" style={{ marginTop: 10 }}>
                  <label className="flex" style={{ cursor: "pointer" }}>
                    <input type="checkbox" checked={billReceived} onChange={(e) => setBillReceived(e.target.checked)} />
                    <span><strong>Supplier Bill Received</strong> — bill mil gaya hai</span>
                  </label>
                </div>
                {billReceived && <div className="form-grid" style={{ marginTop: 10 }}>
                  <div className={qcTouched && !billNumber.trim() ? "field-invalid" : ""}>
                  <Field label="Bill Number *"><input aria-invalid={qcTouched && !billNumber.trim()} value={billNumber} onChange={(e) => setBillNumber(e.target.value)} placeholder="Supplier bill / invoice number" /></Field>
                  {qcTouched && !billNumber.trim() && <div className="field-error">← Bill number bharo.</div>}
                  </div>
                  <Field label="Bill Received Date"><input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} /></Field>
                </div>}
                {!billReceived && <p className="muted" style={{ marginBottom: 0 }}>Bill nahi mila to tick mat karo — GRN &quot;Bill not received&quot; report mein rahega, baad mein mark kar sakte ho.</p>}
              </div>
              </>);
            })()}
            <button className="btn" disabled={saving} onClick={doQC}>{saving ? "Please wait… GRN ban raha hai" : "Complete QC & Create GRN"}</button>
          </>)}
          <h3 className="mt">GRN List — Accepted upar, Rejection neeche</h3>
          {db.grns.length === 0 && <p className="muted">Abhi koi GRN nahi bana. Gate Entry → QC ke baad GRN yahan dikhega.</p>}
          {db.grns.map((g) => {
            const gate = db.gateEntries.find((x) => x.id === g.gateEntryId);
            const po = db.pos.find((x) => x.id === g.poId);
            const rej = db.rejections.find((r) => r.grnId === g.id);
            const accAmount = g.lines.reduce((a, l) => a + l.acceptedQty * (po?.lines.find((x) => x.itemId === l.itemId)?.rate ?? 0), 0);
            return (
            <div className="grn-block" key={g.id}>
              <div className="flex" style={{ justifyContent: "space-between" }}>
                <span><Link href={`/print/grn/${g.id}`}><strong>{g.number}</strong></Link>
                  {gate?.kind === "Replacement" && <> <Badge tone="amber">Replacement</Badge></>}
                  <span className="muted"> · {fmtDate(g.date)} · PO {po?.number} · Gate {gate?.number} · Invoice {gate?.supplierInvoice ?? "-"}</span></span>
                <span>{g.billReceived
                  ? <Badge tone="green">Bill received{g.billNumber ? ` ${g.billNumber}` : ""}</Badge>
                  : <Badge tone="amber">Bill not received</Badge>}</span>
              </div>
              <div className="table-wrap mt"><table>
                <thead><tr><th>Accepted — Quality Check Passed</th><th>Qty</th>{role !== "store_keeper" && <><th>Rate</th><th>Amount</th></>}</tr></thead>
                <tbody>{g.lines.map((l) => {
                  const rate = po?.lines.find((x) => x.itemId === l.itemId)?.rate ?? 0;
                  return <tr key={l.itemId}><td>{item(l.itemId)?.name}</td><td>{l.acceptedQty} {item(l.itemId)?.unit}</td>
                    {role !== "store_keeper" && <><td>{inr(rate)}</td><td>{inr(l.acceptedQty * rate)}</td></>}</tr>;
                })}</tbody>
              </table></div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Total accepted <strong>{g.lines.reduce((a, l) => a + l.acceptedQty, 0)} qty</strong>
                {role !== "store_keeper" && <> · Amount <strong>{inr(accAmount)}</strong></>}
                {g.qcInspector ? <> · QC by {g.qcInspector}</> : null}{g.qcRemarks ? <> · {g.qcRemarks}</> : null}
              </p>
              {rej ? (
                <div className="grn-rejection">
                  <strong>Rejection Note <Link href={`/print/rejection/${rej.id}`}>{rej.number}</Link></strong>
                  <span className="muted"> — neeche rejected qty, stock mein nahi gaya</span>
                  <div>{rej.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty} — ${l.fault}`).join(" · ")}</div>
                  <div className="muted">{rej.lines.map((l) => {
                    const pending = replacementPending(rej.id, l.itemId, l.qty);
                    return pending > 0 ? `Replacement pending: ${pending} ${item(l.itemId)?.unit ?? ""}` : "Replacement aa gaya";
                  }).join(" · ")}</div>
                </div>
              ) : <p className="muted">Rejection: kuch reject nahi hua.</p>}
              <div className="flex" style={{ marginTop: 8 }}>
                <PhotoAttach docType="grn" docId={g.id} label="QC/GRN photo" />
                {!g.billReceived && <button className="btn btn-sm" disabled={saving} onClick={() => {
                  const bill = window.prompt("Supplier bill number:", gate?.supplierInvoice && gate.supplierInvoice !== "-" ? gate.supplierInvoice : "");
                  if (!bill) { done("Bill number bharna hoga — bina number ke Bill Received mark nahi hoga.", "", "qc-section"); return; }
                  done(act((d) => {
                    const grn = d.grns.find((x) => x.id === g.id); if (!grn) return "GRN not found.";
                    grn.billReceived = true; grn.billNumber = bill; grn.billReceivedDate = todayISO();
                  }), "Supplier bill marked received — GRN leaves the bill-not-received report.", "qc-section");
                }}>{saving ? "Please wait…" : "Mark Bill Received"}</button>}
              </div>
            </div>);
          })}
          {db.rejections.length > 0 && <>
            <h3 className="mt">Rejection notes (copy to Accounts for debit note)</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Note</th><th>Item / Qty</th><th>Fault</th><th>Return Challan / Debit Note</th><th></th></tr></thead>
              <tbody>{db.rejections.map((r) => (
                <tr key={r.id}><td><Link href={`/print/rejection/${r.id}`}><strong>{r.number}</strong></Link>
                    <div className="muted">{fmtDate(r.date)} · {db.pos.find((x) => x.id === r.poId)?.number} · {db.gateEntries.find((x) => x.id === (r.gateEntryId || db.grns.find((g) => g.id === r.grnId)?.gateEntryId))?.number}</div></td>
                  <td>{r.lines.map((l) => `${item(l.itemId)?.name} × ${l.qty}`).join(", ")}
                    <div className="muted">{r.lines.map((l) => {
                      const pending = replacementPending(r.id, l.itemId, l.qty);
                      return pending > 0
                        ? `Replacement pending: ${pending} ${item(l.itemId)?.unit ?? ""}`
                        : "Replacement aa gaya";
                    }).join(" · ")}</div></td>
                  <td>{r.lines.map((l) => l.fault).join("; ")}
                  <div style={{ marginTop: 6 }}><PhotoAttach docType="rejection" docId={r.id} label="Fault photo" /></div></td>
                  <td>{r.challanId ? <>Challan {db.challans.find((c) => c.id === r.challanId)?.number}<br /></> : <span className="stock-low">Return challan pending<br /></span>}
                    {r.debitNoteNumber ? `Debit Note ${r.debitNoteNumber}${r.debitNoteAmount ? " · " + inr(r.debitNoteAmount) : ""}` : <span className="stock-low">Debit note pending (Accounts)</span>}</td>
                  <td><span className="flex">
                    {!r.challanId && <button className="btn btn-sm" onClick={() => done(act((d) => {
                      const rej = d.rejections.find((x) => x.id === r.id); if (!rej) return "Rejection note not found.";
                      const po = d.pos.find((x) => x.id === rej.poId);
                      const number = nextNumber(d, "DC"); const cid = uid();
                      d.challans.unshift({ id: cid, number, date: todayISO(), kind: "Non-Returnable", purpose: "Return to Supplier",
                        partyName: supplier(po?.supplierId ?? ""), partyType: "Supplier", expectedReturnDate: "",
                        lines: rej.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, returnedQty: 0, scrappedQty: 0 })),
                        status: "Closed", rejectionId: rej.id,
                        firmId: rej.firmId, firmSnapshot: rej.firmSnapshot });
                      rej.challanId = cid;
                    }), "Return-to-supplier challan created and linked to rejection note. Print it from Challans page.")}>Create Return Challan</button>}
                    {!r.debitNoteNumber && <button className="btn btn-sm btn-ghost" onClick={() => {
                      const num = window.prompt("Debit note number (from Accounts):"); if (!num) return;
                      const amt = window.prompt("Debit note amount (₹):", "0");
                      done(act((d) => { const rej = d.rejections.find((x) => x.id === r.id); if (!rej) return "Not found.";
                        rej.debitNoteNumber = num; rej.debitNoteDate = todayISO(); rej.debitNoteAmount = +(amt || 0); }),
                        "Debit note recorded against rejection note.");
                    }}>Record Debit Note</button>}
                  </span></td></tr>))}
              </tbody></table></div></>}
        </section>
      </div>
    </>
  );
}
