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
}
export interface Supplier { id: string; name: string; gst: string; address: string; phone: string; email: string; whatsapp?: string; deleted?: boolean; }
export interface Customer { id: string; name: string; gst: string; address: string; phone: string; email: string; deleted?: boolean; }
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
  phone: string; email: string; bankDetails: string; terms: string;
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
  lines: { itemId: string; acceptedQty: number; rejectedQty: number }[]; createdBy?: string;
  /** Accounts proof tracking: has the supplier bill been received/matched? */
  billReceived?: boolean; billNumber?: string; billReceivedDate?: string;
  qcInspector?: string; qcRemarks?: string;
}
export interface RejectionNote extends FirmRef {
  id: string; number: string; date: string; grnId: string; poId: string;
  lines: { itemId: string; qty: number; fault: string }[]; createdBy?: string;
  gateEntryId?: string;
  /** Linked return-to-supplier challan + Accounts debit-note tracking. */
  challanId?: string; debitNoteNumber?: string; debitNoteDate?: string; debitNoteAmount?: number;
}
export type MovementType = "Opening Stock" | "GRN" | "Material Issue" | "Consumable Issue" | "Return to Store" | "Scrap / Wastage" | "Production Receipt" | "Dispatch" | "Delivery Challan" | "Challan Return" | "Sales Return" | "Purchase Return" | "Finished Goods" | "Stock Adjustment";
export interface Movement extends FirmRef {
  id: string; number: string; date: string; type: MovementType; itemId: string; qty: number;
  jobId?: string; receiver?: string; department?: string; reason?: string; refDoc?: string; createdBy?: string;
}
/** One immutable stock-ledger row. Current stock is ALWAYS the sum of ledger rows. */
export interface LedgerEntry {
  id: string; date: string; itemId: string; docNumber: string; type: string;
  qtyIn: number; qtyOut: number; note: string; createdBy?: string;
}

/* ---------- Phase 2: BOM / assembly / finished / dispatch / challan ---------- */
export interface BomLine { itemId: string; qtyPerUnit: number; }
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
export interface DispatchLine { itemId: string; qty: number; serials: string[]; }
export interface Dispatch extends FirmRef {
  id: string; number: string; date: string; customerId: string; orderNumber: string;
  lines: DispatchLine[]; transporter: string; lrNumber: string; vehicle: string;
  invoiced: boolean; invoiceNumber?: string; invoicedDate?: string; createdBy?: string;
}
export interface SalesReturn extends FirmRef {
  id: string; number: string; date: string; customerId: string; itemId: string;
  dispatchId?: string;
  qty: number; serial?: string; reason: string;
  status: "Inspection" | "To Stock" | "To Rework" | "Scrapped"; createdBy?: string;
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

export interface DB {
  items: Item[]; suppliers: Supplier[]; customers: Customer[]; jobs: Job[];
  prs: PurchaseRequisition[]; pos: PurchaseOrder[]; gateEntries: GateEntry[];
  grns: GRN[]; rejections: RejectionNote[]; movements: Movement[]; ledger: LedgerEntry[];
  boms: Bom[]; assemblyJobs: AssemblyJob[]; productionReceipts: ProductionReceipt[];
  finishedUnits: FinishedUnit[]; dispatches: Dispatch[]; salesReturns: SalesReturn[];
  challans: Challan[]; challanReturns: ChallanReturn[]; purchaseReturns: PurchaseReturn[];
  floorEntries: FloorEntry[];
  /** Factory Board masters — Manager nayi machine/operator yahan add karta
   *  hai, tabhi floor entry dropdown mein aata hai (go-live blocker fix). */
  machines: string[];
  operators: string[];
  firms: Firm[];
  counters: Record<string, number>;
}
export const COMPANY = {
  name: "Madsun Factory ERP",
  tagline: "Factory Store & Job-Work Control — DEMO",
};
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const fmtDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
export const todayISO = () => new Date().toISOString().slice(0, 10);
