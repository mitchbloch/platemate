/**
 * Live drift check for recipe import: one real link per source, through the
 * same extraction code and time budget production uses — no web layer, no
 * auth. Platforms change without notice (TikTok's oEmbed lost captions
 * ~2026-10-19); this catches the next change before a user does.
 *
 *   npm run eval:import              extraction only (free, ~15s)
 *   npm run eval:import -- --parse   + the Claude call per source (a few cents)
 *   ... --parse --compare            + structured pages a second time, with Claude
 *                                    copying each ingredient line, to compare times
 *
 * The first form runs daily in .github/workflows/import-drift.yml.
 * Exits 1 if any source doesn't behave as expected. Needs ANTHROPIC_API_KEY
 * in .env.local for --parse; BRAVE_SEARCH_API_KEY (optional) enables the
 * Instagram cross-post lookup. Runs from this machine: Vercel's datacenter
 * IPs may see more blocks — verify on a preview deployment too.
 */
import { EXTRACT_BUDGET_MS, IMPORT_BUDGET_MS, extractImportSource, type ImportSource, type SectionLabel } from "../src/lib/import";
import { createDeadline, subDeadline } from "../src/lib/import/fetchPage";
import { ImportFailure, type ImportFailureReason } from "../src/lib/import/failure";
import { parseRecipe, type ImportedRecipe } from "../src/lib/recipeParser";
import { loadEnvFile } from "./loadEnv";

loadEnvFile(".env.local");

type Outcome = "ok" | ImportFailureReason;

interface Case {
  label: string;
  url: string;
  /** Acceptable extraction outcomes */
  expect: Outcome[];
  /** Section labels a successful extraction must include */
  sections?: SectionLabel[];
  /** Acceptable outcomes of the Claude call (with --parse), default ["ok"] */
  parse?: Outcome[];
  /** What a successful import must contain */
  golden?: Golden;
}

interface Golden {
  /** In the title with --parse, else anywhere in the extracted text */
  title: string;
  /** Structured pages: ingredient lines. With --parse: ingredients. */
  minIngredients: number;
  /** mg per serving, broad: an estimate off by a serving count falls outside */
  cholesterol?: [min: number, max: number];
}

const MIN_CAPTION = 50;

const hasBrave = Boolean(process.env.BRAVE_SEARCH_API_KEY);
/** These sites refuse GitHub's servers (seen 2026-12-29) but not a home
 *  connection, so only a local run can tell whether they changed */
const okUnlessCI: Outcome[] = process.env.CI ? ["ok", "blocked"] : ["ok"];

