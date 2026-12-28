import type { DB, Item, LedgerEntry } from "./types";
import { NICHE_PRESETS, defaultNiche, type NicheId } from "./niche-presets.ts";

/**
 * Madsun Factory ERP — dummy demo data.
 * Niche preset (auto-parts / cycle-parts / fasteners) se poora data banta hai:
 * items, suppliers, jobs, pending PR, QC pending, low stock, overdue challan,
 * job-worker ke paas maal — dashboard pehle din se jeevant lagta hai.
 * Saara data nakli hai. Kisi asli factory ka naam/GST/data nahi.
 */
const d = (offset: number) => {
  const t = new Date(); t.setDate(t.getDate() + offset);
  return t.toISOString().slice(0, 10);
};

export function seedDB(niche: NicheId = defaultNiche()): DB {
  const p = NICHE_PRESETS[niche];
  let lid = 0;
  const L = (date: string, itemId: string, docNumber: string, type: string,
    qtyIn: number, qtyOut: number, note: string): LedgerEntry =>
    ({ id: "led" + ++lid, date, itemId, docNumber, type, qtyIn, qtyOut, note });

  const items: Item[] = p.items.map(([code, name, category, unit, rate, opening, reorder], i) => ({
    id: "i" + (i + 1), code, name, category, unit, rate,
    reorderLevel: reorder,
    reorderQty: Math.max(1, Math.round(reorder * 1.5)),
    moq: Math.max(1, Math.round(reorder / 4)),
    binLocation: "ABCDEF"[i % 6] + "-" + String((i % 9) + 1).padStart(2, "0"),
    storeNumber: i % 3 === 2 ? "Store 2" : "Store 1",
    deliveryDays: 4 + (i % 5) * 3,
    safetyStock: Math.round(reorder * 0.3),
    avgDailyUse: reorder > 0 ? Math.round((reorder / 14) * 100) / 100 : 0,
    issueType: category === "Consumable" ? "Bulk" : "Job-wise",
  }));
  const byCat = (c: string) => items.filter((i) => i.category === c);
  const raw = byCat("Raw Material"), bought = byCat("Bought-Out"),
    cons = byCat("Consumable"), semi = byCat("Semi-Finished"), fin = byCat("Finished Good");
  const openingOf = (item: Item) => p.items[items.indexOf(item)][5];

  const lowItems = [bought[1], cons[2], raw[3], bought[5]].filter(Boolean);
  const ledger: LedgerEntry[] = items.map((i) =>
    L(d(-30), i.id, "OPEN-001", "Opening Stock", openingOf(i), 0, "Opening balance (demo)"));

  const suppliers = p.suppliers.map(([name, area], i) => ({
    id: "s" + (i + 1), name,
    gst: `03DEMOS${String(1000 + i)}A1Z5`,
    address: area, phone: `98140 0000${i + 1}`,
    email: `supplier${i + 1}@example.com`,
  }));
  const customers = p.customers.map(([name, area], i) => ({
    id: "c" + (i + 1), name,
    gst: `03CUSTM${String(2000 + i)}B1Z5`,
    address: area, phone: `98720 0000${i + 1}`,
    email: `customer${i + 1}@example.com`,
  }));
  const jobs = p.jobs.map(([name, custIdx], i) => ({
    id: "j" + (i + 1), code: "JOB-" + (101 + i), name,
    customer: customers[Number(custIdx)]?.name ?? "Internal",
    status: (i % 3 === 2 ? "Open" : "In Progress") as "Open" | "In Progress",
  }));

  const prs: DB["prs"] = [
    { id: "pr1", number: "PR-001", date: d(-2), itemId: lowItems[0].id, qty: lowItems[0].reorderQty, requestedBy: "Store", reason: "Stock reorder level se neeche hai", status: "Pending Approval", auto: true },
    { id: "pr2", number: "PR-002", date: d(-1), itemId: cons[0].id, qty: cons[0].reorderQty, requestedBy: "Production", reason: "Line par khatam hone wala hai", status: "Pending Approval" },
    { id: "pr3", number: "PR-003", date: d(-3), itemId: raw[0].id, qty: raw[0].reorderQty, requestedBy: "Store", reason: "Agli schedule ke liye raw material", status: "Approved", decidedBy: "Manager" },
    { id: "pr4", number: "PR-004", date: d(-6), itemId: raw[1].id, qty: raw[1].reorderQty, requestedBy: "Production", reason: "Chalte job ke liye", status: "PO Created" },
  ];
  const pos: DB["pos"] = [
    { id: "po1", number: "PO-001", date: d(-5), supplierId: "s1", prId: "pr4", expectedDate: d(-2), approvedBy: "Manager", status: "Partially Received",
      lines: [{ itemId: raw[1].id, qty: raw[1].reorderQty, rate: raw[1].rate, receivedQty: Math.round(raw[1].reorderQty * 0.6) }] },
    { id: "po2", number: "PO-002", date: d(-4), supplierId: "s3", expectedDate: d(3), approvedBy: "Manager", status: "Open",
      lines: [{ itemId: bought[0].id, qty: bought[0].reorderQty, rate: bought[0].rate, receivedQty: 0 },
              { itemId: bought[2].id, qty: bought[2].reorderQty, rate: bought[2].rate, receivedQty: 0 }] },
    { id: "po3", number: "PO-003", date: d(-18), supplierId: "s2", expectedDate: d(-12), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: cons[0].id, qty: cons[0].reorderQty, rate: cons[0].rate, receivedQty: cons[0].reorderQty }] },
  ];
  const gateEntries: DB["gateEntries"] = [
    { id: "ge1", number: "GE-001", date: d(-3), poId: "po1", supplierInvoice: "DEMO/441", vehicle: "PB-10-AB-1234", status: "QC Done",
      lines: [{ itemId: raw[1].id, qty: Math.round(raw[1].reorderQty * 0.6) + 5 }] },
    { id: "ge2", number: "GE-002", date: d(-1), poId: "po2", supplierInvoice: "DEMO/512", vehicle: "PB-10-CD-5678", status: "Awaiting QC",
      lines: [{ itemId: bought[0].id, qty: bought[0].reorderQty }] },
    { id: "ge3", number: "GE-003", date: d(-13), poId: "po3", supplierInvoice: "DEMO/118", vehicle: "PB-10-EF-9012", status: "QC Done",
      lines: [{ itemId: cons[0].id, qty: cons[0].reorderQty }] },
  ];
  const grns: DB["grns"] = [
    { id: "grn1", number: "GRN-001", date: d(-3), poId: "po1", gateEntryId: "ge1", billReceived: false,
      lines: [{ itemId: raw[1].id, acceptedQty: Math.round(raw[1].reorderQty * 0.6), rejectedQty: 5 }] },
    { id: "grn2", number: "GRN-002", date: d(-13), poId: "po3", gateEntryId: "ge3", billReceived: true, billNumber: "DEMO/118", billReceivedDate: d(-12),
      lines: [{ itemId: cons[0].id, acceptedQty: cons[0].reorderQty, rejectedQty: 0 }] },
  ];
  ledger.push(
    L(d(-13), cons[0].id, "GRN-002", "GRN", cons[0].reorderQty, 0, "Against PO-003"),
    L(d(-3), raw[1].id, "GRN-001", "GRN", Math.round(raw[1].reorderQty * 0.6), 0, "Against PO-001 (5 reject, REJ-001)"),
  );
  const rejections: DB["rejections"] = [
    { id: "rej1", number: "REJ-001", date: d(-3), grnId: "grn1", poId: "po1",
      lines: [{ itemId: raw[1].id, qty: 5, fault: p.rejectFault }] },
  ];

  const movements: DB["movements"] = [];
  let iss = 0;
  const issue = (item: Item, qty: number, jobIdx: number, dateOff: number) => {
    iss++;
    movements.push({ id: "m" + iss, number: "ISS-" + String(iss).padStart(3, "0"), date: d(dateOff),
      type: "Material Issue", itemId: item.id, qty, jobId: jobs[jobIdx].id });
    ledger.push(L(d(dateOff), item.id, "ISS-" + String(iss).padStart(3, "0"), "Material Issue", 0, qty, jobs[jobIdx].code));
  };
  issue(raw[0], Math.round(openingOf(raw[0]) * 0.35), 0, -4);
  issue(raw[2], Math.round(openingOf(raw[2]) * 0.3), 1, -3);
  issue(semi[0], Math.round(openingOf(semi[0]) * 0.4), 0, -2);
  issue(bought[0], Math.round(openingOf(bought[0]) * 0.3), 2, -2);
  for (const li of lowItems) {
    const target = Math.max(1, Math.floor(li.reorderLevel * 0.5));
    if (openingOf(li) > target) issue(li, openingOf(li) - target, 3, -1);
  }
  iss++;
  movements.push(
    { id: "m-ret", number: "RET-001", date: d(0), type: "Return to Store", itemId: raw[0].id, qty: 25, jobId: jobs[0].id, reason: "Unused material wapas aaya" },
    { id: "m-scr", number: "SCR-001", date: d(0), type: "Scrap / Wastage", itemId: (cons[4] ?? cons[0]).id, qty: 4, reason: "Kaam ke dauraan kharab" },
    { id: "m-cons", number: "ISS-" + String(iss).padStart(3, "0"), date: d(-1), type: "Consumable Issue", itemId: cons[0].id, qty: 2, receiver: "Ramesh Kumar", department: "Production" },
  );
  ledger.push(
    L(d(0), raw[0].id, "RET-001", "Return to Store", 25, 0, jobs[0].code + " unused returned"),
    L(d(0), (cons[4] ?? cons[0]).id, "SCR-001", "Scrap / Wastage", 0, 4, "Scrap"),
    L(d(-1), cons[0].id, "ISS-" + String(iss).padStart(3, "0"), "Consumable Issue", 0, 2, "Production"),
  );

  const boms: DB["boms"] = semi[0] ? [{
    id: "bom1", itemId: semi[0].id, note: "Ek piece ke liye material",
    lines: [{ itemId: raw[0].id, qtyPerUnit: 2 }, { itemId: bought[0].id, qtyPerUnit: 1 }],
  }] : [];
  const assemblyJobs: DB["assemblyJobs"] = semi[0] ? [
    { id: "aj1", number: "ASM-001", date: d(-2), itemId: semi[0].id, qty: 50, status: "In Progress" },
  ] : [];
  const finishedUnits: DB["finishedUnits"] = fin.slice(0, 3).flatMap((f, fi) =>
    [1, 2].map((n) => ({
      id: `fu${fi}-${n}`, itemId: f.id, serial: `${f.code}-260${n}`,
      testReport: `TR-2026-0${fi}${n}`, testDate: d(-6), warrantyStart: d(-6),
      status: "In Stock" as const,
    })));

  const challans: DB["challans"] = p.jobWorkers.slice(0, 3).map(([party, kaam], i) => {
    const item = semi[i % semi.length] ?? raw[i];
    const qty = Math.round(openingOf(item) * 0.25);
    ledger.push(L(d(-9 + i * 3), item.id, "DC-" + String(i + 1).padStart(3, "0"), "Delivery Challan", 0, qty, party));
    movements.push({ id: "m-dc" + i, number: "DC-" + String(i + 1).padStart(3, "0"), date: d(-9 + i * 3),
      type: "Delivery Challan", itemId: item.id, qty, receiver: party, reason: kaam });
    return {
      id: "dc" + (i + 1), number: "DC-" + String(i + 1).padStart(3, "0"), date: d(-9 + i * 3),
      kind: "Returnable" as const, purpose: "Job Work" as const,
      partyName: `${party} — ${kaam}`, partyType: "Job Worker" as const,
      expectedReturnDate: i === 0 ? d(-3) : d(4 + i * 2),
      lines: [{ itemId: item.id, qty, returnedQty: i === 2 ? Math.round(qty / 2) : 0, scrappedQty: 0 }],
      status: (i === 2 ? "Partially Returned" : "Open") as "Open" | "Partially Returned",
    };
  });
  const challanReturns: DB["challanReturns"] = challans[2] ? [{
    id: "dcr1", number: "DCR-001", date: d(-1), challanId: challans[2].id,
    lines: [{ itemId: challans[2].lines[0].itemId, acceptedQty: challans[2].lines[0].returnedQty, scrappedQty: 0 }],
    note: "Aadha maal wapas aaya",
  }] : [];
  if (challanReturns.length) {
    const it = challans[2].lines[0];
    ledger.push(L(d(-1), it.itemId, "DCR-001", "Challan Return", it.returnedQty, 0, "Job work se wapas"));
  }

  const dispatches: DB["dispatches"] = fin[0] ? [
    { id: "dsp1", number: "DSP-001", date: d(-2), customerId: customers[0].id, orderNumber: "ORD-501",
      lines: [{ itemId: fin[0].id, qty: 6, serials: [] }], transporter: "Demo Transport Co.",
      lrNumber: "LR-8841", vehicle: "PB-10-GH-3456", invoiced: false },
    { id: "dsp2", number: "DSP-002", date: d(-8), customerId: customers[1].id, orderNumber: "ORD-487",
      lines: [{ itemId: fin[1].id, qty: 4, serials: [] }], transporter: "Demo Transport Co.",
      lrNumber: "LR-8790", vehicle: "PB-10-JK-7890", invoiced: true, invoiceNumber: "INV-2026-114", invoicedDate: d(-7) },
  ] : [];
  for (const dsp of dispatches)
    for (const line of dsp.lines)
      ledger.push(L(dsp.date, line.itemId, dsp.number, "Dispatch", 0, line.qty, dsp.orderNumber));

  return {
    items, suppliers, customers, jobs, prs, pos, gateEntries, grns, rejections,
    movements, ledger, boms, assemblyJobs, productionReceipts: [],
    finishedUnits, dispatches, salesReturns: [], challans, challanReturns,
    purchaseReturns: [],
    firms: [{
      id: "firm-demo", name: p.firmName,
      address: p.firmAddress, billingAddress: p.firmAddress, deliveryAddress: p.firmAddress,
      gstin: "03DEMOA0000A1Z5", state: "Punjab", stateCode: "03",
      pan: "", phone: "98140 00000", email: "demo@example.com",
      bankDetails: "", terms: "Demo data — asli factory nahi hai.", isDefault: true,
    }],
    counters: { PR: 4, PO: 3, GE: 3, GRN: 2, REJ: 1, ISS: iss, RET: 1, SCR: 1,
      ASM: 1, PRD: 0, DSP: 2, DC: 3, DCR: 1, SRET: 0, PRET: 0 },
  };
}
