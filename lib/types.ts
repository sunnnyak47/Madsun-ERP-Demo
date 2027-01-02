export type Role = "store_keeper" | "purchase" | "manager";
export const ROLE_LABEL: Record<Role, string> = {
  store_keeper: "Store Keeper", purchase: "Purchase", manager: "Manager",
};
/** Logged-in staff user (from the server session — never from the browser). */
export interface AuthUser {
  id: string; username: string; displayName: string; role: Role;
  mustChangePassword: boolean;
}
export type Category = "Raw Material" | "Bought-Out" | "Consumable" | "Semi-Finished" | "Finished Good";
export type IssueType = "Job-wise" | "Bulk";

export interface Item {
  id: string; code: string; name: string; category: Category; unit: string;
  rate: number; reorderLevel: number; reorderQty: number; moq: number;
  binLocation: string; /** Manual store label, e.g. "Store 1" — free text, no fixed list. */ storeNumber?: string;
  deliveryDays: number; safetyStock: number;
  avgDailyUse: number; issueType: IssueType; deleted?: boolean;
  /** E-way bill / GST ke liye HSN code + GST rate % (item master se). */
  hsn?: string; gstRate?: number;
  /** Forging: ek piece ka wazan (kg) — weight balance ke liye. */
  weightPerPieceKg?: number;
  /** Dual unit: doosri unit (Kg/Piece) + theoretical weight. */
  secondaryUnit?: string; theoreticalWeightKg?: number;
  /** Forging byproduct / packing pehchan: scrap, iron dust ya bori item. */
  forgingKind?: "Scrap" | "Iron Dust" | "Packing";
}
export interface Supplier { id: string; name: string; gst: string; address: string; phone: string; email: string; whatsapp?: string; deleted?: boolean; }
export interface Customer { id: string; name: string; gst: string; address: string; phone: string; email: string; deleted?: boolean; pincode?: string;
  /** GSTIN na ho tab state yahan se — IGST ya CGST+SGST isi se tay hota hai. */
  stateCode?: string; }
export interface Job {
  id: string; code: string; name: string; customer: string;
  status: "Open" | "In Progress" | "Completed"; deleted?: boolean; firmId?: string;
  /** Factory Board (production surveillance): job abhi kis stage par hai,
   *  kab se wahi atka hai, kis machine/operator par hai, target vs done. */
  stage?: string; stageSince?: string; machine?: string; operator?: string;
  targetQty?: number; doneQty?: number;
}

/** Ek din ki floor entry — supervisor sirf 3 number daalta hai
 *  (good / reject / downtime reason), baaki board khud banta hai.
 *  Piece-rate hisaab sirf QC-pass (goodQty) par banta hai. */
export interface FloorEntry {
  id: string; date: string; jobId?: string; machine: string; operator: string;
  stage?: string; targetQty: number; goodQty: number; rejectQty: number;
  downtimeMins: number; downtimeReason?: string;
  /** ₹ per QC-pass piece. Store Keeper ko server mask karke bhejta hai. */
  pieceRate: number; advance?: number; createdBy?: string;
}

/** One of the group's companies (3 firms, Manager-editable in Company
 *  Settings). Documents snapshot the firm at creation so editing settings
 *  later never rewrites an old bill. */
export interface Firm {
  id: string; name: string; address: string; gstin: string;
  /** Billing (Invoice To) and Delivery (Consignee/Ship To) are separate. */
  billingAddress?: string; deliveryAddress?: string;
  state: string; stateCode: string; pan: string;
  phone: string; email: string; bankDetails: string; terms: string; pincode?: string;
  isDefault: boolean; deleted?: boolean;
}
export type FirmSnapshot = Omit<Firm, "isDefault" | "deleted">;
export interface FirmRef { firmId?: string; firmSnapshot?: FirmSnapshot; }

