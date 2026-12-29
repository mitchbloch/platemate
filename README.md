# Platemate

Weekly meal planning and grocery lists for a household. Imports recipes from links, text or screenshots, estimates nutrition (with cholesterol and saturated fat flags), and builds a shared grocery list from the week's plan.

## Setup

Needs Node 24 (`.nvmrc`), a [Supabase](https://supabase.com) project and an Anthropic API key.

1. **Install dependencies**
   ```bash
   npm ci
   ```

2. **Set up Supabase**
   - Create a project and copy its URL and anon key.
   - Set up the database as described in [docs/RUNBOOK.md](docs/RUNBOOK.md#rebuilding-the-database-from-scratch). The early files in `supabase/migrations/` don't replay cleanly on an empty database.

3. **Configure environment**
   ```bash
   cp .env.local.example .env.local
   ```

   | Variable | Needed for |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Everything |
   | `ANTHROPIC_API_KEY` | Importing and generating recipes |
   | `BRAVE_SEARCH_API_KEY` | Optional: finding Instagram recipes posted elsewhere |
   | `HEALTH_CHECK_KEY` | Production only: the daily health check |

4. **Run locally**, then sign up in the app and create a household
   ```bash
   npm run dev
   ```

## Checks

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

GitHub runs the same checks on every pull request.

## Deployment

Vercel deploys every push to `main`. Environment variables are set in the Vercel dashboard, for Production only.

## Tech stack

Next.js 16, TypeScript, Tailwind v4, Supabase (Postgres, Auth, Realtime), Claude API, Vercel.
