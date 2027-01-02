# Madsun ERP: desktop app (offline)

Website wala hi software, ek computer par band: `main.js` pehle andar ka PostgreSQL (`database.js`) chalata hai,
phir Next server (`server-entry.js`), phir window. Internet do jagah band hai: window mein (`main.js`) aur server mein (`net-guard.js`).

    cd desktop
    npm install
    npm run pack:mac     # desktop/dist/Madsun-ERP-<version>-mac-arm64.dmg

- Windows: `.exe` GitHub par banti aur jaanchi jaati hai (`.github/workflows/desktop-windows.yml`, sirf `desktop-app` branch). Data `%LOCALAPPDATA%\\Madsun ERP` mein.
- Jaanch: `npm run test:clock`, aur `MADSUN_EXE=<app ki file> npm run test:app`.
- Ghadi: `clock.js` galat tareekh par app kholne se pehle poochhta hai.
- Mac data: `~/Library/Application Support/Madsun ERP` (`database/`, `database.key`, `backups/`, `logs/`). App hatane se data nahi hat-ta.
- `database.key` aur `database/` saath rehne chahiye. Doosre computer par le jaane ke liye `.madsun` backup file hi istemal karo.
- Backup: roz ek, aur app band karte waqt agar kuch badla ho. Code: `lib/full-backup.ts`.
- Database ka bada version (17 se 18) badalna ho to pehle backup, phir nayi jagah restore. Purana folder seedha nahi khulega.
- Website par in files ka koi asar nahi: sab `MADSUN_OFFLINE=1` par hi chalta hai.