export type PRStatus = "Pending Approval" | "Approved" | "Rejected" | "PO Created";
export interface PurchaseRequisition {
  id: string; number: string; date: string; itemId: string; qty: number;
  requestedBy: string; reason: string; status: PRStatus; auto?: boolean;
  createdBy?: string; decidedBy?: string;
}
export interface POLine { itemId: string; qty: number; rate: number; receivedQty: number; }
export type POStatus = "Open" | "Partially Received" | "Closed" | "Cancelled" | "Short Closed";
export interface POAmendment {
  date: string; by: string; reason: string;
  changes: string[];
}
export interface PurchaseOrder extends FirmRef {
  id: string; number: string; date: string; supplierId: string; prId?: string;
  expectedDate: string; lines: POLine[]; status: POStatus;
  approvedBy: string; createdBy?: string;
  /** Manager direct PO (no PR) — reason is compulsory and audit-visible. */
  directReason?: string;
  /** Manager cancel / short-close — reason compulsory, audit-visible.
   *  Cancelled = kuch receive nahi hua, poora PO band.
   *  Short Closed = kuch receive hua, baaki qty supplier nahi bhejega. */
  closureReason?: string; closedBy?: string; closedDate?: string;
  amendments?: POAmendment[];
}
/** PO abhi zinda hai (gate entry / pending delivery ho sakti hai)? */
export const isOpenPO = (p: PurchaseOrder) =>
  p.status === "Open" || p.status === "Partially Received";
export interface GateEntry extends FirmRef {
  id: string; number: string; date: string; poId: string; supplierInvoice: string;
  vehicle: string; lines: { itemId: string; qty: number }[]; status: "Awaiting QC" | "QC Done"; createdBy?: string;
  invoiceDate?: string; transporter?: string;
  /** Filled at the QC step (Step 4) before GRN creation. */
  qcInspector?: string; qcRemarks?: string;
  /** Replacement = supplier sends replacement for rejected/returned qty,
   *  even when the PO is already fully received/closed. */
  kind?: "Normal" | "Replacement";
  replacementForRejectionId?: string; replacementForPurchaseReturnId?: string;
}
export interface GRN extends FirmRef {
  id: string; number: string; date: string; poId: string; gateEntryId: string;
  lines: { itemId: string; acceptedQty: number; rejectedQty: number; heatNumber?: string; millCertificate?: string }[]; createdBy?: string;
  /** Accounts proof tracking: supplier bill received — number, bill ki
   *  apni date aur bill amount purchase draft voucher se judte hain;
   *  amount GRN value se farak ho to mismatch flag lagta hai. */
  billReceived?: boolean; billNumber?: string; billReceivedDate?: string;
  billDate?: string; billAmount?: number;
  qcInspector?: string; qcRemarks?: string;
}
export interface RejectionNote extends FirmRef {
  id: string; number: string; date: string; grnId: string; poId: string;
  lines: { itemId: string; qty: number; fault: string }[]; createdBy?: string;
  gateEntryId?: string;
  /** Linked return-to-supplier challan + Accounts debit-note tracking. */
  challanId?: string; debitNoteNumber?: string; debitNoteDate?: string; debitNoteAmount?: number;
}
export type MovementType = "Opening Stock" | "GRN" | "Material Issue" | "Consumable Issue" | "Return to Store" | "Scrap / Wastage" | "Production Receipt" | "Dispatch" | "Delivery Challan" | "Challan Return" | "Sales Return" | "Purchase Return" | "Finished Goods" | "Stock Adjustment" | "Forging Production" | "Grade Transfer" | "Rejection Resale" | "Scrap Transfer" | "Packing Issue" | "Bill Correction";
export interface Movement extends FirmRef {
  id: string; number: string; date: string; type: MovementType; itemId: string; qty: number;
  jobId?: string; receiver?: string; department?: string; reason?: string; refDoc?: string; createdBy?: string;
}
/** One immutable stock-ledger row. Current stock is ALWAYS the sum of ledger rows. */
export interface LedgerEntry {
  id: string; date: string; itemId: string; docNumber: string; type: string;
  qtyIn: number; qtyOut: number; note: string; createdBy?: string;
  /** Forging grade interconnection — kis grade ka maal hila. */
  gradeId?: string;
}

