# Trade Journal — Live — Agent Context

> Auto-loaded by GitHub Copilot for this workspace.

## What this is

A **frontend-only** Angular 20 trading journal with no backend or database. It deploys to Vercel
(Root Directory `frontend`) as a live portfolio link. It was derived from a microservice version
(`../Trade  Journal`, double space) which must **not** be modified; the NestJS/Postgres backend that
used to live here has been deleted.

## Architecture

- **Storage:** `frontend/src/app/core/storage/local-db.service.ts` — in-memory cache written through to
  IndexedDB (db `trade-journal`, store `kv`; keys `users` and `data:<userId>`). Loaded before render via
  `provideAppInitializer` in `app.config.ts`. Session id is in `localStorage` key `tj_session`.
- **Services** (`core/services/*`) expose Observables and are implemented locally via `run()` in
  `core/storage/api-error.ts`. Errors are thrown as `apiError(status, msg)` so components'
  `err.error?.message` works. There is no `HttpClient`, interceptor, proxy, or environment config.
- **Auth:** local accounts, PBKDF2-SHA256 (100k iterations, per-user salt) via Web Crypto (needs https/localhost).
- **Guest mode:** "Continue as Guest" on the login page calls `AuthService.loginAsGuest()`, which reseeds user
  id `guest` from `core/data/guest-seed.ts` (35 trades relative to today, 4 strategies, 8 mistakes) on every
  click. The sidebar shows a DEMO badge.
- **Business logic** in `core/logic/`: `pnl-calculator.ts` (strategy pattern), `trade-state-machine.ts`
  (OPEN → CLOSED → REVIEWED), `trade-analysis.ts` (mistake insight rules; walks trades chronologically).
- **Images:** compressed to JPEG (max edge 1280px) and stored as data URLs in `trade.images[].filePath`.
- **Limits:** data is per browser/device; no cross-device sync; clearing site data wipes it.

## Commands (PowerShell)

```powershell
cd frontend
npm install
npm start                                   # http://localhost:4200
npx ng build --configuration production     # output: dist/frontend/browser
```

Note: `npm run build -- --configuration production` gets mangled in PowerShell; `ng build` already
defaults to production, which is what `vercel.json` uses (`npm run build`).

## Deploy

Push to GitHub, import in Vercel with Root Directory `frontend`. No environment variables needed.
