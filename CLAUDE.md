# Platemate

## What is this?
Weekly meal planning & grocery list tool for a couple. AI-powered recipe import from URLs, nutrition-aware (cholesterol/sat fat flagging), store-grouped grocery lists.

## Tech Stack
- Next.js 16 + App Router + TypeScript (strict)
- Tailwind v4 (no component library)
- Supabase (Postgres + Auth + RLS)
- Claude API (recipe extraction + nutrition estimation)
- Vercel (hosting, auto-deploy on push)

## Architecture
- **Hybrid**: Pure TypeScript modules in `src/lib/`, thin App Router UI on top
- **Server components** by default (read-heavy pages)
- **Client components** only when needed (`"use client"` for forms, auth state, interactive planner)
- **JSONB ingredients** in the recipes table (not normalized at rest; grocery merge normalizes them via `ingredientMerge.ts`)
- **Single Claude API call** per recipe import (extraction + nutrition + per-ingredient `shoppingName` in one pass)
- **Recipe generation** (`/recipes/generate`): Sonnet 5.5 chat (`effort: "medium"`), one structured-output call per turn returning either up to 3 options or a full `ParsedRecipe` draft plus library matches; household dietary/nutrient priorities in the system prompt; the library digest is the last system block with `cache_control`; photos downscaled client-side and never stored
- **Nutrition model** (decision support, not medical advice): values are per-serving estimates (site-published, else Claude). The week is per person: Σ value × servings ÷ `household_size`, against a budget of `DAILY_LIMITS` × `MAIN_MEAL_SHARE` (0.4, an assumption) per portion. `nutritionWarnings` checks plausibility on read, so nothing is stored; a recipe with warnings shows "Unverified", loses its low-cholesterol/low-sodium labels and sorts last. Those two labels always come from the numbers, never from the model. Changing servings rescales the values in the PATCH route; changing ingredients sets `nutrition_stale` until `POST /api/recipes/[id]/nutrition`
- **Grocery merge key is `shoppingName`** (brand-agnostic, "what you'd write on a paper list"); falls back to the ingredient name for recipes imported before Phase 8C. One-time backfill: `npm run backfill:shopping-names` (needs the service-role key in a git-ignored env file — see the script header)
- **Import pipeline** (`src/lib/import/`, Phase 9): deterministic extraction → one Claude call. Sites: schema.org Recipe JSON-LD, else page text. TikTok: public page `__UNIVERSAL_DATA_FOR_REHYDRATION__` caption + ASR WebVTT transcript (oEmbed stopped returning captions ~2026-10-19). YouTube: `ytInitialPlayerResponse` full description (no transcript: caption tracks need a proof-of-origin token from YouTube's bot check, which we don't defeat); a description too short for a recipe falls back to the same creator's TikTok via Brave Search. Pinterest: follow the pin's outbound link. Instagram: Brave Search cross-post lookup
- **Import input modes**: URL, or Paste Text with optional screenshots (≤5, downscaled client-side to 1568px, never stored)
- **Graceful degradation**: any `ImportFailure` (blocked, private, not found, no recipe) → 422 `{ reason, canPaste, sourceUrl }` → form switches to Paste Text with the link kept. Never bypass bot challenges; honest `Platemate/1.0` User-Agent, one fetch per pasted link, never retry under another identity
- **Drift check**: `npm run eval:import` (one live URL per source; `-- --parse` adds Claude, a few cents) — run when an import source misbehaves or before touching `src/lib/import/`
- **Unordered meal sets**: weekly planner uses sets (not day-assigned grids) — matches actual workflow
- **Servings per planned meal**: `meal_plan_recipes.servings_override` is a serving count, null when it matches the recipe. `ingredientMerge` and the weekly nutrition scale by it; the recipe page takes `?servings=` for display only
- **Weeks start Sunday**: grocery shopping + first cook is Sunday
- **Current week is server-owned**: pages compute it with `getWeekStart()` (America/New_York) and pass it down; client code never derives it from the device clock. Which week opens is decided in `src/lib/defaultWeek.ts`
- **Grocery sync** (Phase 11): check-offs go through the queue in `src/lib/grocerySync.ts` (retried, stored on the device); pending changes win over server data. `useGroceryRealtime` owns the change feed, the private `grocery-live:<listId>` broadcast channel and the catch-up reads
- **Grocery rows are keyed by `match_key`** (name + kind of unit) and regenerating is idempotent: `planRegenerate` (`src/lib/groceryRegenerate.ts`, pure) decides what to update, insert and delete; `syncRecipesIntoList` applies it. Never write a recipe's amount into a manual row's `quantity`: it goes in `recipe_quantity`/`recipe_unit`, and `formatItemAmount` shows the total
- **List out of date**: `grocery_lists.built_from` holds the recipes and servings the list was built from; `useListPlan` compares it with the plan on both pages
- **App shell**: `/grocery` on phones scrolls inside `.app-shell` with the tab bar docked below, not `position: fixed` (iOS leaves the viewport short after the keyboard closes)
- **Optimistic UI**: meal add/remove updates state immediately, reverts on API failure. In `WeeklyPlanner` results go through `settle`, which ignores them once another week is shown