/* ---------- Phase 2: BOM / assembly / finished / dispatch / challan ---------- */
export interface BomLine {
  itemId: string; qtyPerUnit: number;
  /** Forging BOM: Consumption = raw apne aap kam, Byproduct = scrap/dust
   *  apne aap plus, Packing = bori/box apne aap kam. */
  kind?: "Consumption" | "Byproduct" | "Packing";
}
export interface Bom {
  id: string; itemId: string; lines: BomLine[]; note?: string; createdBy?: string;
}
export interface AssemblyJob extends FirmRef {
  id: string; number: string; date: string; itemId: string; qty: number;
  status: "Open" | "In Progress" | "Completed"; createdBy?: string;
}
export interface ProductionReceiptLine {
  itemId: string; qtyUsed: number; bomQty: number; issuedQty: number;
}
export interface ProductionReceipt {
  id: string; number: string; date: string; assemblyJobId: string; itemId: string;
  qty: number; lines: ProductionReceiptLine[]; varianceNote?: string; createdBy?: string;
  /** Yield board ke liye: kis machine/operator par bana. */
  machine?: string; operator?: string;
  /** Manager-only override when no BOM exists — reason compulsory. */
  overrideReason?: string;
}
export type FinishedStatus = "In Stock" | "Rework" | "Dispatched" | "Returned - Inspection";
export interface FinishedUnit extends FirmRef {
  id: string; itemId: string; serial: string; testReport: string; testDate: string;
  warrantyStart: string; status: FinishedStatus; customerId?: string;
  dispatchId?: string; dispatchDate?: string; createdBy?: string;
}
export interface DispatchLine {
  itemId: string; qty: number; serials: string[]; rate?: number; gstRate?: number;
  /** Forging grade (A/B/C…) — sale usi grade stock se kat-ti hai. */
  gradeId?: string;
  /** Packing: kitni bori/box lage, kul wazan kg. */
  packingQty?: number; packingItemId?: string; weightKg?: number; heatNumber?: string;
}
/** Tax invoice ki jami hui copy — banne ke baad kabhi nahi badalti. */
export interface TaxInvoiceLine {
  itemId: string; code: string; name: string; hsn: string;
  qty: number; unit: string; rate: number; gstRate: number;
  gradeId?: string; gradeName?: string;
  taxable: number; cgst: number; sgst: number; igst: number;
}
export interface TaxInvoice {
  firm: FirmSnapshot;
  customer: { name: string; address: string; gst: string; phone: string; pincode?: string; stateCode: string };
  interState: boolean; lines: TaxInvoiceLine[];
  taxable: number; cgst: number; sgst: number; igst: number;
  roundOff: number; total: number;
  /** Order ka advance jo is bill mein kata. */
  advance: number;
}
export interface Dispatch extends FirmRef {
  id: string; number: string; date: string; customerId: string; orderNumber: string;
  lines: DispatchLine[]; transporter: string; lrNumber: string; vehicle: string;
  invoiced: boolean; invoiceNumber?: string; invoicedDate?: string; createdBy?: string;
  invoice?: TaxInvoice;
  salesOrderId?: string;
  /** E-way bill (portal par generate hota hai — number yahan likho). */
  ewayBillNumber?: string; ewayValidTill?: string; ewayDistanceKm?: number;
  transporterId?: string;
}
/* ---------- Sales Order (29 Dec 2026) ---------- */
export type SalesOrderStatus = "Pending" | "Partially Dispatched" | "Completed" | "Cancelled" | "Rejected";
export interface SalesOrderLine {
  itemId: string; qty: number; rate: number; gstRate: number; dispatchedQty: number;
  gradeId?: string;
}
export interface SalesOrder extends FirmRef {
  id: string; number: string; date: string; customerId: string;
  customerOrderNumber: string; deliveryDate: string;
  lines: SalesOrderLine[]; status: SalesOrderStatus;
  advanceReceived: number; advanceAdjusted: number;
  /** Kitni taxable value ka sales invoice draft ban chuka hai. */
  invoicedTaxable: number;
  closeReason?: string; createdBy?: string;
}
export interface SalesReturn extends FirmRef {
  id: string; number: string; date: string; customerId: string; itemId: string;
  dispatchId?: string;
  qty: number; serial?: string; reason: string;
  status: "Inspection" | "To Stock" | "To Rework" | "Scrapped"; createdBy?: string;
  /** Forging: kis grade ka maal wapas aaya, rate/weight accounting ke liye. */
  gradeId?: string; rate?: number; weightKg?: number;
}
export interface ChallanLine {
  itemId: string; qty: number; returnedQty: number; scrappedQty: number;
  /** Item received back if different (e.g. machined semi-finished item). */
  returnItemId?: string;
  /** Job-worker ko kitna % loss allowed hai (plating/handling). Isse zyada
   *  scrap/short ho to "Bahar Kitna Paisa Phansa" screen laal flag deti hai. */
  allowedLossPct?: number;
}
export interface Challan extends FirmRef {
  id: string; number: string; date: string;
  kind: "Returnable" | "Non-Returnable";
  purpose: "Job Work" | "Repair" | "Demo" | "Return to Supplier" | "Other";
  partyName: string; partyType: "Job Worker" | "Supplier" | "Customer" | "Other";
  /** Job-worker ka WhatsApp number — overdue reminder wa.me se ready milta hai. */
  partyPhone?: string;
  expectedReturnDate: string; lines: ChallanLine[];
  status: "Open" | "Partially Returned" | "Closed"; createdBy?: string;
  rejectionId?: string; purchaseReturnId?: string;
  /** Job-worker machining bill tracking (bill itself goes to Accounts). */
  machiningBillNumber?: string; machiningBillAmount?: number;
  machiningBillDate?: string; machiningBillReceived?: boolean;
}
export interface ChallanReturn {
  id: string; number: string; date: string; challanId: string;
  lines: { itemId: string; acceptedQty: number; scrappedQty: number; returnItemId?: string }[];
  note?: string; createdBy?: string;
}
export interface PurchaseReturn extends FirmRef {
  id: string; number: string; date: string; grnId: string; supplierId: string;
  lines: { itemId: string; qty: number }[]; reason: string; createdBy?: string;
  challanId?: string; debitNoteNumber?: string; debitNoteDate?: string; debitNoteAmount?: number;
}


