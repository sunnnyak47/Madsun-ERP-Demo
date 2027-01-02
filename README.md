# Madsun Factory ERP — Demo

Generic factory ERP demo (Madsun Media, Ludhiana). Store, purchase approval,
gate entry → QC → GRN, job-wise issue, reorder alerts, BOM, dispatch,
job-work challans — dummy data ke saath. Ye kisi asli factory ka system
nahi hai; har page par DEMO banner dikhta hai.

Price pitch ke liye: **pehli baar ₹9,999 (setup, data import, training, custom software, pehla saal hosting/support; EMI ₹834/month × 12), uske baad ₹4,999/year renewal (EMI ₹417/month × 12).**

## Owner Control — demo ka dum (`/control`)

Dashboard ki pehli screen aur sidebar ka **Owner Control** page. Research
(28 Dec 2026) ke basis par chune gaye 7 feature, dummy data ke saath jeevant:

1. **Aaj Kya Atka Hai** (Dashboard + `/control`) — pending approval, pending QC,
   overdue job-worker challan, dispatch-bill pending, low stock, rate hike,
   dead stock, atka job — har ek ₹ value + kitne din se atka + ek-tap action.
   Saath mein **Daily Owner Summary** — ek button se WhatsApp-ready text
   (copy + wa.me share, paid API nahi).
2. **Bahar Kitna Paisa Phansa** (`/control#bahar`) — job-worker ageing: kis ke
   paas kitna maal, kitne din se, ₹ value, expected return date, allowed loss
   se zyada scrap par laal flag, wa.me reminder ready.
3. **Yield / Leakage Variance Board** (`/control#yield`) — machine/job-wise
   expected (BOM) vs actual consumption, scrap %, laal flag, "is mahine ₹X
   extra gaya".
4. **Rate Badha! Alert** (`/control#rate` + Purchase page) — supplier ka naya
   rate purane se badha to flag (kitna %, saal ka asar ₹ mein); PO banate time
   rate upar daalte hi warning.
5. **Factory Board** (`/control#factory`) — kaunsa job kahan atka (stage + din),
   machine-wise aaj ka target vs actual, operator-wise output, downtime reason,
   piece-rate hisaab sirf QC-pass quantity par. Roz ki floor entry sirf
   3 number: good, reject, downtime reason.
6. **Soya Hua Paisa** (`/control#dead`) — dead stock 30/60/90+ din buckets
   ₹ value ke saath; PR banate time warning agar item pehle se pada hai.
7. **Stockout Shield** (`/control#stockout`) — days-cover ("sirf 1.2 din ka
   stock bacha"), ek click auto PR draft, duplicate purchase check (open PO
   hai to warning + PR block), supplier ko WhatsApp-ready PO message.

Store Keeper ko rates/₹ values nahi dikhte (server mask karke bhejta hai,
piece-rate bhi) — ₹ sirf Manager/Purchase screens par dikhta hai.
Rate-hike aur dead-stock ke alert bhi bante hain (Alerts page se on/off).

**3-minute demo flow:** Dashboard tower (30 sec) → Rate Badha live PO warning
(30 sec) → Bahar phansa paisa + wa.me reminder (30 sec) → Yield board laal
machine (30 sec) → Factory Board atka job + band machine (30 sec) →
Soya hua paisa + Stockout Shield + price (30 sec).

## Niche presets — demo kaise badlein

Saare demo forging factory ke hain. Kaam (order, job card, bill, paisa) `lib/seed-forging.ts` chalata hai,
har factory ki pehchaan (steel, piece, machine, customer) `lib/forging-demos.ts` mein hai.

