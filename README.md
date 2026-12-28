# Madsun Factory ERP — Demo

Generic factory ERP demo (Madsun Media, Ludhiana). Store, purchase approval,
gate entry → QC → GRN, job-wise issue, reorder alerts, BOM, dispatch,
job-work challans — dummy data ke saath. Ye kisi asli factory ka system
nahi hai; har page par DEMO banner dikhta hai.

Price pitch ke liye: **pehli baar ₹9,999 (setup, data import, training, custom software, pehla saal hosting/support; EMI ₹834/month × 12), uske baad ₹4,999/year renewal (EMI ₹417/month × 12).**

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

## Test

```bash
npm run test:seed   # teeno niche presets ka seed data check
npx tsc --noEmit    # type check
npm run build       # production build
```