/* ---------- Accounting (full double-entry, 29 Dec 2026) ---------- */
export type AccountGroup = "Assets" | "Liabilities" | "Capital" | "Income" | "Expense";
export interface Account {
  id: string; code: string; name: string; group: AccountGroup;
  /** Sub-group label: Cash & Bank, Sundry Debtors, GST, Direct Expense... */
  subGroup: string;
  openingDebit: number; openingCredit: number;
  partyType?: "Supplier" | "Customer" | "Job Worker";
  partyId?: string; gstin?: string; creditDays?: number;
  isSystem?: boolean; deleted?: boolean;
}
export type VoucherType = "Journal" | "Payment" | "Receipt" | "Contra" |
  "Sales Invoice" | "Purchase Invoice" | "Debit Note" | "Credit Note";
export interface VoucherLine {
  accountId: string; debit: number; credit: number;
  gstRate?: number; hsn?: string; note?: string;
}
export interface Voucher {
  id: string; number: string; type: VoucherType; date: string;
  partyAccountId?: string; narration: string; lines: VoucherLine[];
  status: "Draft" | "Posted" | "Reversed";
  /** Autonomous draft ka source: GRN / Dispatch / ChallanReturn / Recurring / Depreciation / Manual */
  source?: string; sourceId?: string;
  dueDate?: string; tdsRate?: number; tdsAmount?: number; roundOff?: number;
  reversalOf?: string; reversedBy?: string;
  createdBy?: string; postedBy?: string;
  /** Cheque print ke liye (Payment voucher par). */
  chequeNumber?: string; chequeDate?: string; bankName?: string; payeeName?: string;
  /** Supplier bill reference (GRN bill received se judta hai). */
  refNumber?: string; refDate?: string; refAmount?: number;
  billReceived?: boolean;
  /** Bill amount GRN/voucher amount se farak — Manager check kare. */
  amountMismatch?: boolean;
  /** Consolidated daily stock-issue draft kin movement ids ko cover karta hai. */
  coveredIds?: string[];
}
/** Accounting settings — Manager set karta hai. Auto-post ON ho to auto
 *  draft (GRN/dispatch/forging/issue/debit note) seedha post ho jata hai.
 *  Default OFF: control wala design, Manager approve kare tab post. */
