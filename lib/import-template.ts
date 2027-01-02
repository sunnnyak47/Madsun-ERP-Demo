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
        ["How to fill this in:"],
        ["1. Fill in your data on each sheet — Item Master, Supplier Master, Customer Master, Job Master, Opening Stock."],
        ["2. Do not change the sheet names or the first row (header)."],
        ["3. The EXAMPLE row is only for guidance — it is skipped automatically during import."],
        ["4. Leave any sheet you do not need blank."],
        ["5. Save the file and upload it on the Import page in the software — a preview is shown first, and data is saved only after you confirm."],
        [""],
        ["Category must be one of: Raw Material, Bought-Out, Consumable, Semi-Finished, Finished Good"],
        ["Issue Type: Job-wise (no issue without a job number) or Bulk (receiver + department)."],
        ["Job Status: Open, In Progress or Completed."],
        ["In Opening Stock, use the same Item Code as in Item Master."],
        [""],
        ["For a forging factory:"],
        ["Steel: Raw Material, unit Kg. In Opening Stock write one row for each heat number, with its mill certificate."],
        ["Scrap: add one item with unit Kg and Forging Type Scrap. A job card cannot be made without it."],
        ["Boxes: Forging Type Packing. Finished pieces: Finished Good, unit Nos, with Weight per Piece."],
        ["HSN Code and GST % are needed for the tax invoice. Write 18, not 18%."],
        ["Opening Balance: what a customer owes you, or what you owe a supplier. It goes to Accounts as a draft."],
        ["State Code is only for a customer without a GST number (03 = Punjab)."],
      ],
    },
    {
      name: "Item Master",
      rows: [
        ["Item Code", "Item Name", "Category", "Unit", "Rate (Rs)", "Reorder Level", "Reorder Qty", "MOQ", "Bin Location", "Store Number", "Delivery Days", "Safety Stock", "Avg Daily Use", "Issue Type", "HSN Code", "GST %", "Weight per Piece (kg)", "Forging Type"],
        ["EXAMPLE-001", "EXAMPLE EN8 round bar 50 mm (example)", "Raw Material", "Kg", 62, 2000, 5000, 1000, "A-1", "Store 1", 5, 500, 200, "Job-wise", "7214", 18, "", ""],
        ["EXAMPLE-002", "EXAMPLE Forging scrap (example)", "Raw Material", "Kg", 34, 0, 0, 0, "Yard", "Store 1", 0, 0, 0, "Job-wise", "7204", 18, "", "Scrap"],
        ["EXAMPLE-003", "EXAMPLE Lifting hook 2 ton (example)", "Finished Good", "Nos", 210, 0, 0, 0, "F-1", "Store 1", 0, 0, 0, "Job-wise", "732619", 18, 2.1, ""],
      ],
    },
    {
      name: "Supplier Master",
      rows: [
        ["Supplier Name", "GST Number", "Address", "Phone", "Email", "Opening Balance (Rs)", "Due Date"],
        ["EXAMPLE Sharma Traders (example)", "03EXAMPLE0001Z5", "Industrial Area, Ludhiana", "98140 00001", "supplier@example.com", 150000, "2027-01-15"],
      ],
    },
    {
      name: "Customer Master",
      rows: [
        ["Customer Name", "GST Number", "Address", "Phone", "Email", "Pincode", "State Code", "Opening Balance (Rs)", "Due Date"],
        ["EXAMPLE Gupta Auto (example)", "03EXAMPLE0002Z5", "Focal Point, Ludhiana", "98140 00002", "customer@example.com", "141010", "", 90000, "2027-01-20"],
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
        ["Item Code", "Opening Qty", "Unit", "Counted By", "Count Date", "Heat Number", "Mill Certificate"],
        ["EXAMPLE-001", 1200, "Kg", "Store Keeper", "2026-12-29", "H-101", "MTC/101"],
      ],
    },
  ];
}
