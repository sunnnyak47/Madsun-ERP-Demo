import type { DB, Firm, FirmRef, FirmSnapshot } from "./types";

/**
 * The group has 3 companies. One exists already (Madsun Factory ERP); the
 * Manager fills/edits all 3 profiles in Company Settings — name, address,
 * GSTIN, state/code, PAN, phone, email, bank details, terms. Nothing is
 * hardcoded from any photo: only the name "Madsun Factory ERP" is prefilled.
 * Every document (PO → gate/GRN → issue/production → dispatch/challan)
 * carries the firm it was created under as a snapshot, so prints always
 * show that company's details even if settings change later.
 */
export const MAX_FIRMS = 3;

export const blankFirm = (id: string, name = ""): Firm => ({
  id, name, address: "", billingAddress: "", deliveryAddress: "",
  gstin: "", state: "", stateCode: "", pan: "",
  phone: "", email: "", bankDetails: "", terms: "", isDefault: false,
});

/** Demo firm only — dummy naam/address/GST. Asli client ka data kabhi yahan nahi. */
export const PROVIDED_COMPANIES: Partial<Firm>[] = [
  { id: "firm-demo", name: "Demo Factory (Madsun ERP)",
    billingAddress: "Focal Point, Ludhiana (Demo)",
    deliveryAddress: "Focal Point, Ludhiana (Demo)",
    gstin: "03DEMOA0000A1Z5", state: "Punjab", stateCode: "03" },
];

const fillBlank = (firm: Firm, provided: Partial<Firm>) => {
  // Only empty fields are filled — anything Manager typed stays untouched.
  if (!firm.billingAddress?.trim() && provided.billingAddress) firm.billingAddress = provided.billingAddress;
  if (!firm.deliveryAddress?.trim() && provided.deliveryAddress) firm.deliveryAddress = provided.deliveryAddress;
  if (!firm.address.trim() && provided.billingAddress) firm.address = provided.billingAddress;
  if (!firm.gstin.trim() && provided.gstin) firm.gstin = provided.gstin;
  if (!firm.state.trim() && provided.state) firm.state = provided.state;
  if (!firm.stateCode.trim() && provided.stateCode) firm.stateCode = provided.stateCode;
};

export const defaultFirmOf = (db: DB): Firm =>
  db.firms.find((f) => f.isDefault && !f.deleted) ??
  db.firms.find((f) => !f.deleted) ??
  { ...blankFirm("firm-demo", "Madsun Factory ERP"), isDefault: true };

export const snapshotOf = (firm: Firm): FirmSnapshot => ({
  id: firm.id, name: firm.name, address: firm.billingAddress || firm.address,
  billingAddress: firm.billingAddress || firm.address,
  deliveryAddress: firm.deliveryAddress || firm.billingAddress || firm.address,
  gstin: firm.gstin,
  state: firm.state, stateCode: firm.stateCode, pan: firm.pan,
  phone: firm.phone, email: firm.email,
  bankDetails: firm.bankDetails, terms: firm.terms, pincode: firm.pincode,
});

/** Firm details to print for a document: its own snapshot first (old bills
 *  never change), then the live firm profile, then the default firm. */
export function firmForDoc(db: DB, doc?: FirmRef | null): FirmSnapshot {
  if (doc?.firmSnapshot?.name) return doc.firmSnapshot;
  const live = doc?.firmId ? db.firms.find((f) => f.id === doc.firmId) : undefined;
  return snapshotOf(live ?? defaultFirmOf(db));
}

/** Stamp a new document with the chosen firm (or the default). */
export function stampFirm<T extends object>(db: DB, doc: T, firmId?: string): T & FirmRef {
  const ref = doc as T & FirmRef;
  const firm = (firmId ? db.firms.find((f) => f.id === firmId && !f.deleted) : undefined)
    ?? defaultFirmOf(db);
  ref.firmId = firm.id;
  ref.firmSnapshot = snapshotOf(firm);
  return ref;
}

/** Ensure the firms collection exists with the Madsun Factory ERP default and
 *  exactly one default among active firms. Never invents GST/address. */
export function normalizeFirms(db: DB): void {
  if (!Array.isArray(db.firms)) db.firms = [];
  for (const f of db.firms) {
    f.name = String(f.name ?? ""); f.address = String(f.address ?? "");
    f.billingAddress = String(f.billingAddress ?? f.address ?? "");
    f.deliveryAddress = String(f.deliveryAddress ?? "");
    f.gstin = String(f.gstin ?? "").toUpperCase(); f.state = String(f.state ?? "");
    f.stateCode = String(f.stateCode ?? ""); f.pan = String(f.pan ?? "").toUpperCase();
    f.phone = String(f.phone ?? ""); f.email = String(f.email ?? "");
    f.bankDetails = String(f.bankDetails ?? ""); f.terms = String(f.terms ?? "");
    f.isDefault = !!f.isDefault; f.deleted = !!f.deleted;
  }
  if (!db.firms.some((f) => !f.deleted)) {
    db.firms = PROVIDED_COMPANIES.map((c, i) => ({
      ...blankFirm(c.id!, c.name), ...c,
      address: c.billingAddress ?? "", isDefault: i === 0,
    }));
    return;
  }
  // Seed demo firm into blank slot only.
  for (const provided of PROVIDED_COMPANIES) {
    const existing = db.firms.find((f) => !f.deleted &&
      (f.id === provided.id || f.name.trim().toLowerCase() === provided.name!.toLowerCase()));
    if (existing) { fillBlank(existing, provided); continue; }
    if (db.firms.filter((f) => !f.deleted).length < MAX_FIRMS) {
      db.firms.push({ ...blankFirm(provided.id!, provided.name), ...provided,
        address: provided.billingAddress ?? "", isDefault: false });
    }
    // 3 slots already filled with other companies: never overwrite.
  }
  const active = db.firms.filter((f) => !f.deleted);
  const defaults = active.filter((f) => f.isDefault);
  if (defaults.length === 0) active[0].isDefault = true;
  if (defaults.length > 1) defaults.slice(1).forEach((f) => { f.isDefault = false; });
  for (const f of db.firms) if (f.deleted) f.isDefault = false;
}