export interface AccountingSettings {
  autoPostDrafts: boolean;
}
export interface FixedAsset {
  id: string; name: string; purchaseDate: string; cost: number;
  method: "WDV" | "SLM"; ratePct: number; salvageValue?: number;
  accountId?: string; deleted?: boolean;
}
export interface RecurringVoucher {
  id: string; name: string; type: VoucherType; dayOfMonth: number;
  partyAccountId?: string; narration: string; lines: VoucherLine[];
  active: boolean; lastGeneratedMonth?: string;
}
export interface BankStatementLine {
  id: string; date: string; narration: string;
  debit: number; credit: number; balance?: number;
  matchedVoucherId?: string; importedAt?: string;
}

/* ---------- Forging Pack (29 Dec 2026, client confirmed points) ---------- */
/** Grade category — client apne end se set kare: A first quality,
 *  B rejected/second, C bhi ho sakti hai. valueRate = stock value ₹/piece
 *  (ya ₹/kg agar item kg mein hai), saleRate = aam bikri rate. */
export interface Grade {
  id: string; code: string; name: string;
  valueRate: number; saleRate: number;
  /** true = rejection grade (B/C) — resale/scrap isi se hota hai. */
  isRejection?: boolean; deleted?: boolean; createdBy?: string;
}
/** Grade-wise stock ledger — item ledger ka partition hai, double count
 *  nahi: item stock kul, grade stock usi kul ka grade-wise hissa. */
export interface GradeStockEntry {
  id: string; date: string; itemId: string; gradeId: string;
  docNumber: string; type: string;
  qtyIn: number; qtyOut: number;
  weightInKg: number; weightOutKg: number;
  valueRate: number; note: string; createdBy?: string;
}
export interface ForgingOutput {
  gradeId: string; qty: number; weightKg: number; valueRate: number; value: number;
}
export interface ForgingBatch extends FirmRef {
  id: string; number: string; date: string;
  rawItemId: string; issueKg: number; rawRatePerKg: number;
  outputItemId: string; outputs: ForgingOutput[];
  scrapItemId?: string; scrapKg: number; scrapRatePerKg: number;
  dustItemId?: string; dustKg: number; dustRatePerKg: number;
  burningLossKg: number; varianceKg: number; variancePct: number;
  packingItemId?: string; packingQty: number; packingCost: number;
  bomUsed?: boolean; machine?: string; operator?: string;
  heatNumber?: string; dieId?: string; shift?: string; furnace?: string;
  /** Job Card se bana batch: loha aur scrap stage par hi stock mein chadh chuka. */
  jobCard?: string;
  journalVoucherId?: string; createdBy?: string;
}
/** Packing rule client apne end se daale: jaise 100 piece = 1 bori. */
export interface PackingRule {
  id: string; itemId: string; packingItemId: string;
  piecesPerPack: number; ratePerPack: number;
  active: boolean; createdBy?: string;
}
/** Bill correction audit record: purana grade, naya grade, reason, kisne. */
export interface BillCorrection {
  id: string; number: string; date: string;
  dispatchId?: string; voucherId?: string; itemId: string;
  fromGradeId: string; toGradeId: string; qty: number;
  oldRate: number; newRate: number; valueDifference: number;
  reason: string; correctedBy: string;
  journalVoucherId?: string; createdBy?: string;
}
/** GSTR-2B line — portal se download ki file import hoti hai.
 *  Portal se auto-download GST API/GSP se hoga (custom). */