| Size | Demo | Id | Maal |
|---|---|---|---|
| Small | Farm implement parts | `farm-parts` | Linkage pin, shovel, plough share |
| Small | Hand tools | `hand-tools` | Spanner, plier, hammer head |
| Small | Cycle parts | `cycle-forging` | Crank, axle, fork crown |
| Small | Scaffolding fittings | `scaffolding` | Coupler, rosette, wedge pin |
| Medium | Auto and tractor parts (default) | `forging` | Connecting rod, gear blank, axle shaft |
| Medium | Nuts, bolts and studs | `nut-bolt` | Hex bolt, nut, wheel stud |
| Medium | Flanges and pipe fittings | `flanges` | Weld neck, blind flange, elbow |
| Large | Railway and truck parts | `railway` | Rail clip, draw hook, axle beam |
| Large | Heavy shafts and rings | `heavy` | Pinion shaft, rolled ring, crane hook |

Manager login, sidebar ke neeche factory chuno, **Reset demo** dabao, RESET likho. Purana data pehle backup hota hai.
Naye database par default badalna ho to env var do, jaise `DEMO_NICHE=hand-tools`.
Wazan, rate aur lot andaaze ke hain, kisi asli factory ke nahi.
`lib/niche-presets.ts` ke purane teen preset sirf test ke liye hain.

## Planning

`/planning` mein teen hisse, hisaab `lib/planning.ts` mein:
- **Deliveries** (sirf Manager): ek order ko kai tareekhon mein baanto. Har delivery par dikhta hai ki maal stock se aayega, kis job se, ya job banana baaki hai.
- **Machine plan**: Manager job ko machine, ek din ke piece aur line mein jagah deta hai. Tareekh steel, chhutti ke din aur usi item ke pichhle job se banti hai.
- **Steel needed**: kitna chahiye, store mein kitna, raaste mein kitna, aur kami par ek button se PR.

Test: `npm run test:planning`.

## Asli factory mein shuruaat (trial)

Alag Vercel project aur alag database par, demo site par kabhi nahi.
1. Backup & Audit mein backup, phir **START FRESH**. Demo ki company, machine, operator aur party khaate bhi hat jaate hain (`cleanDB`).
2. Company Settings mein naam, pata, GSTIN. Iske bina invoice nahi banta.
3. Import page ki Excel: HSN, GST, piece ka wazan, scrap item, steel ki har heat ki alag row, aur bakaya rakam.
4. Accounts mein opening ke draft approve karo, bank aur cash ka ek journal daalo. Machine aur die jodo.

Test: `npm run test:trial` (khali factory se pehle invoice tak).

## Chalana (local)

Database chahiye: PostgreSQL. `DATABASE_URL` set karo, phir:

```bash
npm install
DATABASE_URL=postgres://user:pass@host:5432/madsun_demo npm run build
DATABASE_URL=postgres://user:pass@host:5432/madsun_demo npm start
```

Pehli baar khulne par `/setup` aayega — pehla Manager account banao.
Demo ke liye ye login rakho (dummy data hai, password simple chalega):

- Manager: `manager` / `demo1234`
- Purchase: `purchase` / `demo1234` (Manager login se Staff Users mein banao)
- Store Keeper: `store` / `demo1234`

Seed data pehle database load par khud ban jata hai (chuni hui forging factory ka).
Har demo se pehle Sidebar se **Reset demo** karke data fresh kar lo.

## Deploy (free demo instance)

Alag Vercel project + alag Neon Free PostgreSQL database. **Kisi client ke
live project/database se kabhi mat jodo.** Steps:

1. Vercel par naya project banao is folder/repo se (naam: `madsun-factory-erp-demo`)
2. Project → Storage → Create Database → Neon Free → connect karo
   (`DATABASE_URL` khud set ho jayega)
3. Env var `DEMO_NICHE=forging` set karo (optional)
4. Redeploy karo, site kholo, `/setup` par Manager banao (upar wala demo login)
5. Staff Users mein Purchase + Store Keeper banao

Email alerts demo mein band rakho (SMTP env mat set karo) — in-app alerts
kaafi hain, kisi ko galti se mail nahi jayega.

## Full Accounting (29 Dec 2026)

Sidebar **Accounts** — professional double-entry hisaab:

- **Chart of Accounts:** Assets/Liabilities/Capital/Income/Expense groups,
  40 factory account seed (Cash, Bank, Debtors/Creditors, Raw/WIP/Finished
  stock, GST Input/Output CGST/SGST/IGST, Sales, Purchase, Job-work, Wages,
  Power, Rent, Transport, Discount, Round-off, Opening Balance Equity),
  supplier/customer/job-worker party account khud bante hain, opening balance.
- **Voucher:** Journal, Payment, Receipt, Contra, Sales/Purchase Invoice,
  Debit/Credit Note — auto number, GST rate per bill (CGST/SGST ya IGST
  auto split), TDS %, round-off auto. Debit ≠ Credit ho to server save rokta hai.
  Posted voucher edit nahi hota — reversal voucher se sudhaar.
- **Reports:** Ledger (running balance), Trial Balance, Profit & Loss,
  Balance Sheet (tally check), Cash Flow, Day Book, GST summary
  (output − input = net payable), Outstanding ageing 0-30/31-60/61-90/90+
  (FIFO allocation), ratio cards (gross/net margin, current ratio,
  debtor/creditor days). Excel export + print.
- **Autonomous drafts (Manager approve kare tab post):** GRN → Purchase
  draft, Tax invoice → Sales + COGS draft, Challan return → job-work
  accrual, Recurring (rent/salary) monthly draft, Fixed asset depreciation
  (WDV/SLM) saal ka draft. Supplier payment-due Owner Control tower mein.
- **Interconnection fixes (29 Dec 2026):**
  - Accounts → Vouchers mein **Approve All Drafts** (Manager-only, count +
    total confirm ke saath); Dashboard + Owner Control par draft alert —
    hisaab approve ke baad hi ledger/payable/P&L mein dikhta hai.
  - **Auto-post drafts** setting (Manager, default OFF): ON karne par
    GRN/dispatch/forging/stock-issue/debit-note draft seedha post.
  - **Bill Received** GRN par bill number + date + amount ke saath —
    purchase draft mein judta hai, "Bill Received" badge, amount farak ho
    to "Amount Mismatch" laal flag.
  - **Rejection debit note** auto draft voucher (supplier creditor kam,
    stock + GST input ulta); replacement GRN ka purchase draft rejection
    reference ke saath.
  - **Daily stock journal:** din bhar ke issue/return/scrap ka ek hi
    consolidated draft (issue = WIP/consumption, return = ulta, scrap =
    25% scrap stock + 75% loss estimate).
- **Bank Rec:** statement CSV import, amount+date match suggestion.
- **Month-end checklist:** unposted draft, negative cash/bank, GST mismatch,
  tally, overdue payment, unmatched bank lines — khud flags.
- **Roles:** Manager full; Purchase sirf purchase/payment/debit-note dekhta
  hai; Store Keeper ko accounting bilkul nahi (server masking).
- Demo seed mein teeno niche ka jeevant dummy hisaab hai; Reset demo par fresh.
- **Abhi nahi hai (alag custom):** e-invoice IRN, GSTR filing upload, payroll.

## Sales Order + E-way Bill Export (29 Dec 2026)

- **Sales Orders (Manager-only):** customer order multi-line (item, qty,
  rate, GST %), delivery date, advance received. Status: Pending /
  Partially Dispatched / Completed / Cancelled / Rejected (reason
  compulsory). Dispatch order se link — kitna gaya, kitna bacha, order qty
  se zyada dispatch server rokta hai. Delivery overdue Owner Control mein
  laal row. Order ke har dispatch ka GST tax invoice, advance adjust
  ke saath. Customer-wise pending order report + dashboard order-book card.
- **GST tax invoice:** Dispatch page par ek dispatch = ek invoice. Rate/GST
  order ya dispatch line se (andaaza nahi), number apne aap, CGST+SGST ya
  IGST state se, HSN summary, 3 copy print. Voucher, print aur e-way teeno
  `lib/billing.ts` ke ek hi hisaab se; bana hua invoice badalta nahi.
