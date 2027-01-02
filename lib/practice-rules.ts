import type { DB } from "./types";
import { runAutoPR } from "./phase2";
import { runAccountingAuto } from "./accounting";
import { runJobAccounts } from "./job-accounts";
import { runReturnAccounts } from "./returns";
import { seedDB } from "./seed";
import { normalizeDB } from "./phase2";
import { recordHeatLot } from "./forging-modules";
import { dataOf, jobCards } from "./job-card";
import { todayISO } from "./types";

export function practiceDB(): DB {
  const db = normalizeDB(seedDB());
  // Maal dene ke abhyas ke liye ek khula job; auto PR pehle hi bana lo taaki seekhne wale ki apni PR sabse upar rahe.
  db.jobs.push({ id: "practice-job", code: "JOB-1", name: "Furnace repair", customer: "", status: "Open" });
  // Steel ke intezaar wale job ko steel mil jaye, warna "steel do" ka abhyas ruk jaata hai.
  const steels = new Set(jobCards(db).filter((j) => !dataOf(j).mat).map((j) => dataOf(j).rawItemId));
  [...steels].forEach((itemId, n) => {
    const heatNumber = `H-PRACTICE-${n + 1}`, qtyKg = 12000;
    recordHeatLot(db, { heatNumber, itemId, qtyKg, millCertificate: `MTC/PRACTICE/${n + 1}`, createdBy: "Store" });
    db.ledger.push({ id: `practice-steel-${n}`, date: todayISO(), itemId, docNumber: heatNumber, type: "Opening Stock", qtyIn: qtyKg, qtyOut: 0, note: "Practice steel" });
  });
  afterSave(db);
  // PO banane ke abhyas ke liye ek manzoor ki hui maang.
  const wheel = db.items.find((i) => i.name === "Grinding wheel 7 inch") ?? db.items[0];
  db.prs.push({ id: "practice-pr", number: "PR-PRACTICE", date: todayISO(), itemId: wheel.id, qty: 50, requestedBy: "Store", reason: "Needed next week", status: "Approved", decidedBy: "Manager" });
  return db;
}
/** Asli save ke baad server jo khud karta hai (saveState), wahi yahan bhi: auto PR aur hisaab ke draft. */
export function afterSave(db: DB) { runAutoPR(db); runAccountingAuto(db); runJobAccounts(db); runReturnAccounts(db); }