const CASES: Case[] = [
  { label: "TikTok short link (user report)", url: "https://www.tiktok.com/t/ZPLPoL8uG/", expect: ["ok"], sections: ["CAPTION", "TRANSCRIPT"], golden: { title: "kebab", minIngredients: 10 } },
  { label: "TikTok, steps only spoken", url: "https://www.tiktok.com/@wantmorerecipes/video/7582982195417976082", expect: ["ok"], sections: ["CAPTION", "TRANSCRIPT"] },
  { label: "YouTube Short", url: "https://youtube.com/shorts/8j5Z9IHEAj8", expect: okUnlessCI, sections: ["CAPTION"], golden: { title: "chicken", minIngredients: 6 } },
  { label: "youtu.be", url: "https://youtu.be/8j5Z9IHEAj8", expect: okUnlessCI, sections: ["CAPTION"] },
  // Empty description: only the search for the creator's TikTok finds the recipe
  { label: "YouTube Short without text", url: "https://www.youtube.com/shorts/HXp5zCIhdU0", expect: process.env.CI ? ["blocked", "no_recipe"] : hasBrave ? ["ok"] : ["no_recipe"], sections: ["CAPTION"], golden: { title: "burger taco", minIngredients: 6 } },
  { label: "NYT Cooking", url: "https://cooking.nytimes.com/recipes/1017256-french-onion-soup", expect: ["ok"], sections: ["STRUCTURED DATA"], golden: { title: "French Onion Soup", minIngredients: 8, cholesterol: [35, 75] } },
  { label: "BBC Good Food", url: "https://www.bbcgoodfood.com/recipes/easy-chocolate-cake", expect: ["ok"], sections: ["STRUCTURED DATA"], golden: { title: "chocolate cake", minIngredients: 12, cholesterol: [30, 160] } },
  { label: "Minimalist Baker (WPRM)", url: "https://minimalistbaker.com/1-pot-butternut-squash-quinoa-chili/", expect: ["ok"], sections: ["STRUCTURED DATA"], golden: { title: "Quinoa Chili", minIngredients: 16, cholesterol: [0, 10] } },
  { label: "Stealth Health paid post", url: "https://stealthhealthlife.substack.com/p/high-protein-chicken-tikka-masala", expect: okUnlessCI, sections: ["PAGE TEXT"], parse: ["no_recipe"] },
  // The hop is what's tested; this pin links to a 100-recipe roundup, which
  // correctly parses as no single recipe. That page was gone by 2026-12-29,
  // and Pinterest leaves the link out for some visitors
  { label: "Pinterest pin → its site", url: "https://www.pinterest.com/pin/115334440443527182/", expect: ["ok", "blocked", "not_found", "no_recipe"], parse: ["ok", "no_recipe"] },
  { label: "Instagram reel", url: "https://www.instagram.com/reel/DCt9t_QSvOc/", expect: hasBrave ? ["ok", "blocked"] : ["blocked"] },
  // Cloudflare challenged these when we posed as Chrome; the honest UA passes
  { label: "Budget Bytes (Cloudflare)", url: "https://www.budgetbytes.com/baked-chicken-drumsticks/", expect: ["ok"], sections: ["STRUCTURED DATA"], golden: { title: "Chicken Drumsticks", minIngredients: 7, cholesterol: [50, 250] } },
  { label: "Half Baked Harvest (Cloudflare)", url: "https://www.halfbakedharvest.com/buffalo-chicken-tostada-stacks/", expect: ["ok"], sections: ["STRUCTURED DATA"], golden: { title: "Tostada", minIngredients: 14, cholesterol: [50, 350] } },
  // Challenged again on 2026-12-29; we don't work around that
  { label: "Cookie and Kate (Cloudflare)", url: "https://cookieandkate.com/best-lentil-soup-recipe/", expect: ["ok", "blocked"], sections: ["STRUCTURED DATA"] },
  { label: "Publisher block (402)", url: "https://www.allrecipes.com/recipe/16354/easy-meatloaf/", expect: ["blocked"] },
  { label: "Missing page", url: "https://www.budgetbytes.com/this-recipe-does-not-exist-platemate-eval/", expect: ["not_found"] },
];

const withParse = process.argv.includes("--parse");
const withCompare = process.argv.includes("--compare");
if (withParse && !process.env.ANTHROPIC_API_KEY) {
  console.error("--parse needs ANTHROPIC_API_KEY in .env.local");
  process.exit(1);
}

// Like production: a few imports at a time, not every Claude call at once
const CONCURRENCY = 3;

/** An ImportFailure's reason; any other error is reported, not thrown */
const outcomeOf = (err: unknown): string =>
  err instanceof ImportFailure ? err.reason : `error: ${err instanceof Error ? err.message : String(err)}`;

function extractionProblems(source: ImportSource, golden: Golden): string[] {
  const text = source.sections.map((s) => s.text).join("\n").toLowerCase();
  return [
    ...(text.includes(golden.title.toLowerCase()) ? [] : [`text doesn't mention "${golden.title}"`]),
    ...(source.ingredientLines && source.ingredientLines.length < golden.minIngredients
      ? [`${source.ingredientLines.length} ingredient lines, expected at least ${golden.minIngredients}`]
      : []),
  ];
}

