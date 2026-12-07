# Trade Journal — Live

A trading journal that runs **entirely in the browser**. There is no backend and no database to host:
deploy the Angular app to Vercel and you have a live link.

- **Guest mode:** one click on the login page opens a demo account pre-loaded with ~35 trades,
  strategies and logged mistakes, so visitors can explore the dashboard and play around.
  The demo data is reset every time Guest is opened.
- **Real accounts:** sign up with an email and password. Accounts and trades are stored in the
  visitor's own browser (IndexedDB), and passwords are salted and hashed (PBKDF2-SHA256) with the
  Web Crypto API. Data does not sync across devices and is cleared if the user wipes site data.
- **Features:** trades CRUD with P&L (strategy pattern per instrument type), open → closed → reviewed
  state machine, XLSX/CSV import, screenshots (compressed and stored locally), strategies, mistake
  log, rule-based mistake insights, and a stats dashboard.

```
frontend/                 Angular 20 app (this is what gets deployed)
└── src/app/core/
    ├── storage/   IndexedDB persistence (local-db.service.ts)
    ├── services/  auth, trade, strategy, mistake, dashboard (local implementations)
    ├── logic/     P&L calculators, trade state machine, insight rules
    └── data/      guest-seed.ts (demo data)
```

## Run locally

```powershell
cd frontend
npm install
npm start          # http://localhost:4200
```

## Deploy on Vercel (free)

1. Push this repo to GitHub.
2. On [vercel.com](https://vercel.com): **New Project → import the repo**, set **Root Directory** to `frontend`.
   Vercel reads `frontend/vercel.json` for the build command, output directory and SPA routing.
3. Deploy. No environment variables are needed.

## Notes

- Web Crypto (used for password hashing) needs a secure context: it works on `https://` (Vercel) and `localhost`.
- Because data lives in each visitor's browser, you (the owner) never store or see user data.
