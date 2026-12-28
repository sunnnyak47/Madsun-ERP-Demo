"use client";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/types";

/** In-app training: simple role-wise daily workflow guides. */
export default function Help() {
  const { user, role } = useStore();
  return (
    <>
      <h1>Help & Training — kaam kaise karein</h1>
      <p className="sub">You are logged in as <b>{user?.displayName}</b> ({ROLE_LABEL[role]}).
        Neeche teeno role ka roz ka kaam step-by-step diya hai. Golden rule:{" "}
        <b>stock kabhi haath se edit nahi hota</b> — har entry ek document se hoti hai,
        isliye galti ho to correction entry banao, purani entry badlo mat.</p>

      <div className="help-grid">
        <section className="card help-card">
          <h2>Store Keeper — roz ka kaam</h2>
          <h3>Material aaya (Inward)</h3>
          <ol>
            <li>Purchase page par PO dekho, material aane par <b>Gate Entry</b> banao (invoice no, vehicle).</li>
            <li>Quantity check + quality check karo.</li>
            <li><b>GRN</b> banao: accepted qty aur rejected qty alag-alag. Stock sirf accepted qty se badhega.</li>
            <li>Rejected material ka rejection note auto banega — print karke Accounts ko do.</li>
            <li>GRN print karke Accounts ko do (yeh purchase ki proof hai).</li>
          </ol>
          <h3>Material diya (Issue)</h3>
          <ol>
            <li>Job-wise item (IGBT, copper tube) — <b>Material Issue</b>, job number zaroori hai.</li>
            <li>Bulk item (nut-bolt, welding rod, gloves) — <b>Consumable Issue</b>, lene wale ka naam + department zaroori hai.</li>
            <li>Stock se zyada issue system rok dega — pehle physical stock check karo.</li>
            <li>Bacha material wapas aaye to <b>Return to Store</b>, kharab/scrap ho to <b>Scrap</b> reason ke saath.</li>
          </ol>
          <h3>Production, dispatch, challan</h3>
          <ul>
            <li>Assembly complete ho to <b>Production Receipt</b> — component kam, sub-assembly stock zyada.</li>
            <li>Machine test pass ho to <b>Finished Goods</b> mein serial number daalo; fail ho to Rework.</li>
            <li>Machine bhejte time <b>Dispatch Note</b>: serial tick karo, transporter/LR/vehicle likho, print Accounts ko do.</li>
            <li>Job-work/repair par material jaye to <b>Returnable Challan</b>; wapas aane par QC karke return entry.</li>
          </ul>
        </section>

        <section className="card help-card">
          <h2>Purchase — roz ka kaam</h2>
          <ol>
            <li>Dashboard par low-stock aur pending PR dekho. Stock reorder level par aate hi <b>Auto-PR</b> khud ban jata hai.</li>
            <li>Zaroorat ho to haath se bhi <b>Purchase Requisition</b> banao — item, qty, reason.</li>
            <li>Manager approve kare tab <b>Purchase Order</b> banao — supplier, rate, expected date.</li>
            <li>PO print/email supplier ko bhejo. Partial delivery chalti hai — ek PO par kai GRN ban sakte hain.</li>
            <li>Dashboard par overdue PO follow karo.</li>
            <li>Supplier bill aaye to GRN par <b>Bill Received</b> mark karo, bill number ke saath.</li>
            <li>Dispatch ka invoice ban jaye to <b>Mark Invoiced</b> karo.</li>
          </ol>
          <h3>Reports (Accounts ke liye)</h3>
          <ul>
            <li><b>GRN bill pending</b> — material aa gaya, bill nahi aaya.</li>
            <li><b>Dispatched not invoiced</b> — machine gayi, invoice nahi bana.</li>
            <li>Har report Excel (CSV) mein download hoti hai.</li>
          </ul>
        </section>

        <section className="card help-card">
          <h2>Manager — control ka kaam</h2>
          <ol>
            <li>Roz Dashboard: PR approval pending, low stock, overdue PO/challan.</li>
            <li><b>PR approve/reject</b> sirf Manager kar sakta hai — qty aur reason dekh kar.</li>
            <li>Reorder level/qty sirf Manager badal sakta hai (Item page). System suggestion: daily use × delivery days + safety stock.</li>
            <li><b>Staff Users</b>: naya staff add karo (Manager jo password de wahi unka password hai, badalna optional), jaane wale ko usi din deactivate karo.</li>
            <li><b>🔒 Device Lock</b>: staff sirf apne approved factory PC/phone se login kar sakta hai. Pehla PC apne aap bandh jata hai (alert aata hai — check kar lo wahi factory PC hai). Nayi device se login ki koshish ho to Staff Users page par <b>Approve/Reject</b> karo. PC badle ya cookies clear hon to staff ko bolo, wahan se approve ya <b>Reset devices</b> karo. Manager par lock default band hai (phone/bahar se kaam ke liye), chaaho to Staff Users se on kar sakte ho.</li>
            <li><b>Import</b>: Excel template se master data + opening stock lao — pehle preview, phir confirm.</li>
            <li><b>Stock Count</b>: ginati ke baad difference approve karke post karo, reason ke saath.</li>
            <li>Har hafte <b>Backup & Audit</b> se backup download karke pen drive/Drive mein rakho.</li>
            <li>Audit log mein dekho kisne kab kya kiya.</li>
          </ol>
          <h3>Galti ho jaye to?</h3>
          <ul>
            <li>Entry delete/edit nahi hoti — return, scrap ya adjustment entry se theek karo.</li>
            <li>Password bhool gaya: Staff Users se reset karo. Manager password bhool jaye to doosra Manager account backup rakho.</li>
            <li>Document number aur screenshot note karke developer ko bhejo.</li>
          </ul>
        </section>
      </div>

      <section className="card mt help-card">
        <h2>Alerts — bell aur email</h2>
        <ul>
          <li>Upar <b>🔔 Alerts</b> par naye alerts ki ginti dikhti hai — low stock, PR approval, PO/challan overdue, bill/invoice baki.</li>
          <li>Roz subah <b>8 baje daily digest</b> aata hai: low stock, pending approval, overdue aur kal ka summary.</li>
          <li>Manager <b>Alerts page</b> se alert on/off, role-wise email aur test email set kar sakta hai.</li>
          <li>Email setup developer Vercel mein karta hai (Resend/SMTP) — password kisi ko mat batao. Email band ho to bhi alerts software ke andar milte rahenge.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Photo lagana + PO supplier ko bhejna</h2>
        <ul>
          <li><b>Photo (optional):</b> Gate entry, GRN/QC, rejection, dispatch, challan aur sales return par <b>📷 Photo</b> button hai. Phone par <b>Camera se photo</b> dabate hi camera khulega. Maal ki photo saboot hai — supplier bole &quot;maal sahi bheja tha&quot; to photo dikhao.</li>
          <li>Ek document par max <b>5 photo</b>. Photo apne aap chhoti ho jati hai. Photo sirf login kiye staff ko dikhti hai, bahar koi link nahi khulta.</li>
          <li>Galti se lagi photo usi din khud hata sakte ho; baad mein sirf Manager hatayega.</li>
          <li><b>PO supplier ko bhejna:</b> Purchase page par PO ke saath <b>📤 Supplier ko bhejein</b> — Email (PDF ke saath), WhatsApp, ya PDF download. Supplier ka email/WhatsApp number Supplier master mein save kar do, phir har baar apne aap aa jayega.</li>
          <li>WhatsApp par message taiyaar milega; <b>PDF download karke chat mein attach</b> karni hogi (WhatsApp link se PDF apne aap attach nahi hoti).</li>
          <li>Kab, kisko, kis channel se PO gaya — iska record PO ke neeche dikhta hai, &quot;Sent to supplier&quot; badge bhi lag jata hai.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Store Number — maal kis store mein hai</h2>
        <ul>
          <li>Har item par <b>Bin ke baad Store Number</b> hai. Ye <b>haath se type</b> hota hai — jaise <b>Store 1</b>, <b>S-2</b> ya <b>Main Store</b>. Koi dropdown nahi hai.</li>
          <li>Item add/edit karte time Bin ke just baad wala box bharo. Khaali chhodna bhi chalega.</li>
          <li>Items page par <b>All Stores</b> filter se ek store ke item alag dekho, ya search mein store ka naam likh do.</li>
          <li>Issue karte time Bin ke saath Store Number dikhega — seedha wahi store jao.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Customer sirf Manager ko dikhega</h2>
        <ul>
          <li><b>Store Keeper aur Purchase</b> login par Customers tab nahi hota — page ka naam <b>Suppliers &amp; Jobs</b> dikhega. Ye rule hai, galti nahi.</li>
          <li>Job/Machine list mein customer ka naam nahi dikhta — material hamesha <b>job number</b> se issue karo.</li>
          <li>Dispatch note aur sales return <b>Manager</b> banata hai. Store Keeper dispatch list, photo, invoice mark aur inspection decision kar sakta hai.</li>
        </ul>
      </section>

      <section className="card mt help-card">
        <h2>Go-live checklist — factory mein shuru karne se pehle</h2>
        <ol>
          <li>Manager account + staff accounts bane, sab login karke check kar lein.</li>
          <li>Demo data par 2–3 din practice, phir backup lekar <b>Clean Start</b> (Backup & Audit page).</li>
          <li>Excel template bhar kar <b>Import</b> — items, suppliers, customers, jobs.</li>
          <li>Physical ginati karke <b>Opening Stock</b> import, phir Stock Count sheet se match.</li>
          <li>Ek hafta <b>parallel run</b>: register + software dono, roz shaam ko stock match karo.</li>
          <li>Sab match ho to register band, sirf software. Har hafte backup.</li>
        </ol>
      </section>
    </>
  );
}
