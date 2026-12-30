# Platemate — Product Requirements Document

## Problem
Every weekend, a couple plans 2-4 dinners + 1 slow cooker lunch prep, then grocery shops (primarily Trader Joe's). This is fully manual: searching NYT Cooking, TikTok, Instagram, Stealth Health for recipes, then building a grocery list by hand. One partner has high cholesterol, making nutritional awareness (especially cholesterol and saturated fat) a hard requirement.

## Solution
Platemate automates this workflow: curated recipe DB → AI-powered recipe import → health-aware weekly suggestions → store-grouped grocery list.

## Core Workflow
1. **Import** — Paste a recipe URL (site, TikTok, YouTube, Pinterest, Instagram), freeform text, or screenshots → AI extracts structured recipe + estimates nutrition
2. **Review** — Edit extracted fields, see cholesterol/sat fat flags, save to library
3. **Plan** — Get AI suggestions for the week → pick 3-4 dinners + slow cooker → assign days
4. **Shop** — Auto-generated grocery list grouped by store (TJ's default), checkable, shared

## Users
A handful of households the owner knows. Anyone can sign up, then create a household or join one with an invite code. Members of a household share its recipes, plans and grocery lists; households can't see each other's data. Anyone can leave a household from Settings, except its only admin while others remain. Someone in more than one can switch between them there.

## Health Requirements
This is decision support, not medical advice. Every number is an estimate.
- **Where numbers come from**: the recipe site's own per-serving values when it publishes them, otherwise Claude's estimate from the ingredients (~15% accuracy is fine).
- **Per recipe**: cholesterol, saturated fat and sodium per serving are marked Moderate or High in words, not only in color.
- **Per week**: the same three nutrients, per person. Each planned recipe counts all its servings, divided by the number of people eating (a household setting, 2 by default). So "weekly" means "from the meals planned this week", assuming the household eats every serving.
- **Compared with**: a budget for those meals, not a whole week of eating. One planned portion gets 40% of a daily limit (300 mg cholesterol, 13 g saturated fat, 2,300 mg sodium). Over the budget is "Over", from 85% of it is "Close". The 40% is an assumption, applied to every planned meal.
- **Doubtful numbers**: values that contradict each other or the ingredients (0 mg cholesterol in a cheese dish) are marked "Unverified", never earn a "Low cholesterol" or "Low sodium" label, and sort after verified recipes.
- **Edits**: changing servings rescales the per-serving values. Changing ingredients marks them out of date until re-estimated.

## Non-Goals (Phase 1-3)
- PWA / offline support (Phase 5)

## Phase 4: Grocery List — Design Decisions
- **Generation**: Auto-dedup + quantity merge from meal plan ingredients using TypeScript heuristics (not Claude API). Explicit "Generate List" button, not auto-generated on page load.
- **Updating the list**: generating again updates the list in place.
  - Kept on recipe items: ticks, "have this already", store, section, name and order. Removed: items no recipe needs any more. Added: new ones, unticked.
  - Amounts of recipe items follow the plan, so an amount changed by hand is replaced. If the amount of a ticked item changes, the app says so.
  - Items people added, and weekly staples, keep their own amount, tick and "skip this week". What recipes need is added on top ("Eggs 12" + 3 = 15) and goes away with the recipe. When the units can't be added ("1 bag" and "200 g"), the recipe gets its own row.
  - An empty plan can be applied too: it removes the recipe items.
- **When the plan has changed**: the list remembers the recipes and servings it was built from. If the plan differs, the Grocery page offers "Update list" and the Plan page "Update grocery list", on both phones, until it is updated. While shopping, updating asks first.
- **What counts as the same item**: fresh, dried, ground (ginger, turmeric, fennel, mustard), roasted, toasted and (un)sweetened are different products and stay apart. An unmeasured amount next to a measured one shows as "1 tsp + some". Amounts show as kitchen fractions.
- **Categories**: 5 display categories — Protein (meat + seafood), Produce, Dairy, Snacks (manual-add only), Other (grains, canned, spices, condiments, etc.). Mapped from 11 `IngredientCategory` values.
- **Store tagging**: TJ's default, tag exceptions only — Target (preferred), HMart, Whole Foods.
- **Pinned items**: Staples (bananas, milk, yogurt) auto-added every week. Separate DB table from grocery list items.
- **Frequent suggestions**: Items appearing 3+ weeks get suggested for pinning.
- **Export**: Clipboard copy formatted for Apple Notes (checkbox format, grouped by category then store). Evaluated Apple Shortcuts URL scheme and Web Share API — clipboard has best friction-to-setup ratio for once-a-week use.
- **In-store UX**: Couple currently uses shared iCloud Note. Platemate generates the smart list, they paste into Notes. Transition path: PWA with real-time shared checking (Phase 5 for installability).
- **Real-time**: Supabase realtime subscriptions for shared item checking between both users.
- **Edit/Shop modes**: Two distinct modes — Edit (Sunday planning: dismiss items, change stores, add/remove) and Shop (in-store: checkboxes, copy to Notes). Solves checkbox ambiguity.
- **Shop mode in the store**:
  - The screen stays on while the list is open, where the phone allows it (installed iPhone apps need iOS 18.4).
  - A ticked item moves into a collapsed "Checked (n)" at the end of its section, 1.5 seconds after the last tick, so rows never shift under a finger that is still tapping. Opening "Checked" and unticking brings it back the same way.
  - Rows show the name and amount only: anything not from Trader Joe's is under its store's heading.
  - A bar stays above the tab bar: add an item by name (goes to Other, Trader Joe's), progress ("12 of 30"), Copy to Notes, Back to Edit. Adding needs a connection; if it fails, the name stays in the field.
- **Pantry staples**: Persistent auto-exclude list for items always at home (salt, olive oil). Auto-dismissed on generation, restorable per-week when you run out. Applied when an item first appears on a list; a later restore or per-week dismiss is kept.

## Phase 5: USDA Nutrition — Design Decisions
**Not built. Superseded by the 2026-11 audit plan.**

- **Source of truth**: USDA FoodData Central per-ingredient nutrition replaces Claude as the primary source. Claude continues to handle recipe extraction.
- **Matching strategy**: Claude (Haiku) maps each recipe ingredient to a curated canonical list of ~500–1000 ingredients pinned to specific USDA fdcIds. Avoids text-search ambiguity (cooked vs raw, fresh vs canned, "butter" vs "peanut butter") and encodes platemate defaults (e.g., "rice" → long-grain white, raw).
- **Hybrid fallback**: Per-ingredient. USDA where the canonical list matches; Claude (Sonnet) estimates only the contribution of ingredients that don't match. Preserves USDA accuracy for the matched portion.
- **Trigger**: New recipes get USDA at import. Existing recipes get a "Recompute Nutrition" button on RecipeDetail with explanatory copy + before/after diff + Revert button (legacy nutrition preserved in `nutrition_legacy` column).
- **Trust signal**: "USDA-verified" badge **only** when 100% of ingredients matched. Mixed recipes get no badge but expose match rate ("9 of 10 ingredients USDA-sourced") via tooltip — positive-only primary signaling.
- **Caching**: `ingredient_nutrition_cache` keyed by normalized name + unit basis with a 90-day TTL. Bounds staleness from USDA's periodic Foundation updates without manual refresh.
- **Canonical list audit**: Quarterly script pings each pinned fdcId for 404s and material name changes. SR Legacy fdcIds are frozen (2018 snapshot); Foundation drift is slow but real.
- **Unit conversion**: Volume → mass via density table (per-ingredient density on canonical entries when available). Count units ("1 large onion") via typical-weight table for ~30 common produce. "To taste" / "pinch" / unconvertible → unmatched (Claude estimates).
- **Sodium caveat**: USDA improves accuracy for quantified ingredients but does not solve un-quantified seasoning ("salt to taste"). Sodium remains the least precise nutrient regardless of strategy. Honest framing for the cholesterol-management use case.
- **Cost posture**: API cost increase is small (pennies/month at two-user scale). Prompt caching on the canonical list and Haiku for matching keep per-import cost in check; embedding pre-filter is a future optimization.

## Phase 5B: Smart Grocery Merge — Design Decisions
**Not built. Superseded by the 2026-11 audit plan.**

- **Foundation**: Builds on Phase 5's `canonical_ingredients` table by adding `shopping_group` and `shopping_category` fields. Two canonical entries with the same `shopping_group` merge for grocery purposes (e.g., "rice, white, raw" and "rice, white, cooked" share `shopping_group="rice (white)"` even though their nutrition entries are distinct).
- **Two identities**: Nutrition identity (per fdcId, fine-grained) and shopping identity (per shopping_group, coarse-grained) live in the same table but serve different purposes. Honest separation: cooked vs raw matters for nutrition, doesn't for shopping.
- **Pipeline**: Existing rule-based merger (`ingredientMerge.ts`, 57 tests) stays as Pass 1, unchanged. Pass 2 reconciles against the canonical list. Pass 3 is a single Haiku call for residuals (items rules and canonical lookup didn't cover) plus category cleanup for items currently in "Other".
- **Aggression**: Conservative. Merge only clearly-same shopping items. "Whole milk" + "2% milk" stay separate. "Canned tomatoes" + "fresh tomatoes" stay separate.
- **Determinism**: New `grocery_merge_decisions` table caches every pair decision (merge or separate). Same pair → same answer forever. Kills LLM non-determinism in steady state.
- **Trigger**: At grocery list generation, blocking. Adds ~2–3s; cache amortizes after 4–6 weeks of use.
- **UI**: Invisible improvement in v1, no new badge or trust signal. Edit-mode unchanged so users can manually override any merge.
- **Cost**: Single Haiku call per generation, mostly cache hits. ~$0.01–0.02 per generation max.

## Phase 8: Mobile QoL + Share, Search, Staples, Generation — Design Decisions
Full spec and root-cause table: `tasks/phase8_qol_and_features.md`.
- **Data path**: Server pages must go through the DAL converters (`getRecipe`, `listRecipeSummaries`); raw rows never reach components. Lists (Recipes, Plan, Home) get a `RecipeSummary`, without steps and amounts; only the recipe page and server code that needs them load whole recipes. This was the root cause of "edits don't save".
- **Editing model**: Ingredients are edited as structured fields (qty, unit, name, category, prep); `raw` is derived, never the source of truth. One `RecipeEditor` serves import review, detail edit, and generation.
- **Mobile responsiveness**: Local JWT verification in middleware (project uses ES256 signing keys), per-request caching of the household lookup, loading skeletons on every route, instant pending state on the tab bar, 44px targets on repeated-tap controls, resume-from-background refresh after 5 minutes.
- **Number inputs**: A shared `NumberField` keeps text while typing and commits a clamped number on blur — no coerce-on-keystroke anywhere.
- **Grocery merge**: Brand-agnostic `shoppingName` is produced by Claude at import time inside the existing extraction call and is the merge key. Rule: drop brand/marketing/size words and milk/yogurt fat level unless essential; keep form, cut, type. Supersedes the Phase 5B canonical-list design (never built).
- **Search**: Client-side over the loaded library (title, cuisine, tags, meal type, ingredient names); URL-backed on the Recipes page.
- **Weekly staples**: Editable in place; edits propagate to this week's unchecked copy so the change is visible immediately.
- **Share**: Public read-only recipe page per share token (full recipe visible, OG preview), "Save to Platemate" behind sign-in, independent copy into the recipient's household. `recipe_shares` keeps one active link per recipe per sharer with view/save counts and revocation.
- **Generation**: Household-scoped chat with Sonnet 5.5; each turn returns either up to three options or a full draft with nutrition; photos downscaled client-side and not persisted; library matches offer View and Add to plan; household dietary and nutrient priorities shape every draft. Conversations persist server-side until saved (linked to the recipe) or discarded (deleted). Each user can send 100 messages a day.

## Phase 9: Recipe Import Pipeline — Design Decisions
Full spec, audit evidence and root-cause table: `tasks/phase9_recipe_import.md`.
- **Layered extraction, one Claude call**: deterministic extraction first (schema.org Recipe JSON-LD on sites; caption + auto-transcript on TikTok/YouTube; Pinterest follows the pin to its source), then a single Claude call normalizes it (shopping names, categories, nutrition fill-in). Site-provided nutrition is used as given.
- **Transcripts always included** for TikTok so spoken-only recipes import; best-effort with a short timeout. YouTube sends its full description only — its transcripts sit behind a bot check we don't defeat. When the description has no recipe, the same creator's TikTok is used if it clearly matches.
- **Respect blocks**: sites that refuse automated access (Cloudflare challenges, publisher blocks) and private posts get a clear message and drop the user into Paste Text with the link kept — never bypassed. Requests identify honestly as Platemate, make exactly one fetch per pasted link, and never retry under another identity.
- **Screenshot import**: up to 5 screenshots/photos (caption, recipe card, cookbook page) in Paste Text mode, read in the same single call, downscaled in the browser, never stored. This is also the fallback for Instagram and blocked sites.
- **No invented recipes**: when the source has no recipe ("recipe in bio"), import says so instead of guessing.
- **Daily limits**: 40 imports per user, and 300 imports and generated answers across all users, over a rolling 24 hours. Attempts count even if they fail, because each one can cost money. Changing a limit takes a migration.
- **Duplicates are flagged, not blocked**: a link already in the library stops before the AI call, and a matching name is noted on the review screen. Either way the user can still add it.
- **Say what is uncertain**: the review screen lists what to check: ingredient lines that weren't imported, servings the source doesn't state, missing steps, a very short source.
- **A failed import has a next step**: slow, too long and refused imports say so and move to Paste Text with the link kept.
- **Drift check**: `npm run eval:import` runs one real link per source and compares it with what is expected. It also runs every day on GitHub, which emails the owner when a source changes.

## Phase 11: In-Store Reliability, Planned Week, Ratings — Design Decisions
Full spec and root causes: `tasks/phase11_in_store_and_ratings.md`.
- **Never lose a check**: check-offs are queued on the device, retried until saved, and win over incoming data until then. If both people change the same item, the last save wins. Opening the app with no connection is unsupported; an already-open list keeps working.
- **Phone to phone**: a check is broadcast to the partner's phone at the moment of the tap; the database write follows and stays the source of truth. The app re-reads the list after every reconnect and every 10 seconds while shopping, so a dropped connection cannot leave the two phones disagreeing.
- **App shell in the store**: on phones the grocery list scrolls between the header and the tab bar; the bar never overlays the list.
- **Which week opens**: a week picked by hand (remembered for 12 hours on that device), else next week once this week's shop is completed or next week has a meal planned, else this week. The server decides what "this week" is.
- **Servings per planned meal**: a planned recipe can make more or fewer servings that week (Double, or one at a time) without changing the saved recipe. Grocery amounts and weekly nutrition follow. Changing it after the list was made offers to update the list (Phase 4). The recipe page scales ingredient amounts the same way; the text of the steps, cooking times and pan sizes are not scaled, and the page says so.
- **Ratings**: 1-5 stars per person; the household average drives the stars, filter and sort when picking meals. Rating a recipe 1 or 2 stars offers to delete it, in a line under the stars rather than a pop-up. It opens the usual delete warning, and names a partner who rated it higher.

## Home, Planning and Recipe Safety — Design Decisions
- **Home shows this week**: the calendar week's meals, how far the shopping is ("12 of 30 checked"), and whether the list still has to be made or updated. Once this week's shop is completed it also says what is planned for next week. A household without recipes sees three first steps: import a recipe, plan the week, make the grocery list.
- **A week that can't be loaded says so**, with Retry. It never looks like an empty week.
- **Adding a meal shows at once** and is taken back, with a message, if it can't be saved. A failed removal puts the meal back where it was. A result that arrives after moving to another week never changes the week on screen.
- **Two people editing one recipe**: saving over a version you haven't seen is stopped. Your edits stay on screen, and you choose: see theirs, or save yours anyway.
- **Sections in store order**: a household puts its grocery sections in the order it walks the store, from the grocery list or Settings. The list, Shop mode and the Notes export follow. The sections themselves are fixed (Protein, Produce, Dairy, Pantry, Frozen, Other); only admins can change the order, like other household settings.
- **Readable for everyone**: text has a contrast of at least 4.5:1, the page can be zoomed, pop-ups and menus work from a keyboard, and the phone's "reduce motion" setting is followed.
- **Cook mode**: the recipe page with only what you need at the stove, in larger type. The screen stays on, and ingredients and steps can be ticked off. Ticks last until you leave the page and aren't shared with a partner.
- **Cooked today** records the date, for suggestions and for Plan's weekly question. That question ("Did you cook these?") covers only the meals with nothing recorded during that week.
- **Add to plan from a recipe** uses the week Plan opens on, and the button names it.
- **Deleting a recipe says what goes with it**: planned weeks, cook history, ratings and the shared link.
- **Signed in without a household**: requests answer 409 with `reason: "no_household"`, and the app opens household setup.

## Success Metrics
- Can import a recipe from any major cooking site in <10 seconds
- Imports are complete: every ingredient and step the source lists (structured data preferred over page text)
- TikTok and YouTube links auto-import (TikTok including recipes that are only spoken); Instagram and blocked sites fall back to paste or screenshots with a clear reason
- Nutrition flags correctly identify high-cholesterol recipes
- Weekly planning takes <5 minutes (vs 30+ manual)
- Grocery list generation from meal plan in <2 seconds
- Clipboard export matches existing Apple Notes format (paste-ready)
- Grocery list is usable in-store on mobile
- A check-off appears on the partner's phone within about a second on a normal connection
