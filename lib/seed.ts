import type { DB, Item, LedgerEntry } from "./types";
import { NICHE_PRESETS, defaultNiche, isNicheId, type NicheId, type PresetId } from "./niche-presets.ts";
import { seedAccounting, runAccountingAuto } from "./accounting.ts";
import { dispatchBill } from "./billing.ts";
import { seedForgeFactory } from "./seed-forging.ts";
import { seedForging } from "./forging.ts";
import { seedForgingModules } from "./forging-modules.ts";

/**
 * Madsun Factory ERP — dummy demo data.
 * Demo ki saari forging factory lib/seed-forging.ts se banti hain. Neeche ka hissa
 * sirf test ke purane preset (auto-parts / cycle-parts / fasteners) ka hai:
 * items, suppliers, jobs, pending PR, QC pending, low stock, overdue challan,
 * job-worker ke paas maal — dashboard pehle din se jeevant lagta hai.
 * Saara data nakli hai. Kisi asli factory ka naam/GST/data nahi.
 */
const d = (offset: number) => {
  const t = new Date(); t.setDate(t.getDate() + offset);
  return t.toISOString().slice(0, 10);
};

export function seedDB(niche: NicheId | PresetId = defaultNiche()): DB {
  if (isNicheId(niche)) return seedForgeFactory(undefined, niche);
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
    hsn: category === "Raw Material" ? "7214" : category === "Consumable" ? "3403"
      : category === "Finished Good" ? "8708" : "7326",
    gstRate: 18,
  }));
  const byCat = (c: string) => items.filter((i) => i.category === c);
  const raw = byCat("Raw Material"), bought = byCat("Bought-Out"),
    cons = byCat("Consumable"), semi = byCat("Semi-Finished"), fin = byCat("Finished Good");
  const openingOf = (item: Item) => p.items[items.indexOf(item)][5];

  const lowItems = [bought[1], cons[2], raw[3], bought[5]].filter(Boolean);
  // Stockout Shield: low item ka days-cover saaf dikhe (1.2 din type) —
  // roz ka use isiliye stock ke hisaab se set hai.
  const coverDays = [1.2, 2.1, 0.8, 2.8];
  lowItems.forEach((li, idx) => {
    const target = Math.max(1, Math.floor(li.reorderLevel * 0.5));
    li.avgDailyUse = Math.round((target / coverDays[idx]) * 100) / 100;
  });
  // Soya Hua Paisa: kuch item 30/60/90+ din se bina movement pade hain.
  const deadAge = new Map<string, number>([
    [raw[4]?.id, 135], [raw[6]?.id, 105], [semi[4]?.id, 118], [fin[5]?.id, 96],
    [bought[7]?.id, 82], [bought[8]?.id, 64], [cons[6]?.id, 47], [bought[9]?.id, 38],
  ].filter(([id]) => id) as [string, number][]);
  const ledger: LedgerEntry[] = items.map((i) =>
    L(d(-(deadAge.get(i.id) ?? 24)), i.id, "OPEN-001", "Opening Stock", openingOf(i), 0, "Opening balance (demo)"));

  const suppliers = p.suppliers.map(([name, area], i) => ({
    id: "s" + (i + 1), name,
    gst: `03DEMOS${String(1000 + i)}A1Z5`,
    address: area, phone: `98140 0000${i + 1}`, whatsapp: `98140 0000${i + 1}`,
    email: `supplier${i + 1}@example.com`,
  }));
  const customers = p.customers.map(([name, area], i) => ({
    id: "c" + (i + 1), name,
    gst: `03CUSTM${String(2000 + i)}B1Z5`,
    address: area, phone: `98720 0000${i + 1}`, pincode: "141003",
    email: `customer${i + 1}@example.com`,
  }));
  const jobStageSince = [-4, -3, -1, 0, -6, -2, -1, -5];
  const jobTarget = [240, 500, 1000, 120, 500, 800, 200, 600];
  const jobDone = [150, 320, 860, 40, 410, 300, 60, 520];
  const jobs = p.jobs.map(([name, custIdx], i) => ({
    id: "j" + (i + 1), code: "JOB-" + (101 + i), name,
    customer: customers[Number(custIdx)]?.name ?? "Internal",
    status: (i % 3 === 2 ? "Open" : "In Progress") as "Open" | "In Progress",
    // Factory Board: job kis stage par, kab se atka, kis machine/operator par.
    stage: p.stages[i % p.stages.length],
    stageSince: d(jobStageSince[i % jobStageSince.length]),
    machine: p.machines[i % p.machines.length],
    operator: p.operators[i % p.operators.length],
    targetQty: jobTarget[i % jobTarget.length],
    doneQty: jobDone[i % jobDone.length],
  }));

  const prs: DB["prs"] = [
    { id: "pr1", number: "PR-001", date: d(-2), itemId: lowItems[0].id, qty: lowItems[0].reorderQty, requestedBy: "Store", reason: "Stock is below the reorder level", status: "Pending Approval", auto: true },
    { id: "pr2", number: "PR-002", date: d(-1), itemId: cons[0].id, qty: cons[0].reorderQty, requestedBy: "Production", reason: "About to run out on the line", status: "Pending Approval" },
    { id: "pr3", number: "PR-003", date: d(-3), itemId: raw[0].id, qty: raw[0].reorderQty, requestedBy: "Store", reason: "Raw material for the next schedule", status: "Approved", decidedBy: "Manager" },
    { id: "pr4", number: "PR-004", date: d(-6), itemId: raw[1].id, qty: raw[1].reorderQty, requestedBy: "Production", reason: "For the running job", status: "PO Created" },
  ];
  const pos: DB["pos"] = [
    { id: "po1", number: "PO-001", date: d(-5), supplierId: "s1", prId: "pr4", expectedDate: d(-2), approvedBy: "Manager", status: "Partially Received",
      lines: [{ itemId: raw[1].id, qty: raw[1].reorderQty, rate: raw[1].rate, receivedQty: Math.round(raw[1].reorderQty * 0.6) }] },
    { id: "po2", number: "PO-002", date: d(-4), supplierId: "s3", expectedDate: d(3), approvedBy: "Manager", status: "Partially Received",
      lines: [{ itemId: bought[0].id, qty: bought[0].reorderQty, rate: bought[0].rate, receivedQty: 0 },
              { itemId: bought[2].id, qty: bought[2].reorderQty, rate: bought[2].rate, receivedQty: Math.round(bought[2].reorderQty / 2) }] },
    { id: "po3", number: "PO-003", date: d(-18), supplierId: "s2", expectedDate: d(-12), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: cons[0].id, qty: cons[0].reorderQty, rate: cons[0].rate, receivedQty: cons[0].reorderQty }] },
    { id: "po4", number: "PO-004", date: d(-2), supplierId: "s1", expectedDate: d(4), approvedBy: "Manager", status: "Open",
      directReason: "Monthly raw material schedule (demo)",
      lines: [{ itemId: raw[0].id, qty: Math.round(raw[0].reorderQty / 2), rate: raw[0].rate, receivedQty: 0 }] },
    // Rate Badha! ke liye purane rate wale band PO — naya rate inhi se compare hota hai.
    { id: "poh1", number: "PO-101", date: d(-45), supplierId: "s1", expectedDate: d(-40), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: raw[0].id, qty: raw[0].reorderQty, rate: Math.round(raw[0].rate * 0.92), receivedQty: raw[0].reorderQty }] },
    { id: "poh2", number: "PO-102", date: d(-20), supplierId: "s1", expectedDate: d(-15), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: raw[0].id, qty: raw[0].reorderQty, rate: Math.round(raw[0].rate * 0.96), receivedQty: raw[0].reorderQty }] },
    { id: "poh3", number: "PO-103", date: d(-38), supplierId: "s2", expectedDate: d(-33), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: raw[1].id, qty: raw[1].reorderQty, rate: Math.round(raw[1].rate * 0.93), receivedQty: raw[1].reorderQty }] },
    { id: "poh4", number: "PO-104", date: d(-30), supplierId: "s3", expectedDate: d(-25), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: bought[0].id, qty: bought[0].reorderQty, rate: Math.round(bought[0].rate * 0.9), receivedQty: bought[0].reorderQty }] },
    { id: "poh5", number: "PO-105", date: d(-50), supplierId: "s5", expectedDate: d(-45), approvedBy: "Manager", status: "Closed",
      lines: [{ itemId: cons[0].id, qty: cons[0].reorderQty, rate: Math.round(cons[0].rate * 0.94), receivedQty: cons[0].reorderQty }] },
  ];
  const gateEntries: DB["gateEntries"] = [
    { id: "ge1", number: "GE-001", date: d(-3), poId: "po1", supplierInvoice: "DEMO/441", vehicle: "PB-10-AB-1234", status: "QC Done",
      lines: [{ itemId: raw[1].id, qty: Math.round(raw[1].reorderQty * 0.6) + 5 }] },
    { id: "ge2", number: "GE-002", date: d(-1), poId: "po2", supplierInvoice: "DEMO/512", vehicle: "PB-10-CD-5678", status: "Awaiting QC",
      lines: [{ itemId: bought[0].id, qty: bought[0].reorderQty }] },
    { id: "ge3", number: "GE-003", date: d(-13), poId: "po3", supplierInvoice: "DEMO/118", vehicle: "PB-10-EF-9012", status: "QC Done",
      lines: [{ itemId: cons[0].id, qty: cons[0].reorderQty }] },
    { id: "ge4", number: "GE-004", date: d(0), poId: "po2", supplierInvoice: "DEMO/530", vehicle: "PB-10-GH-3456", status: "QC Done",
      lines: [{ itemId: bought[2].id, qty: Math.round(bought[2].reorderQty / 2) }] },
  ];
  const grns: DB["grns"] = [
    { id: "grn1", number: "GRN-001", date: d(-3), poId: "po1", gateEntryId: "ge1", billReceived: false,
      lines: [{ itemId: raw[1].id, acceptedQty: Math.round(raw[1].reorderQty * 0.6), rejectedQty: 5 }] },
    { id: "grn2", number: "GRN-002", date: d(-13), poId: "po3", gateEntryId: "ge3", billReceived: true, billNumber: "DEMO/118", billReceivedDate: d(-12),
      lines: [{ itemId: cons[0].id, acceptedQty: cons[0].reorderQty, rejectedQty: 0 }] },
    // Aaj ki GRN — Daily Owner Summary mein "aaj purchase" dikhne ke liye.
    { id: "grn3", number: "GRN-003", date: d(0), poId: "po2", gateEntryId: "ge4", billReceived: true, billNumber: "DEMO/530", billReceivedDate: d(0),
      lines: [{ itemId: bought[2].id, acceptedQty: Math.round(bought[2].reorderQty / 2), rejectedQty: 0 }] },
  ];
  ledger.push(
    L(d(-13), cons[0].id, "GRN-002", "GRN", cons[0].reorderQty, 0, "Against PO-003"),
    L(d(-3), raw[1].id, "GRN-001", "GRN", Math.round(raw[1].reorderQty * 0.6), 0, "Against PO-001 (5 reject, REJ-001)"),
    L(d(0), bought[2].id, "GRN-003", "GRN", Math.round(bought[2].reorderQty / 2), 0, "Against PO-002 (received today)"),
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
  issue(raw[2], Math.round(openingOf(raw[2]) * 0.3), 1, 0);
  issue(semi[0], Math.round(openingOf(semi[0]) * 0.4), 0, -2);
  issue(bought[0], Math.round(openingOf(bought[0]) * 0.65), 2, -2);
  for (const li of lowItems) {
    const target = Math.max(1, Math.floor(li.reorderLevel * 0.5));
    if (openingOf(li) > target) issue(li, openingOf(li) - target, 3, -1);
  }
  iss++;
  movements.push(
    { id: "m-ret", number: "RET-001", date: d(0), type: "Return to Store", itemId: raw[0].id, qty: 25, jobId: jobs[0].id, reason: "Unused material returned" },
    { id: "m-scr", number: "SCR-001", date: d(0), type: "Scrap / Wastage", itemId: (cons[4] ?? cons[0]).id, qty: 4, reason: "Damaged during work" },
    { id: "m-cons", number: "ISS-" + String(iss).padStart(3, "0"), date: d(0), type: "Consumable Issue", itemId: cons[0].id, qty: 2, receiver: p.operators[0], department: "Production" },
  );
  ledger.push(
    L(d(0), raw[0].id, "RET-001", "Return to Store", 25, 0, jobs[0].code + " unused returned"),
    L(d(0), (cons[4] ?? cons[0]).id, "SCR-001", "Scrap / Wastage", 0, 4, "Scrap"),
    L(d(0), cons[0].id, "ISS-" + String(iss).padStart(3, "0"), "Consumable Issue", 0, 2, "Production"),
  );

  const boms: DB["boms"] = [
    ...(semi[0] ? [{ id: "bom1", itemId: semi[0].id, note: "Material for one piece (demo BOM)",
      lines: [{ itemId: raw[0].id, qtyPerUnit: 6 }, { itemId: bought[4].id, qtyPerUnit: 1 }] }] : []),
    ...(semi[1] ? [{ id: "bom2", itemId: semi[1].id, note: "Material for one piece (demo BOM)",
      lines: [{ itemId: raw[1].id, qtyPerUnit: 1.5 }] }] : []),
    ...(semi[2] ? [{ id: "bom3", itemId: semi[2].id, note: "Material for one piece (demo BOM)",
      lines: [{ itemId: raw[2].id, qtyPerUnit: 1 }, { itemId: bought[3].id, qtyPerUnit: 2 }] }] : []),
  ];
  const assemblyJobs: DB["assemblyJobs"] = [
    ...(semi[0] ? [{ id: "aj1", number: "ASM-001", date: d(-14), itemId: semi[0].id, qty: 150, status: "In Progress" as const }] : []),
    ...(semi[1] ? [{ id: "aj2", number: "ASM-002", date: d(-9), itemId: semi[1].id, qty: 100, status: "In Progress" as const }] : []),
    ...(semi[2] ? [{ id: "aj3", number: "ASM-003", date: d(-11), itemId: semi[2].id, qty: 60, status: "In Progress" as const }] : []),
    ...(semi[0] ? [{ id: "aj4", number: "ASM-004", date: d(-20), itemId: semi[0].id, qty: 60, status: "Completed" as const }] : []),
  ];
  // Yield / Leakage board: expected (BOM) vs actual consumption.
  // Machine 1 par extra material ja raha hai (laal), baaki control mein.
  const receiptSeed: {
    id: string; number: string; dateOff: number; aj: string; item: Item; qty: number;
    machine: number; operator: number;
    lines: { item: Item; bomQty: number; qtyUsed: number }[];
  }[] = semi[0] && semi[1] && semi[2] ? [
    { id: "prd1", number: "PRD-001", dateOff: -2, aj: "aj1", item: semi[0], qty: 120, machine: 0, operator: 0,
      lines: [{ item: raw[0], bomQty: 720, qtyUsed: 828 }, { item: bought[4], bomQty: 120, qtyUsed: 132 }] },
    { id: "prd2", number: "PRD-002", dateOff: -5, aj: "aj2", item: semi[1], qty: 80, machine: 1, operator: 1,
      lines: [{ item: raw[1], bomQty: 120, qtyUsed: 122 }] },
    { id: "prd3", number: "PRD-003", dateOff: -8, aj: "aj3", item: semi[2], qty: 50, machine: 3, operator: 2,
      lines: [{ item: raw[2], bomQty: 50, qtyUsed: 58 }, { item: bought[3], bomQty: 100, qtyUsed: 114 }] },
    { id: "prd4", number: "PRD-004", dateOff: -12, aj: "aj1", item: semi[0], qty: 30, machine: 0, operator: 0,
      lines: [{ item: raw[0], bomQty: 180, qtyUsed: 207 }, { item: bought[4], bomQty: 30, qtyUsed: 33 }] },
    { id: "prd5", number: "PRD-005", dateOff: -16, aj: "aj4", item: semi[0], qty: 60, machine: 2, operator: 3,
      lines: [{ item: raw[0], bomQty: 360, qtyUsed: 367 }, { item: bought[4], bomQty: 60, qtyUsed: 61 }] },
  ] : [];
  const productionReceipts: DB["productionReceipts"] = receiptSeed.map((r) => ({
    id: r.id, number: r.number, date: d(r.dateOff), assemblyJobId: r.aj, itemId: r.item.id,
    qty: r.qty, machine: p.machines[r.machine], operator: p.operators[r.operator],
    lines: r.lines.map((l) => ({ itemId: l.item.id, qtyUsed: l.qtyUsed, bomQty: l.bomQty, issuedQty: l.bomQty })),
    varianceNote: r.lines.filter((l) => l.qtyUsed !== l.bomQty)
      .map((l) => `${l.item.name}: used ${l.qtyUsed} vs BOM ${l.bomQty}`).join("; ") || undefined,
  }));
  for (const r of receiptSeed) {
    // Net stock effect production page jaisa hi: issue BOM ke hisaab se
    // pehle ho chuka, receipt par sirf extra gaya material kat-ta hai.
    for (const l of r.lines)
      if (l.qtyUsed > l.bomQty)
        ledger.push(L(d(r.dateOff), l.item.id, r.number, "Production Receipt", 0,
          l.qtyUsed - l.bomQty, `${r.number} extra consumption (above BOM)`));
    ledger.push(L(d(r.dateOff), r.item.id, r.number, "Production Receipt", r.qty, 0,
      `${r.number} sub-assembly produced`));
  }
  const finishedUnits: DB["finishedUnits"] = fin.slice(0, 3).flatMap((f, fi) =>
    [1, 2].map((n) => ({
      id: `fu${fi}-${n}`, itemId: f.id, serial: `${f.code}-260${n}`,
      testReport: `TR-2026-0${fi}${n}`, testDate: d(-6), warrantyStart: d(-6),
      status: "In Stock" as const,
    })));

  // Bahar Kitna Paisa Phansa: ek challan 42 din purana (allowed loss se
  // zyada scrap — laal flag), ek 24 din purana overdue, ek aadha wapas aaya.
  const challanSeed = [
    { dateOff: -42, expectedOff: -35, allowedLossPct: 1, scrapped: -1, returnedFrac: 0 },
    { dateOff: -24, expectedOff: -4, allowedLossPct: 0.5, scrapped: 0, returnedFrac: 0 },
    { dateOff: -11, expectedOff: 3, allowedLossPct: 2, scrapped: 0, returnedFrac: 0.5 },
  ];
  const challans: DB["challans"] = p.jobWorkers.slice(0, 3).map(([party, kaam], i) => {
    const item = semi[i % semi.length] ?? raw[i];
    const qty = Math.round(openingOf(item) * 0.25);
    const cs = challanSeed[i];
    ledger.push(L(d(cs.dateOff), item.id, "DC-" + String(i + 1).padStart(3, "0"), "Delivery Challan", 0, qty, party));
    movements.push({ id: "m-dc" + i, number: "DC-" + String(i + 1).padStart(3, "0"), date: d(cs.dateOff),
      type: "Delivery Challan", itemId: item.id, qty, receiver: party, reason: kaam });
    return {
      id: "dc" + (i + 1), number: "DC-" + String(i + 1).padStart(3, "0"), date: d(cs.dateOff),
      kind: "Returnable" as const, purpose: "Job Work" as const,
      partyName: `${party} — ${kaam}`, partyType: "Job Worker" as const,
      partyPhone: `98140 0010${i + 1}`,
      expectedReturnDate: d(cs.expectedOff),
      lines: [{ itemId: item.id, qty,
        returnedQty: Math.round(qty * cs.returnedFrac),
        // scrapped -1 matlab allowed loss se zyada scrap (variance flag demo)
        scrappedQty: cs.scrapped < 0 ? Math.ceil(qty * 0.03) : Math.min(cs.scrapped, qty),
        allowedLossPct: cs.allowedLossPct }],
      status: (i === 2 ? "Partially Returned" : "Open") as "Open" | "Partially Returned",
    };
  });
  const challanReturns: DB["challanReturns"] = challans[2] ? [{
    id: "dcr1", number: "DCR-001", date: d(-1), challanId: challans[2].id,
    lines: [{ itemId: challans[2].lines[0].itemId, acceptedQty: challans[2].lines[0].returnedQty, scrappedQty: 0 }],
    note: "Half the goods returned",
  }] : [];
  if (challanReturns.length) {
    const it = challans[2].lines[0];
    ledger.push(L(d(-1), it.itemId, "DCR-001", "Challan Return", it.returnedQty, 0, "Returned from job work"));
  }

  const dispatches: DB["dispatches"] = fin[0] ? [
    { id: "dsp1", number: "DSP-001", date: d(-2), customerId: customers[0].id, orderNumber: "ORD-501",
      lines: [{ itemId: fin[0].id, qty: 6, serials: [] }], transporter: "Demo Transport Co.",
      lrNumber: "LR-8841", vehicle: "PB-10-GH-3456", invoiced: false,
      ewayDistanceKm: 320, transporterId: "03DEMOA0000A1Z5" },
    { id: "dsp2", number: "DSP-002", date: d(-8), customerId: customers[1].id, orderNumber: "ORD-487",
      lines: [{ itemId: fin[1].id, qty: 4, serials: [] }], transporter: "Demo Transport Co.",
      lrNumber: "LR-8790", vehicle: "PB-10-JK-7890", invoiced: true, invoiceNumber: "INV-2026-114", invoicedDate: d(-7),
      ewayBillNumber: "391000123456", ewayValidTill: d(1), ewayDistanceKm: 180 },
  ] : [];
  for (const dsp of dispatches)
    for (const line of dsp.lines)
      ledger.push(L(dsp.date, line.itemId, dsp.number, "Dispatch", 0, line.qty, dsp.orderNumber));

  // Factory Board: aaj ki 5 machine entry (target vs actual, downtime
  // reason ke saath) + pichle 6 din ka operator data piece-rate hisaab ke liye.
  const todayFloor: [number, number, number, number, number, string][] = [
    // machineIdx, target, good, reject, downtimeMins, reason
    [0, 500, 385, 18, 95, "Material not available"],
    [1, 450, 438, 6, 20, "Setting change"],
    [2, 300, 210, 22, 150, "Breakdown — motor overheating"],
    [3, 600, 590, 4, 0, ""],
    [4, 350, 260, 31, 70, "Operator relief did not arrive"],
  ];
  const rateFactor = [1, 0.85, 1.2, 0.7, 1.1, 0.9];
  const floorEntries: DB["floorEntries"] = todayFloor.map(
    ([mi, target, good, reject, downtime, reason], i) => ({
      id: "fe-today-" + i, date: d(0), jobId: jobs[i % jobs.length]?.id,
      machine: p.machines[mi], operator: p.operators[i % p.operators.length],
      stage: p.stages[(i + 1) % p.stages.length],
      targetQty: target, goodQty: good, rejectQty: reject,
      downtimeMins: downtime, downtimeReason: reason || undefined,
      pieceRate: Math.round(p.pieceRateBase * rateFactor[i % rateFactor.length] * 100) / 100,
    }));
  for (let day = 1; day <= 6; day++)
    for (let oi = 0; oi < 3; oi++) {
      const good = 320 + ((day * 37 + oi * 53) % 180);
      floorEntries.push({
        id: `fe-${day}-${oi}`, date: d(-day), jobId: jobs[oi % jobs.length]?.id,
        machine: p.machines[oi % p.machines.length], operator: p.operators[oi],
        stage: p.stages[(oi + 1) % p.stages.length],
        targetQty: 500, goodQty: good, rejectQty: 5 + ((day + oi * 3) % 20),
        downtimeMins: (day * 15 + oi * 10) % 60,
        downtimeReason: (day * 15 + oi * 10) % 60 > 0 ? "Setting / material wait" : undefined,
        pieceRate: Math.round(p.pieceRateBase * rateFactor[oi] * 100) / 100,
        advance: day === 3 && oi === 0 ? 2000 : day === 4 && oi === 2 ? 1500 : undefined,
      });
    }

  // Sales orders: ek pending, ek partial (dispatch se linked), ek overdue,
  // ek rejected (client ka "order reject" point demo mein dikhe).
  const soRate = (it: Item) => Math.round(it.rate * 1.4);
  const salesOrders: DB["salesOrders"] = fin[0] && fin[1] ? [
    { id: "so1", number: "SO-001", date: d(-3), customerId: customers[0].id,
      customerOrderNumber: "ORD-501", deliveryDate: d(4),
      lines: [{ itemId: fin[0].id, qty: 10, rate: soRate(fin[0]), gstRate: 18, dispatchedQty: 6 }],
      status: "Partially Dispatched", advanceReceived: 50000, advanceAdjusted: 0, invoicedTaxable: 0 },
    { id: "so2", number: "SO-002", date: d(-6), customerId: customers[1].id,
      customerOrderNumber: "ORD-512", deliveryDate: d(-2),
      lines: [{ itemId: fin[1].id, qty: 8, rate: soRate(fin[1]), gstRate: 18, dispatchedQty: 0 },
              ...(semi[0] ? [{ itemId: semi[0].id, qty: 100, rate: soRate(semi[0]), gstRate: 18, dispatchedQty: 40 }] : [])],
      status: "Partially Dispatched", advanceReceived: 25000, advanceAdjusted: 0, invoicedTaxable: 0 },
    { id: "so3", number: "SO-003", date: d(-1), customerId: customers[2 % customers.length].id,
      customerOrderNumber: "ORD-520", deliveryDate: d(9),
      lines: [{ itemId: fin[0].id, qty: 5, rate: soRate(fin[0]), gstRate: 18, dispatchedQty: 0 }],
      status: "Pending", advanceReceived: 0, advanceAdjusted: 0, invoicedTaxable: 0 },
    { id: "so4", number: "SO-004", date: d(-12), customerId: customers[1].id,
      customerOrderNumber: "ORD-470", deliveryDate: d(-5),
      lines: [{ itemId: fin[1].id, qty: 3, rate: soRate(fin[1]), gstRate: 18, dispatchedQty: 0 }],
      status: "Rejected", advanceReceived: 0, advanceAdjusted: 0, invoicedTaxable: 0,
      closeReason: "Customer rejected the order on rate (demo)" },
  ] : [];
  if (dispatches[0] && salesOrders[0]) {
    dispatches[0].salesOrderId = "so1";
    dispatches[0].lines = dispatches[0].lines.map((l) => ({ ...l, rate: soRate(fin[0]), gstRate: 18 }));
  }
  if (dispatches[1] && fin[1])
    dispatches[1].lines = dispatches[1].lines.map((l) => ({ ...l, rate: soRate(fin[1]), gstRate: 18 }));

  const db: DB = {
    items, suppliers, customers, jobs, prs, pos, gateEntries, grns, rejections,
    movements, ledger, boms, assemblyJobs, productionReceipts,
    finishedUnits, dispatches, salesReturns: [], salesOrders, challans, challanReturns,
    purchaseReturns: [], floorEntries,
    machines: [...p.machines], operators: [...p.operators],
    firms: [{
      id: "firm-demo", name: p.firmName,
      address: p.firmAddress, billingAddress: p.firmAddress, deliveryAddress: p.firmAddress,
      gstin: "03DEMOA0000A1Z5", state: "Punjab", stateCode: "03",
      pan: "", phone: "98140 00000", email: "demo@example.com", pincode: "141010",
      bankDetails: "", terms: "Demo data — not a real factory.", isDefault: true,
    }],
    counters: { PR: 4, PO: 105, GE: 4, GRN: 3, REJ: 1, ISS: iss, RET: 1, SCR: 1,
      ASM: 4, PRD: 5, DSP: 2, DC: 3, DCR: 1, SRET: 0, PRET: 0, SO: 4 },
    accounts: [], vouchers: [], fixedAssets: [], recurringVouchers: [],
    bankStatementLines: [],
    grades: [], gradeStock: [], forgingBatches: [], packingRules: [],
    billCorrections: [], gstr2bLines: [], forgingOps: [],
  };
  // Jo dispatch demo mein billed hai uska jama hua tax invoice.
  for (const d of db.dispatches) if (d.invoiced) d.invoice = dispatchBill(db, d).invoice;
  // Full accounting dummy hisaab + autonomous drafts (GRN/dispatch/challan).
  seedAccounting(db);
  // Forging pack demo: 700 kg batch, A/B/C grades, packing, GSTR-2B.
  seedForging(db);
  // Forging 21 modules demo: heat, die, cutting, fuel/power, QC, PPAP...
  seedForgingModules(db);
  runAccountingAuto(db);
  return db;
}
