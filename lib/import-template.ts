import type { XlsxSheet } from "./xlsx";

/**
 * Import template — app ke andar se download hota hai (Import page).
 * Sheet naam aur header bilkul wahi hain jo lib/import.ts ka importer
 * pehchanta hai. EXAMPLE wali row import mein khud skip ho jaati hai,
 * isliye example rehne do ya hata do — dono chalega.
 */
export const IMPORT_TEMPLATE_FILENAME = "Madsun-Factory-ERP-Master-Data-Template.xlsx";

export function importTemplateSheets(): XlsxSheet[] {
  return [
    {
      name: "Instructions",
      rows: [
        ["Madsun Factory ERP — Master Data Template"],
        [""],
        ["Kaise bharein:"],
        ["1. Har sheet mein apna data bharo — Item Master, Supplier Master, Customer Master, Job Master, Opening Stock."],
        ["2. Sheet ke naam aur pehli row (header) mat badlo."],
        ["3. EXAMPLE wali row sirf samjhane ke liye hai — import mein khud skip ho jayegi."],
        ["4. Jo sheet nahi bharni, use khaali chhod do."],
        ["5. File save karke software ke Import page par upload karo — pehle preview dikhega, confirm karne par hi save hoga."],
        [""],
        ["Category sirf ye chalegi: Raw Material, Bought-Out, Consumable, Semi-Finished, Finished Good"],
        ["Issue Type: Job-wise (job number ke bina issue nahi) ya Bulk (receiver + department)."],
        ["Job Status: Open, In Progress ya Completed."],
        ["Opening Stock mein Item Code wahi likho jo Item Master mein hai."],
      ],
    },
    {
      name: "Item Master",
      rows: [
        ["Item Code", "Item Name", "Category", "Unit", "Rate (Rs)", "Reorder Level", "Reorder Qty", "MOQ", "Bin Location", "Store Number", "Delivery Days", "Safety Stock", "Avg Daily Use", "Issue Type"],
        ["EXAMPLE-001", "EXAMPLE Copper Tube 12mm (example)", "Raw Material", "kg", 720, 100, 300, 50, "A-1", "ST-001", 5, 50, 20, "Job-wise"],
        ["EXAMPLE-002", "EXAMPLE Hex Bolt M8 (example)", "Consumable", "pcs", 6, 1000, 5000, 1000, "B-3", "ST-002", 3, 500, 200, "Bulk"],
      ],
    },
    {
      name: "Supplier Master",
      rows: [
        ["Supplier Name", "GST Number", "Address", "Phone", "Email"],
        ["EXAMPLE Sharma Traders (example)", "03EXAMPLE0001Z5", "Industrial Area, Ludhiana", "98140 00001", "supplier@example.com"],
      ],
    },
    {
      name: "Customer Master",
      rows: [
        ["Customer Name", "GST Number", "Address", "Phone", "Email"],
        ["EXAMPLE Gupta Auto (example)", "03EXAMPLE0002Z5", "Focal Point, Ludhiana", "98140 00002", "customer@example.com"],
      ],
    },
    {
      name: "Job Master",
      rows: [
        ["Job Code", "Job / Machine Name", "Customer", "Status"],
        ["EXAMPLE-JOB-1", "EXAMPLE Gear Housing Batch (example)", "EXAMPLE Gupta Auto (example)", "Open"],
      ],
    },
    {
      name: "Opening Stock",
      rows: [
        ["Item Code", "Opening Qty", "Unit", "Counted By", "Count Date"],
        ["EXAMPLE-001", 250, "kg", "Store Keeper", "2026-12-29"],
      ],
    },
  ];
}
