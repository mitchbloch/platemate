/** Synthetic pages modeled on real page shapes captured 2026-11-01 during
 *  the Phase 9 audit (tasks/phase9_recipe_import.md). They reproduce the
 *  structure extraction depends on, not the sites' content. */
import { vi } from "vitest";

type Route = (init: RequestInit) => Response | Promise<Response>;

/** Stub global fetch with a URL → response table; records every call */
export function stubFetch(routes: Record<string, Route>) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: URL | string, init: RequestInit = {}) => {
    const url = input.toString();
    calls.push(url);
    const route = routes[url];
    if (!route) throw new TypeError(`fetch failed: no route for ${url}`);
    return route(init);
  });
  return calls;
}

export const htmlResponse = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
export const textResponse = (body: string, contentType = "text/plain") =>
  new Response(body, { status: 200, headers: { "content-type": contentType } });
export const jsonResponse = (data: unknown) =>
  new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
export const redirectResponse = (location: string) => new Response(null, { status: 301, headers: { location } });
/** Never resolves until aborted — simulates a hung endpoint */
export const hangingResponse: Route = (init) =>
  new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));

// ── Recipe site (WP Recipe Maker / Yoast @graph shape) ──

export const siteRecipePage = (opts: { filler?: number; description?: string } = {}) => `<!doctype html><html><head>
<title>Lentil Soup | Example Kitchen</title>
<meta property="og:site_name" content="Example Kitchen">
<meta property="og:image" content="/og/lentil.jpg">
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebPage", name: "Lentil Soup" },
    {
      "@type": "Recipe",
      name: "Lentil Soup",
      description: opts.description,
      image: ["https://cdn.example.com/lentil-1x1.jpg"],
      recipeYield: ["4", "4 servings"],
      totalTime: "PT45M",
      recipeIngredient: ["1 cup brown lentils", "4 cups vegetable stock", "Fresh parsley, to serve"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Simmer everything 30 minutes." }],
      nutrition: { "@type": "NutritionInformation", calories: "260 kcal", cholesterolContent: "0 mg" },
    },
  ],
})}</script></head><body>${"<p>Long personal story about soup. </p>".repeat(opts.filler ?? 10)}
<div class="wprm-recipe"><h2>Lentil Soup</h2><ul><li>1 cup brown lentils</li></ul></div></body></html>`;

// Substack post: no JSON-LD Recipe, the recipe is in the body text
export const blogPostPage = `<!doctype html><html><head><title>High Protein Chili</title>
<meta property="og:site_name" content="Stealth Health Life"></head><body>
<header>Subscribe</header><div class="available-content"><h1>High Protein Chili</h1>
<p>${"This chili packs 50g of protein per bowl. ".repeat(6)}</p>
<h3>Ingredients</h3><ul><li>1 lb 93% lean ground turkey</li><li>1 can kidney beans</li></ul>
<h3>Instructions</h3><ol><li>Brown the turkey.</li><li>Add beans and simmer 20 minutes.</li></ol></div></body></html>`;

// ── TikTok video page (`__UNIVERSAL_DATA_FOR_REHYDRATION__` shape) ──

export const TIKTOK_VTT_URL = "https://v16m-webapp.tiktokcdn-us.com/abc/subtitle.vtt?expire=1793722032";

