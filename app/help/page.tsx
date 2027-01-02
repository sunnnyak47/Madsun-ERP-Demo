"use client";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

/** In-app training: simple role-wise daily workflow guides. */
export default function Help() {
  const { user, role } = useStore();
  return (
    <>
      <h1>Help & Training — How to Do the Work</h1>
      <p className="sub">You are logged in as <b>{user?.displayName}</b> ({ROLE_LABEL[role]}).
        The daily work for all three roles is given step by step below. Golden rule:{" "}
        <b>stock is never edited by hand</b> — every entry comes from a document,
        so if a mistake happens, make a correction entry; do not change the old entry.</p>

      <div className="help-grid">
        <section className="card help-card">
          <h2>Store Keeper — Daily Work</h2>
          <h3>Material Received (Inward)</h3>
          <ol>
            <li>Check the PO on the Purchase page; when material arrives, create a <b>Gate Entry</b> (invoice no., vehicle).</li>
            <li>Check quantity and quality.</li>
            <li>Create the <b>GRN</b>: accepted quantity and rejected quantity separately. Stock increases only by the accepted quantity.</li>
            <li>A rejection note is created automatically for rejected material — print it and give it to Accounts.</li>
            <li>Print the GRN and give it to Accounts (this is the proof of purchase).</li>
          </ol>
          <h3>Material Issued (Issue)</h3>
          <ol>
            <li>Job-wise item (IGBT, copper tube) — <b>Material Issue</b>; job number is compulsory.</li>
            <li>Bulk item (nuts and bolts, welding rods, gloves) — <b>Consumable Issue</b>; receiver name and department are compulsory.</li>
            <li>The system blocks issuing more than the available stock — check the physical stock first.</li>
            <li>If leftover material comes back, use <b>Return to Store</b>; if it is damaged or scrap, use <b>Scrap</b> with a reason.</li>
          </ol>
          <h3>Production, Dispatch, Challan</h3>
          <ul>
            <li>When assembly is complete, use <b>Production Receipt</b> — components decrease, sub-assembly stock increases.</li>
            <li>When a machine passes testing, enter its serial number in <b>Finished Goods</b>; if it fails, send it to Rework.</li>
            <li>When dispatching a machine, create a <b>Dispatch Note</b>: tick the serial, enter transporter/LR/vehicle, and give the print to Accounts.</li>
            <li>When material goes out for job work or repair, use a <b>Returnable Challan</b>; on return, do QC and make the return entry.</li>
          </ul>
        </section>

        <section className="card help-card">
          <h2>Purchase — Daily Work</h2>
          <ol>
            <li>Check low stock and pending PRs on the Dashboard. When stock reaches the reorder level, an <b>Auto-PR</b> is created automatically.</li>
            <li>If needed, also create a <b>Purchase Requisition</b> manually — item, quantity, reason.</li>
            <li>After the Manager approves, create the <b>Purchase Order</b> — supplier, rate, expected date.</li>
            <li>Print or email the PO to the supplier. Partial delivery is allowed — multiple GRNs can be made against one PO.</li>
            <li>Follow up overdue POs from the Dashboard.</li>
            <li>When the supplier bill arrives, mark <b>Bill Received</b> on the GRN with the bill number.</li>
            <li>The Manager creates the tax invoice from the dispatch row; the bill rate comes from the sales order.</li>
          </ol>
          <h3>Reports (for Accounts)</h3>
          <ul>
            <li><b>GRN bill pending</b> — material received, bill not received.</li>
            <li><b>Dispatched not invoiced</b> — machine dispatched, invoice not made.</li>
            <li>Every report can be downloaded in Excel (CSV).</li>
          </ul>
        </section>

        <section className="card help-card">
          <h2>Manager — Control Work</h2>
          <ol>
            <li>Check the Dashboard daily: PR approvals pending, low stock, overdue POs/challans.</li>
            <li>Only the Manager can <b>approve or reject a PR</b> — after checking quantity and reason.</li>
            <li>Only the Manager can change reorder level/quantity (Item page). System suggestion: daily use × delivery days + safety stock.</li>
            <li><b>Staff Users</b>: add new staff (the password given by the Manager is their password; changing it is optional), and deactivate anyone who leaves on the same day.</li>
            <li><b>Device Lock</b>: staff can log in only from their approved factory PC/phone. The first PC is bound automatically (an alert is sent — verify it is the factory PC). If a login is attempted from a new device, <b>Approve or Reject</b> it on the Staff Users page. If the PC changes or cookies are cleared, ask the staff member, then approve there or use <b>Reset devices</b>. The lock is off by default for the Manager (for working from phone/outside); it can be switched on from Staff Users if required.</li>
            <li><b>Import</b>: bring master data and opening stock from the Excel template — preview first, then confirm.</li>
            <li><b>Stock Count</b>: after counting, approve and post the difference with a reason.</li>
            <li>Every week, download a backup from <b>Backup & Audit</b> and keep it on a pen drive/Drive.</li>
            <li>Check the audit log to see who did what, and when.</li>
          </ol>
          <h3>If a Mistake Happens</h3>
          <ul>
            <li>Entries cannot be deleted or edited — correct them with a return, scrap or adjustment entry.</li>
            <li>Forgot a password: reset it from Staff Users. Keep a second Manager account as backup in case the Manager forgets the password.</li>
            <li>Note the document number and take a screenshot, then send it to the developer.</li>
          </ul>
        </section>
      </div>

      <section className="card mt help-card">
        <h2>Alerts — Bell and Email</h2>
        <ul>
          <li>The <b>Alerts</b> button at the top shows the count of new alerts — low stock, PR approval, overdue PO/challan, pending bill/invoice.</li>
          <li>Every morning at <b>8:00 AM, a daily digest</b> arrives: low stock, pending approvals, overdue items and yesterday&apos;s summary.</li>
          <li>The Manager can switch alerts on/off, set role-wise emails and send a test email from the <b>Alerts page</b>.</li>
          <li>Email setup is done by the developer in Vercel (Resend/SMTP) — never share the password with anyone. Even if email is off, alerts remain available inside the software.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Attaching Photos and Sending the PO to the Supplier</h2>
        <ul>
          <li><b>Photo (optional):</b> a <b>Photo</b> button is available on gate entry, GRN/QC, rejection, dispatch, challan and sales return. On a phone, tapping <b>Take photo with camera</b> opens the camera. A photo of the goods is evidence — if the supplier says &quot;the goods were sent correctly&quot;, show the photo.</li>
          <li>Maximum <b>5 photos</b> per document. Photos are compressed automatically. Photos are visible only to logged-in staff; no public link opens.</li>
          <li>A photo attached by mistake can be removed by the same user on the same day; after that, only the Manager can remove it.</li>
          <li><b>Sending the PO to the supplier:</b> use <b>Send to supplier</b> next to the PO on the Purchase page — Email (with PDF), WhatsApp, or PDF download. Save the supplier&apos;s email/WhatsApp number in the Supplier master and it will be filled in automatically every time.</li>
          <li>A ready message opens on WhatsApp; the <b>PDF must be downloaded and attached</b> in the chat (the WhatsApp link does not attach the PDF automatically).</li>
          <li>When the PO was sent, to whom, and through which channel — this record appears below the PO, along with a &quot;Sent to supplier&quot; badge.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Store Number — Which Store the Material Is In</h2>
        <ul>
          <li>Every item has a <b>Store Number after the Bin</b>. It is <b>typed manually</b> — for example <b>Store 1</b>, <b>S-2</b> or <b>Main Store</b>. There is no dropdown.</li>
          <li>When adding or editing an item, fill the box right after Bin. Leaving it blank is also allowed.</li>
          <li>On the Items page, use the <b>All Stores</b> filter to see one store&apos;s items separately, or type the store name in search.</li>
          <li>At issue time, the Store Number appears with the Bin — go straight to that store.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Customers Are Visible Only to the Manager</h2>
        <ul>
          <li>On <b>Store Keeper and Purchase</b> logins there is no Customers tab — the page is named <b>Suppliers &amp; Jobs</b>. This is a rule, not a mistake.</li>
          <li>Customer names do not appear in the Job/Machine list — always issue material against the <b>job number</b>.</li>
          <li>The <b>Manager</b> creates dispatch notes and sales returns. The Store Keeper can view the dispatch list and photos and record inspection decisions.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Go-Live Checklist — Before Starting in the Factory</h2>
        <ol>
          <li>Manager account and staff accounts are created; everyone logs in and checks.</li>
          <li>Practise with demo data for 2–3 days, then take a backup and use <b>Clean Start</b> (Backup & Audit page). Demo items, parties, machines and the demo company all go away.</li>
          <li>Fill <b>Company Settings</b>: name, address, GSTIN. No invoice can be made without the GSTIN.</li>
          <li>Fill the Excel template and <b>Import</b>: items with HSN, GST and piece weight, one scrap item, suppliers, customers and what is due.</li>
          <li>Do a physical count and import <b>Opening Stock</b>, one row for each heat of steel. Then match it with the Stock Count sheet.</li>
          <li>In <b>Accounts, Vouchers</b>, approve the opening drafts and add one journal for bank and cash. Add your machines and dies in <b>Dies & Machines</b>.</li>
          <li>Run in <b>parallel for 2 to 4 weeks</b>: register and software together; match stock every evening. Until then the customer gets the invoice only from your old billing, so one sale never has two bills.</li>
          <li>Once everything matches, stop the register and use only the software. Take a backup every week.</li>
        </ol>
      </section>
    </>
  );
}