## Conventions
- `@/*` path alias for `src/`
- snake_case in DB, camelCase in TypeScript (DAL handles conversion)
- Utility functions, not classes
- Tailwind v4 with `@theme inline` for custom colors

- **Recipe data is checked twice**: writes go through `validateRecipeCreate`/`validateRecipeUpdate` (reject what the user can fix, clean the rest); reads go through `cleanStoredRecipe`, since rows can be written around the API. Size limits rise to what a recipe already has, so old recipes stay editable
- **API errors**: `apiError(error, "Failed to ...")` logs the cause and answers with that message; never return `error.message` from the database. Routes that word their own errors call `authErrorResponse(error)` first: the redirects `getActiveHouseholdId` throws for pages become a 401 or a 409 `no_household` there, which `apiFetch` turns into household setup
- **Who is signed in**: `getUserId()` for the id (checked on the server, no network call); `getUser()` only for the email or name, or before changing who belongs to a household
- **Lists use `RecipeSummary`** (`listRecipeSummaries`, `getMealPlanWithSummaries`): a field a list needs goes in the type, `RECIPE_SUMMARY_COLUMNS` and `rowToRecipeSummary`
- **Keep the Supabase client out of code that every page loads**: import it inside the handler, as `useResumeRefresh` does
- **Recipe edits send `expectedUpdatedAt`**: the update only applies to that version, else 409 `changed`