- **E-way bill export (tarika 1):** tax invoice se NIC portal bulk-upload
  **JSON** + **Excel** taiyaar — supply/doc, from/to GSTIN-name-address-
  pincode, item HSN/qty/unit/taxable/GST split, total, transporter,
  vehicle, distance. **Generation portal (ewaybillgst.gov.in) par hota
  hai** — software bill number + validity save karta hai, validity khatam
  hone se pehle Owner Control alert. 50,000 se upar ke dispatch par
  "e-way bill zaroori hai" warning. HSN + GST rate item master mein.
  Ek-click full-auto e-way bill (GSP API) alag custom hai.
- Demo seed: pending / partial / overdue / rejected order teeno niche mein.

## Must-fix 6 (29 Dec 2026)

1. Factory Board: Manager nayi machine/operator add kar sakta hai
   (`/control#factory` — Machine / Operator Master), floor entry turant chalti hai.
2. Alert email/backup mein sirf Madsun branding — purana doosri factory ka
   naam/URL kahin nahi (internal table naam screen par nahi aate).
3. Return-to-Store: bina issue ya issued se zyada return server rokta hai.
4. PO cancel / short-close / amend: sirf Manager, reason compulsory,
   audit log mein darj, PR balance ke liye wapas Approved.
5. PO qty approved PR se zyada nahi banti (form par live warning + server check).
6. Import page se Master Data Template (.xlsx, 5 sheet) download hota hai.

## Forging Pack (29 Dec 2026, client confirmed points)

Sidebar: **Forging — Batch & Grade** (`/forging`). Sab accounting se
interconnected — har entry par journal/invoice draft banta hai, Manager
Accounts mein approve karta hai.

1. **Production ek entry:** raw kg issue (jaise 700 kg), A/B/C/D/E grade
   piece, scrap + iron dust byproduct apne aap stock mein. Weight balance
   check (issue = piece + scrap + dust + burning loss), farak zyada ho to
   warning + confirm. Journal draft: finished/scrap/dust stock, burning
   loss, packing expense.
2. **Grade category configurable:** A first quality, B rejected, C/D/E
   client apne end se banaye, har grade alag stock + alag rate. B bika to
   B se, A bika to A se — stock, dispatch, sale, accounting sab grade-wise.
3. **BOM auto:** BOM line type — Consumption (raw kam), Byproduct
   (scrap/dust plus), Packing (bori kam). Production page par set hota hai.
4. **Packing/bori rule:** client rule daale (jaise 100 piece = 1 bori),
   production/dispatch par bori apne aap kam, kharcha accounting expense,
   counting dispatch note + print par.
5. **Rejection quality-wise:** A→B/C transfer, resale (invoice draft,
   alag Rejection Sales account), sales return (stock plus + credit note
   draft), scrap transfer alag rate par. Repair module nahi hai.
6. **Bill correction:** A ki jagah B ka bill kat gaya to Manager reason ke
   saath record adjust kare — grade stock + accounting theek, audit mein
   purana + naya dono. Manager-only, server bhi check karta hai.
7. **Cheque + voucher print:** Accounts → Vouchers → Voucher Print /
   Cheque Print (cheque number/date/bank/payee wahi se bharein). Har line
   par account code, dispatch print par item code + grade + bori + weight.
8. **GSTR-2B:** portal se download ki Excel/CSV/JSON import, purchase
   bills se GSTIN + invoice number + amount auto match, mismatch list
   (sirf 2B / sirf book / amount farak). Portal se auto-download GST
   API/GSP se hoga — custom, UI mein saaf likha hai.

Demo seed teeno niche mein: 700 kg batch (A 180 / B 35 / C 15), scrap/dust
item, packing rule, GSTR-2B demo lines. Reset demo par fresh.

## Job Cards (`/job-cards`)

Ek order line = ek job card: Material → Cutting → Forging → Trimming → Heat
treatment → Quality → Packing → Dispatch. Stock, scrap, die hits, ITC-04 entry,
batch, weighbridge slip aur invoice stage save karte hi khud bante hain.

