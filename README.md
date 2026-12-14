# yayin-saas

An AI-assisted marketing map for coaches and educators who sell through Instagram content.
One canvas connects content and channels → audience → email → sales, and the AI suggests the next step.

Status: research and development (not production).

## Modules
- Competitor tracking (Apify), with Reels view counts
- Content inbox
- Video analysis card (angle, concept, anatomy, CTA)
- Sales box (CSV import: Stripe, Shopier, Skool)
- Map canvas (React Flow)

## Stack
Next.js, Supabase (Auth, Postgres + RLS, Edge Functions, pg_cron, Vault), Vercel.

## Run locally
```bash
npm ci
supabase start
cp .env.example .env.local   # fill in values
npm run dev                  # http://127.0.0.1:3052
npm test
```

All external sources fall back to fixtures when no API key is set.

## License
MIT