## Key Files
- `src/lib/types.ts` — All domain types, nutrition thresholds
- `src/lib/models.ts` — The Claude model ids, in one place (a test fails if one is written anywhere else)
- `src/lib/aiQuota.ts` — Daily limits on Claude calls: every import and generation route calls `consumeAiQuota` first. Limits live in the `consume_ai_quota` RPC (migration 020), per user and for all users, over a rolling 24 h
- `src/lib/recipeParser.ts` — `ImportSource` (sections + images) → one Claude call → validated ParsedRecipe; single system prompt for every input. Structured pages send numbered ingredient lines and get `sourceIndex` back instead of `raw`. `importWarnings` go to the review screen and are never saved
- `src/lib/import/` — Source extraction (Phase 9): `platforms.ts` (client-safe source detection, tracking strip, URL/credit helpers), `failure.ts` (`ImportFailure`, `importErrorResult` for both routes, `[import]` log line — no imports, because the parser is reachable from client bundles), `fetchPage.ts` (SSRF-checked fetch per redirect hop, deadline, block detection; Node-only), `text.ts`, `jsonLd.ts` (Recipe + Pinterest SocialMediaPosting), `tiktok.ts`, `youtube.ts`, `index.ts` (`extractImportSource`, time budgets)
- `src/lib/import/duplicates.ts` — Flags a link the household already has (409 `duplicate`, `allowDuplicate` to go ahead); same-name matching is `sameRecipeName` in `recipeSearch.ts`
- `src/lib/imageInput.ts` — Server-side base64 image validation + limits shared by generation photos and import screenshots
- `src/components/ShopBar.tsx`, `src/hooks/useWakeLock.ts`, `src/hooks/useSettledChecks.ts` — Shop mode: bottom bar with quick add, screen kept on, when ticked items move to "Checked"
- `src/hooks/usePhotoAttachments.ts` + `src/components/AttachedPhotos.tsx` — Shared photo/screenshot picking (downscale, cap) and thumbnail strip
- `scripts/eval-import.ts` — `npm run eval:import`: live drift check per import source, with expected results. Runs daily in `.github/workflows/import-drift.yml`
- `src/lib/nutrition.ts` — Nutrient levels, weekly per-person model, servings scaling
- `src/lib/nutritionChecks.ts` — Plausibility warnings, nutrition-based dietary labels, heart-healthy sort order
- `src/lib/nutritionEstimate.ts` — Re-estimates one saved recipe's nutrition (one Claude call, counts as an import)
- `src/lib/recipes.ts` — Supabase CRUD (snake_case ↔ camelCase conversion)
- `src/lib/mealPlans.ts` — Meal plan DAL (CRUD, getWeekStart, joined recipe queries)
- `src/lib/recipeHistory.ts` — Recipe history DAL (idempotent logging, last-cooked dates, what was cooked in a week). Weekly logging uses the week's Sunday as the date, "Cooked today" the real one, so compare by week, not by exact date
- `src/lib/ratings.ts` + `src/lib/recipeRatings.ts` — Star ratings: client-safe rules (average, filter, sort) and the DAL. One rating per person; cards and filters use the household average. `recipe_history.rating` is unused
- `src/lib/grocerySections.ts` — Which section an item is in, the household's section order (stored in `households.grocery_categories`), and the grouping shared by the list and the Notes export
- `src/components/Menu.tsx`, `src/hooks/useDialog.ts` — Use these for any pop-up menu or modal: focus, Escape and arrow keys are handled there
- `src/lib/quantity.ts` — Serving limits, amount scaling and "1 1/2" formatting
- `src/lib/recommendations.ts` — Suggestion engine (recency scoring + cuisine variety penalty)
- `src/lib/ingredientMerge.ts` — Ingredient normalization, dedup, quantity merging (Phase 4); keys on `shoppingName` (Phase 8C)
- `src/lib/shoppingName.ts` — Shopping-name prompt rules + normalizer shared by the parser and the backfill script
- `src/lib/categoryMap.ts` — IngredientCategory → GroceryDisplayCategory mapping (Phase 4)
- `src/lib/groceryList.ts` — Grocery list DAL (update from the plan, save, CRUD) (Phase 4)
- `src/lib/groceryExport.ts` — Clipboard export formatter for Apple Notes (Phase 4)
- `src/lib/pinnedItems.ts` — Pinned grocery staples DAL (Phase 4)
- `src/lib/pantryItems.ts` — Pantry staples DAL: auto-exclude items you always have (Phase 4)
- `src/lib/recipeShares.ts` — Share links DAL: one active token per (recipe, sharer), public read via RPC, view/save counts (Phase 8D)
- `src/lib/recipeGeneration.ts` — Generation engine: prompt blocks (household constraints + cached library digest), structured-output schema, response validation (Phase 8E)
- `src/lib/recipeGenerations.ts` — Generation chats DAL (household-scoped; saved chats link to their recipe)
- `src/components/RecipeGenerator.tsx` — Chat UI: drafts strip, options/draft/library-match turns, photo attach with client-side downscale
- `scripts/eval-generate.ts` — `npm run eval:generate`: 3-turn live eval of the generation prompt (real API, a few cents)
- `src/lib/navigation.ts` — `safeInternalPath` for `next`/`from` links: parsed the way a browser would against a dummy origin. Every redirect target read from a URL goes through it
- `src/lib/supabase/` — Client (browser), server, middleware, auth helpers
- `src/components/RecipeDetail.tsx` — Recipe view/edit/delete (client component)
- `src/components/RecipeForm.tsx` — Recipe import flow (URL or text → parse → review → save)
- `src/lib/home.ts` + `src/components/ThisWeek.tsx` — Home page: this week's meals, shopping progress, next week
- `src/lib/recipeUsage.ts` + `src/lib/deleteWarning.ts` — What deleting a recipe also removes, and how the app says it
- `src/components/WeeklyPlanner.tsx` — Meal planner (week nav, picker with filters, suggestions, optimistic add/remove)
- `src/components/WeeklyNutritionSummary.tsx` — This week per person against the budget (full, and one line while picking meals)
- `supabase/migrations/` — DB schema (001 initial … 016 recipe shares, 017 share RPC jsonb fix, 018 recipe generations, 019 grocery live channel, 020 daily limits on Claude calls, 021 recipe ratings, 022 sharing and membership rules, 023 household size and stale nutrition, 024 grocery rows updated in place)

