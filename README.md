# Madsun Factory ERP — Demo

Generic factory ERP demo (Madsun Media, Ludhiana). Store, purchase approval,
gate entry → QC → GRN, job-wise issue, reorder alerts, BOM, dispatch,
job-work challans — dummy data ke saath. Ye kisi asli factory ka system
nahi hai; har page par DEMO banner dikhta hai.

Price pitch ke liye: **pehli baar ₹9,999 (setup, data import, training, custom software, pehla saal hosting/support; EMI ₹834/month × 12), uske baad ₹4,999/year renewal (EMI ₹417/month × 12).**

## Owner Control — demo ka dum (`/control`)

Dashboard ki pehli screen aur sidebar ka **🎯 Owner Control** page. Research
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

Ek hi demo hai, teen niche presets hain (`lib/niche-presets.ts`):

| Preset | Dummy factory | Items |
|---|---|---|
| `auto-parts` (default) | Sharma Auto Components (Demo) | Axle, gear, hub, brake drum type |
| `cycle-parts` | Gill Cycle Components (Demo) | Rim, frame, chain, mudguard type |
| `fasteners` | Khalsa Fasteners (Demo) | Bolt, nut, stud, screw type |

**Demo se pehle niche badalna (sabse aasan):**
Manager login → left sidebar ke neeche niche chuno (Auto Parts / Cycle Parts /
Fasteners) → **Reset demo** dabao → confirm karo. Poora data us niche ka ho
jayega — items, suppliers, jobs, job-workers, firm naam sab. Code chhune ki
zaroorat nahi.

**Fresh database par default niche:** env var set karo —
`DEMO_NICHE=cycle-parts` (ya `NEXT_PUBLIC_DEMO_NICHE=cycle-parts`).
Bina set kiye `auto-parts` chalega.

Naya niche jodna ho to `lib/niche-presets.ts` mein ek preset aur add karo —
items/suppliers/customers/jobs/job-workers ki list; seed generator
(`lib/seed.ts`) documents (pending PR, QC pending, low stock, overdue
challan, dispatch) khud bana deta hai.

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

Seed data pehle database load par khud ban jata hai (niche preset se).
Har demo se pehle Sidebar se **Reset demo** karke data fresh kar lo.

## Deploy (free demo instance)

Alag Vercel project + alag Neon Free PostgreSQL database. **Kisi client ke
live project/database se kabhi mat jodo.** Steps:

1. Vercel par naya project banao is folder/repo se (naam: `madsun-factory-erp-demo`)
2. Project → Storage → Create Database → Neon Free → connect karo
   (`DATABASE_URL` khud set ho jayega)
3. Env var `DEMO_NICHE=auto-parts` set karo (optional)
4. Redeploy karo, site kholo, `/setup` par Manager banao (upar wala demo login)
5. Staff Users mein Purchase + Store Keeper banao

Email alerts demo mein band rakho (SMTP env mat set karo) — in-app alerts
kaafi hain, kisi ko galti se mail nahi jayega.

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

## Test

```bash
npm run test:seed    # teeno niche presets ka seed data check
npm run test:mustfix # must-fix 6 ke server-side test case (34)
npx tsc --noEmit     # type check
npm run build        # production build
```
