# Tria Onboarding Worker (Cloudflare Worker + D1)

Stores optional, anonymous first-run onboarding answers (free tier: 100k req/day + 5 GB D1).
No PII, IPs, code, file paths, or API keys are collected.

## Files
- `package.json` — `dev`, `deploy`, `db:init`, `db:stats` scripts
- `wrangler.toml` — D1 database binding (`DB` → `tria-onboarding-db`)
- `schema.sql` — `onboarding` table (`role`, `setup_mode`, `source`, `theme`, `accent`, `app_version`, `created_at`)
- `src/index.js` — `POST /onboarding` handler with allowlist validation, 1 KB payload cap, and CORS

## Deploy Steps

```bash
cd "services/tria-onboarding"
npx wrangler login
npx wrangler d1 create tria-onboarding-db
# Paste the printed database_id into wrangler.toml, then:
npm run db:init
npm run deploy
```

## Connect to Tria Desktop

`desktop/src/ComposerExtras.tsx` only sends data when **both**:
1. The user checks `Share anonymous role & referral answers`.
2. `VITE_ONBOARDING_URL` is set at build time.

```bash
VITE_ONBOARDING_URL="https://tria-onboarding.<your-subdomain>.workers.dev/onboarding" npm --prefix desktop run build
```

## Test Endpoint

```bash
curl -X POST https://tria-onboarding.<your-subdomain>.workers.dev/onboarding \
  -H "Content-Type: application/json" \
  -d '{"role":"developer","setupMode":"api","source":"Reddit","theme":"oled","accent":"#85e6a6","appVersion":"0.1 beta"}'
```

## View Stats

```bash
npm --prefix services/tria-onboarding run db:stats
```