## Auth
- Self-service sign-up; users belong to households (multi-household since migration 009)
- Data isolation via RLS: every data table is scoped by `household_id IN (SELECT user_household_ids())`
- Joining a household goes through the `join_household_by_code` SECURITY DEFINER RPC (migration 014), leaving or removing through `remove_household_member` (022), which also changes the invite code. Admins can change roles directly; a trigger keeps at least one admin
- Password reset: the email links to `/reset-password#token_hash=…`. The token works in any browser (the link opens outside the installed app), stays out of server logs, and is used only on saving, so a mail scanner opening the link doesn't spend it
- Policies on `household_members` must not query that table directly (Postgres rejects it as infinite recursion): use `user_household_ids()` or `user_admin_household_ids()`
- A share link must belong to the household that owns the recipe (RLS and both share RPCs check it); users can only change its `revoked_at`
- Middleware redirects unauthenticated page requests to `/login?next=<path>`; API requests get 401 JSON. `/reset-password` is public, and so is `/r/<token>` (shared recipes): the page reads through the anon-callable `get_shared_recipe` RPC (migration 016); saving a copy goes through the authenticated `/api/share/[token]/save`

## Phases
1. **Foundation** — Scaffolding, auth, navigation, DB schema ✅
2. **Recipe Management** — Import, parse, CRUD, library UI ✅
3. **Meal Planning** — Weekly planner, smart suggestions, nutrition summary, history tracking ✅
4. **Grocery List** — Dedup, store tagging, real-time shared list, Edit/Shop modes, pantry staples ✅
5. **Polish & Growth** — multi-household support, sign-up + onboarding ✅. Ratings: Phase 11. The USDA nutrition and smart-merge (5B) designs were not built; superseded, see `PRD.md`
6. **Security & Reliability Audit** (2026-07) ✅
7. **Import & Grocery Merge Reliability** (2026-07) ✅
8. **Mobile QoL + Share/Search/Staples/Generation** — see `tasks/phase8_qol_and_features.md` ✅
9. **Recipe Import Pipeline + Screenshot Import** — see `tasks/phase9_recipe_import.md` ✅
10. **Audit 2026-11** — in progress, see `tasks/todo.md`
11. **In-Store Reliability, Planned Week, Ratings** — see `tasks/phase11_in_store_and_ratings.md`

## Commands
```bash
npm run dev         # Start dev server
npm test            # Unit + component tests (Vitest)
npm run lint        # ESLint
npx tsc --noEmit    # Type check
npm run build       # Production build

npm run eval:import            # Live import check, one link per source (-- --parse adds Claude, a few cents)
npm run eval:generate          # Live 3-turn eval of recipe generation (a few cents)
npm run backfill:shopping-names  # One-time data backfill (-- --dry-run first)
```

CI (`.github/workflows/ci.yml`) runs lint, types, tests and build on every PR and on `main`, plus a separate `audit` job for known vulnerabilities. Node 24, matching Vercel (`.nvmrc`).

## Deployment
- **Vercel**: https://platemate-psi.vercel.app
- Auto-deploys on push to main via GitHub integration
- Content-Security-Policy (`src/lib/csp.ts`, set in `src/middleware.ts`): **a new outside script, image, font or connection must be added there**. Scripts need the one-time code Next puts on them, so every page renders per request (`connection()` in the root layout). Report-only for now; browsers post what they would block to `/api/csp-report`, see the runbook
- [docs/RUNBOOK.md](docs/RUNBOOK.md): shipping migrations, backups (private repo `mitchbloch/platemate-backups`), rebuilding the database, the daily health check
- Env vars set in Vercel dashboard (Supabase URL, anon key, Anthropic API key)

## Environment Variables
```
NEXT_PUBLIC_SUPABASE_URL=https://qsqehytthikcmiudbubs.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<set in .env.local + Vercel>
ANTHROPIC_API_KEY=<set in .env.local + Vercel>
BRAVE_SEARCH_API_KEY=<optional, set in .env.local + Vercel>
HEALTH_CHECK_KEY=<Vercel only; the daily check in platemate-backups sends it>

# Scripts only, never in Vercel
SUPABASE_SERVICE_ROLE_KEY=<backfill script only, in .env.backfill.local>
EVAL_MODEL, EVAL_EFFORT=<optional overrides for eval:generate>
```
Vercel previews have no env vars, so signed-in pages can't be tested there.
Supabase project ID: `qsqehytthikcmiudbubs`