export function tiktokPage(opts: {
  /** null leaves it out */
  statusCode?: number | null;
  statusMsg?: string;
  desc?: string;
  subtitles?: { Url: string; Source: string; LanguageCodeName: string; Format?: string }[];
  imagePost?: boolean;
  privateItem?: boolean;
  omitScope?: boolean;
} = {}): string {
  const item = {
    id: "7641621946563661078",
    desc: opts.desc ?? "High Protein Sheetpan Chicken Kebabs! 🔥 Chicken Kebabs - 1kg lean ground chicken - 2 tsp paprika };{ Oven Bake: 190°C | 20-25 minutes. Blitz the vegetables, mix with the chicken and spices, press flat on a tray, bake, then slice and serve in wraps with garlic sauce",
    textLanguage: "en",
    privateItem: opts.privateItem ?? false,
    author: { uniqueId: "panaceapalm", nickname: "Panacea Palm" },
    video: {
      cover: "https://p16-common-sign.tiktokcdn-us.com/cover.jpeg?x-expires=1",
      subtitleInfos: opts.subtitles ?? [
        { Url: TIKTOK_VTT_URL, Source: "ASR", LanguageCodeName: "eng-US", Format: "webvtt" },
      ],
    },
    ...(opts.imagePost ? { imagePost: { images: [] } } : {}),
  };
  const scope = opts.omitScope
    ? { "webapp.app-context": {} }
    : {
        "webapp.app-context": {},
        "webapp.video-detail": { ...(opts.statusCode === null ? {} : { statusCode: opts.statusCode ?? 0 }), statusMsg: opts.statusMsg ?? "", itemInfo: { itemStruct: item } },
      };
  return `<!DOCTYPE html><html><head><title>TikTok</title></head><body><div id="app"></div>
<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: scope })}</script></body></html>`;
}

export const tiktokVtt = `WEBVTT

00:00:00.000 --> 00:00:01.800
Get your onions, bell pepper and garlic

00:00:01.800 --> 00:00:03.000
Get your onions, bell pepper and garlic

00:00:03.000 --> 00:00:05.000
and blitz them in a food processor.

00:00:05.000 --> 00:00:20.000
Add a kilo of lean ground chicken, two teaspoons of paprika and one of salt, mix it all together, press it flat onto a lined tray and bake it for twenty five minutes until it is golden, then slice it up`;

// ── YouTube watch page (`ytInitialPlayerResponse` shape) ──

export const YT_ID = "8j5Z9IHEAj8";
export const YT_WATCH = `https://www.youtube.com/watch?v=${YT_ID}`;
export const YT_OEMBED = `https://www.youtube.com/oembed?url=${encodeURIComponent(YT_WATCH)}&format=json`;
export const YT_DESCRIPTION =
  "This easy skillet mushroom chicken is dinner in 20 minutes! 🍄 };\n\nIngredients:\n- 2 chicken breasts\n- 8 oz mushrooms\n- 1 cup stock\n\nMethod: sear the chicken, deglaze the pan, add the mushrooms and simmer until done.";

export function youTubePage(opts: { status?: string; reason?: string; title?: string; author?: string; description?: string } = {}): string {
  const player = {
    playabilityStatus: { status: opts.status ?? "OK", ...(opts.reason ? { reason: opts.reason } : {}) },
    videoDetails: {
      videoId: YT_ID,
      title: opts.title ?? "20-Minute Dinner Recipe (Easy Chicken Recipe!) #shorts",
      author: opts.author ?? "The Mediterranean Dish",
      shortDescription: opts.description ?? YT_DESCRIPTION,
    },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: "/api/timedtext?v=x&exp=xpe", kind: "asr" }] } },
  };
  return `<!DOCTYPE html><html><head>
<meta property="og:description" content="This easy skillet mushroom chicken is dinner in 20 minutes! Made with simply seasoned juicy chicken breast cutlets...">
</head><body><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};var meta = document.createElement('meta');</script></body></html>`;
}

// ── Pinterest pin page (schema.org SocialMediaPosting shape) ──

export function pinPage(opts: { outbound?: string | null; articleBody?: string } = {}): string {
  const posting = {
    "@context": "https://schema.org",
    "@type": "SocialMediaPosting",
    author: { "@type": "Person", name: "Jenn Fishkind" },
    headline: "Easy Lentil Soup",
    articleBody: opts.articleBody ?? "Cozy lentil soup for busy weeknights.",
    ...(opts.outbound === null
      ? {}
      : { sharedContent: { "@type": "WebPage", url: opts.outbound ?? "https://www.example.com/recipes/lentil-soup/?utm_source=pinterest" } }),
  };
  return `<!DOCTYPE html><html><head><script type="application/ld+json">${JSON.stringify(posting)}</script></head>
<body><script id="__PWS_DATA__" type="application/json">{"props":{"link":"https://unrelated.example/other-pin"}}</script></body></html>`;
}

export const cloudflareChallenge = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head>
<body><script>window._cf_chl_opt={cvId: '3',cType: 'managed'};</script></body></html>`;