function parseProblems(recipe: ImportedRecipe, { title, minIngredients, cholesterol }: Golden): string[] {
  const mg = recipe.nutrition.cholesterol;
  return [
    ...(recipe.title.toLowerCase().includes(title.toLowerCase()) ? [] : [`title "${recipe.title}" doesn't contain "${title}"`]),
    ...(recipe.ingredients.length >= minIngredients ? [] : [`${recipe.ingredients.length} ingredients, expected at least ${minIngredients}`]),
    ...(cholesterol && (mg < cholesterol[0] || mg > cholesterol[1]) ? [`cholesterol ${mg}mg, expected ${cholesterol.join("–")}`] : []),
  ];
}

/** The same page the way it was read before ingredient lines were numbered */
async function timeCopying(source: ImportSource): Promise<string> {
  const started = Date.now();
  try {
    const recipe = await parseRecipe({ ...source, ingredientLines: undefined }, createDeadline(IMPORT_BUDGET_MS));
    return `${Date.now() - started}ms · ${recipe.ingredients.length} ingredients`;
  } catch (err) {
    return `${Date.now() - started}ms · ${outcomeOf(err)}`;
  }
}

async function run(c: Case): Promise<boolean> {
  const t0 = Date.now();
  const deadline = createDeadline(IMPORT_BUDGET_MS);
  const problems: string[] = [];
  let line = "";

  try {
    const source = await extractImportSource(c.url, subDeadline(deadline, EXTRACT_BUDGET_MS));
    const labels = source.sections.map((s) => s.label);
    const missing = (c.sections ?? []).filter((l) => !labels.includes(l));
    if (!c.expect.includes("ok")) problems.push(`expected ${c.expect.join("|")}, got ok`);
    if (missing.length) problems.push(`missing ${missing.join(", ")}`);
    const thinCaption = source.sections.some((s) => s.label === "CAPTION" && s.text.length < MIN_CAPTION);
    if (thinCaption) problems.push(`caption under ${MIN_CAPTION} characters`);
    if (c.golden) problems.push(...extractionProblems(source, c.golden));
    line = `ok ${source.sections.map((s) => `${s.label}=${s.text.length}`).join(" ")} · ${source.sourceName ?? "(no name)"}`;

    if (withParse) {
      const want = c.parse ?? ["ok"];
      try {
        const parseStart = Date.now();
        const recipe = await parseRecipe(source, deadline);
        const parseMs = Date.now() - parseStart;
        if (c.golden) problems.push(...parseProblems(recipe, c.golden));
        if (!want.includes("ok")) problems.push(`parse expected ${want.join("|")}, got a recipe`);
        line += `\n      → "${recipe.title}" · ${recipe.ingredients.length} ingredients · ${recipe.instructions.length} steps · chol ${recipe.nutrition.cholesterol}mg · ${recipe.sourceName} · ${parseMs}ms`;
        for (const warning of recipe.importWarnings) line += `\n        ! ${warning}`;
        if (withCompare && source.ingredientLines) line += `\n        copying each line: ${await timeCopying(source)}`;
      } catch (err) {
        const got = outcomeOf(err);
        if (!(want as string[]).includes(got)) problems.push(`parse expected ${want.join("|")}, got ${got}`);
        line += `\n      → ${got}`;
      }
    }
  } catch (err) {
    const got = outcomeOf(err);
    if (!(c.expect as string[]).includes(got)) problems.push(`expected ${c.expect.join("|")}, got ${got}`);
    line = `${got} (${err instanceof ImportFailure ? err.detail : ""})`;
  }

  const pass = problems.length === 0;
  console.log(`${pass ? "PASS" : "FAIL"}  ${c.label.padEnd(32)} ${String(Date.now() - t0).padStart(6)}ms  ${line}`);
  if (!pass) console.log(`      ✗ ${problems.join("; ")}`);
  return pass;
}

async function main() {
  console.log(`Import drift check — ${new Date().toISOString()}${withParse ? " (with Claude)" : ""}${hasBrave ? "" : " (no Brave key: Instagram expects blocked)"}\n`);
  const results: boolean[] = [];
  const queue = [...CASES];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) results.push(await run(c));
    }),
  );
  const failed = results.filter((ok) => !ok).length;
  console.log(`\n${CASES.length - failed}/${CASES.length} sources behaving as expected`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