- Niyam: `lib/job-card.ts` (`stageCalc`). Server wahi niyam `jobCardProblem`
  se dobara chalata hai. Heat aur fail lot ki rok: `lib/lot-hold.ts`.
- Steel sirf darj heat se nikalta hai. Heat GRN ke QC par darj hoti hai.
- Loss ki limit `LIMITS` mein hai (saw 1.5%, burning 3%, weighbridge 0.5%).
  Ye andaaza hai, factory se pakka karke badlein.
- Lot ka aakhri test maana jata hai. Fail lot pack, bik ya bill nahi hota.
- Job card Manager banata hai, stage Store Keeper bhi chala sakta hai,
  dispatch sirf Manager.

### Khaata (accounts) kaise judta hai

- **WIP:** steel nikla to 1201 se 1202 (Work in Progress), scrap 1204, QC pass
  par bacha hua 1203 aur burning 5007. Job khatam to 1202 mein zero.
  Entry server banata hai: `lib/job-accounts.ts`. Rate na ho to rate aane par.
- **Bill (Accounts → Bills):** job work, bijli, fuel. Kharcha sirf bill aane par,
  ek baar, party ke khaate mein GST/TDS ke saath: `lib/bills.ts`. Roz ki
  fuel/meter entry sirf lagat ke liye hai. Galat bill = voucher Reverse, phir se bharo.
- **Scrap:** bikri ek aam dispatch + GST invoice hai (4003), stock 1204 se.
- Factory ke draft Accounts → Vouchers mein ek saath approve ho jaate hain.

## Dies & Machines, Quality (`/machines`, `/quality`)

- **Die:** hits job ke Forging stage se apne aap ginte hain. Marammat se wapas
  aane par life naye sire se, purane hits lagat mein gine jaate hain. Bahar gayi,
  band ya doosre item ki die job par nahi lagti; life khatam ho to wajah likho.
- **Machine:** ruki machine par forging nahi hoti. Service ho gayi to agli
  tareekh apne aap lagti hai. Niyam aur server ki jaanch: `lib/shop-floor.ts`.
- **Marammat ka kharcha:** sirf Accounts → Bills → Repairs mein, bill aane par
  (die 5010, machine 6006).
- **Quality stage:** sabse kam aur zyada reading, crack, naap, reject piece aur
  wajah. Reject piece scrap mein, bache piece stock mein. Reject report
  reason/die/machine/operator se: `lib/quality.ts`.
- **Test certificate:** `/print/certificate/<job ya batch number>`, sirf pass lot
  ka. Wahi chhapta hai jo darj hai; baaki "Not recorded". Steel ki chemistry heat
  par ek baar, usi screen se.

## Profit (`/profit`, sirf Manager)

- **Whole month:** khaaton se. Sale, har bada kharcha, ₹100 ki sale mein kitna, aur pichhla mahina.
  Chalte mahine mein jo bijli, fuel, heat treatment aur mazdoori ke bill abhi nahi aaye, unka
  andaaza pehle hi ghata diya jaata hai, warna profit jhootha bada dikhega.
- **By item / customer / job:** ek waqt mein ek hi table. Naam par click karo to uske job, job par
  click karo to har kharcha, per piece bhi.
- Job ka steel, heat treatment, die aur packing uska apna. Bijli, fuel aur mazdoori us mahine garam
  kiye kilo par baanti jaati hai. Jo kharcha likha nahi, wahan "Not entered" dikhta hai.
- GRN ka bill ab maal ke hisaab se chadhta hai: loha 1201, dabbe 1205. Consumable bhi stock hai, uska kharcha (5012) issue karne par chadhta hai.

### Forging demo