export interface Gstr2bLine {
  id: string; supplierGstin: string; supplierName: string;
  invoiceNumber: string; invoiceDate: string;
  taxableValue: number; cgst: number; sgst: number; igst: number;
  totalValue: number; importedAt: string; period?: string;
}

/* ---------- Forging 21 Modules (29 Dec 2026, poori list) ---------- */
export type ForgingOpKind =
  "HeatLot" | "Die" | "DieUsage" | "DieResinking" | "BilletCutting" |
  "FuelEntry" | "PowerEntry" | "PieceRatePayment" | "ScrapSale" |
  "HeatTreatment" | "HardnessTest" | "CustomerGradeRate" |
  "Maintenance" | "Weighbridge" | "Freight" | "Tool" | "ToolIssue" |
  "ExportPacking" | "PpapDoc" | "JobCard" | "ServiceBill" | "Breakdown" | "Quotation" |
  "Delivery" | "MachinePlan";
/** Forging modules ka ek record — kind se module pehchana jata hai,
 *  data mein module ke khaas fields. Rate/cost Store Keeper ko mask. */
export interface ForgingOp {
  id: string; kind: ForgingOpKind; number: string; date: string;
  status?: string; itemId?: string; customerId?: string; supplierId?: string;
  gradeId?: string; machine?: string; operator?: string;
  heatNumber?: string; dieId?: string; batchNumber?: string;
  qty: number; qty2: number; weightKg: number;
  amount: number; rate: number;
  data: Record<string, unknown>; note: string; createdBy?: string;
}

export interface DB {
  items: Item[]; suppliers: Supplier[]; customers: Customer[]; jobs: Job[];
  prs: PurchaseRequisition[]; pos: PurchaseOrder[]; gateEntries: GateEntry[];
  grns: GRN[]; rejections: RejectionNote[]; movements: Movement[]; ledger: LedgerEntry[];
  boms: Bom[]; assemblyJobs: AssemblyJob[]; productionReceipts: ProductionReceipt[];
  finishedUnits: FinishedUnit[]; dispatches: Dispatch[]; salesReturns: SalesReturn[];
  salesOrders: SalesOrder[];
  challans: Challan[]; challanReturns: ChallanReturn[]; purchaseReturns: PurchaseReturn[];
  floorEntries: FloorEntry[];
  /** Factory Board masters — Manager nayi machine/operator yahan add karta
   *  hai, tabhi floor entry dropdown mein aata hai (go-live blocker fix). */
  machines: string[];
  operators: string[];
  accounts: Account[]; vouchers: Voucher[];
  accountingSettings?: AccountingSettings;
  fixedAssets: FixedAsset[]; recurringVouchers: RecurringVoucher[];
  bankStatementLines: BankStatementLine[];
  grades: Grade[]; gradeStock: GradeStockEntry[];
  forgingBatches: ForgingBatch[]; packingRules: PackingRule[];
  billCorrections: BillCorrection[]; gstr2bLines: Gstr2bLine[];
  forgingOps: ForgingOp[];
  firms: Firm[];
  counters: Record<string, number>;
}
export const COMPANY = {
  name: "Madsun Factory ERP",
  tagline: "Factory Store & Job-Work Control — DEMO",
};
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const fmtDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
/** Sirf demo data banate waqt: us din ki tareekh jis din ka kaam likha ja raha hai. */
let demoDay = "";
export const setDemoDay = (day: string) => { demoDay = day; };
export const demoDayNow = () => demoDay;
/** India ka aaj. Sirf toISOString() UTC deta hai: raat 12 se 5:30 tak kal ki tareekh lagti thi. */
export const indiaDay = (at = Date.now()) => new Date(at + 330 * 60000).toISOString().slice(0, 10);
export const todayISO = () => demoDay || indiaDay();