`lib/seed-forging.ts` teen mahine ka kaam din-ba-din unhi functions se karta hai jo button chalate
hain: opening stock, steel ki heat, 42 job card, bill, invoice, vasooli. Isliye stock, khaate aur
profit milte hain. Isme jaan-boojh kar: ek item ghaate mein, ek lot reject, ek lot ruka hua, ek lot
heat treatment se late, ek machine band, der se paisa dene wala customer. Saare naam nakli hain.

## Forging 21 Modules (29 Dec 2026, poori list)

Forging screen ke neeche 8 sub-tab: Asal Cost + Burning, Heat numbers,
Cutting + Dual Unit, Fuel + Power, Wages, Scrap Sale, Heat treatment + PPAP,
Operations. Har module calculation + accounting/stock interconnection ke
saath; Store Keeper ko rate/cost nahi dikhta (server masking).

1. **Heat/lot traceability:** GRN heat number + mill certificate, cutting,
   production batch, dispatch tak; yield/rejection %, lot recall report.
2. **Die life:** production se shots auto, 80%/100% re-sinking alert,
   die cost per piece. Ab `/machines` par.
3. **Kg+piece dual unit:** har item dono unit, weight per piece,
   theoretical vs asal wazan farak, rate dono mein.
4. **Burning loss %:** batch/machine/operator/shift-wise, target se upar
   laal, nuksan ₹ mein, Owner Control alert.
5. **Billet cutting:** bar length, cut length, kerf, kitne piece, tukda
   (remnant) scrap stock, cutting loss %.
6. **Furnace fuel per kg:** litre + rate entry, fuel/kg, cost/kg,
   accounting draft, batch costing mein.
7. **Piece-rate mahine ka:** operator-wise, sirf QC pass par paisa,
   advance adjust, wages journal draft (mahine mein ek baar).
8. **Scrap sale:** scrap stock se sale, GST invoice draft, bana vs bika
   farak par chori flag.
9. **Asal piece cost:** loha + fuel + power + die + mazdoori + packing
   − scrap value = lagat/piece, sale rate se margin laal/hara.
10. **Downtime:** machine-wise target vs actual, downtime ghante + reason.
11. **Power per batch:** meter reading, unit/kg, cost/piece, draft.
12. **Heat treatment + ITC-04:** bahar bheja/wapas/pending, overdue,
    charges accrual, job-work challan bhi ITC-04 mein.
13. **Hardness certificate:** ab `/quality` par, print
    `/print/certificate/...`; fail lot dispatch block + Owner Control alert.
14. **Customer grade rate:** customer-wise A/B/C rate, purana rate record,
    Manager-only (Store Keeper/Purchase ko nahi dikhta).
15. **Maintenance schedule:** due alert, agli date apne aap. Ab `/machines` par.
16. **Weighbridge slip:** gross − tare = net, bill wazan se farak flag.
17. **Freight:** transporter-wise, TDS kat kar payable, per kg hisaab,
    accounting draft.
18. **Tool room:** tool issue/return, use count, calibration due flag.
19. **Energy audit:** fuel+power ₹/kg mahina trend, sabse mehenga batch.
20. **Export packing:** carton/pallet hisaab, net/tare/gross, packing list.
21. **PPAP documents:** 9 document checklist, status, expiry, complete %.

Demo seed: heat H-2481/H-2482, DIE-01 (82% life use — alert dikhega),
cutting, fuel/power, scrap sale, heat treatment, hardness pass+fail,
maintenance due, weighbridge, freight, tool, export packing, PPAP.

## Test

```bash
npm run test:forging-demo # forging demo aur profit: stock, khaate, job ka milaan (37)
npm run test:seed    # baaki teen niche presets ka seed data check
npm run test:mustfix # must-fix 6 ke server-side test case (34)
npm run test:accounts # accounting engine test case (51)
npm run test:sales    # sales order + e-way export test case (37)
npm run test:forging  # forging pack test case (65)
npm run test:forging-modules # 21 modules test case (81)
npm run test:job-card # job card, heat aur fail lot ki rok (58)
npx tsc --noEmit     # type check
npm run build        # production build
```
