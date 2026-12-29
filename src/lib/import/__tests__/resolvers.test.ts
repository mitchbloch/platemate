import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({ lookup: async () => [{ address: "93.184.216.34", family: 4 }] }));

import { extractImportSource, pickCreatorTikTok } from "..";
import { createDeadline } from "../fetchPage";
import { ImportFailure } from "../failure";
import {
  TIKTOK_VTT_URL,
  YT_DESCRIPTION,
  YT_OEMBED,
  YT_WATCH,
  cloudflareChallenge,
  htmlResponse,
  jsonResponse,
  pinPage,
  redirectResponse,
  siteRecipePage,
  stubFetch,
  textResponse,
  tiktokPage,
  tiktokVtt,
  youTubePage,
} from "./fixtures";

const PIN = "https://www.pinterest.com/pin/115334440443527182/";
const RECIPE = "https://www.example.com/recipes/lentil-soup/?utm_source=pinterest";
const REEL = "https://www.instagram.com/reel/DCt9t_QSvOc/?igsh=abc";
const TIKTOK = "https://www.tiktok.com/@panaceapalm/video/7641621946563661078";
const braveUrl = (q: string) => `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=10`;

async function failure(promise: Promise<unknown>): Promise<ImportFailure> {
  const err = await promise.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ImportFailure);
  return err as ImportFailure;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("extractImportSource — Pinterest", () => {
  it("follows the pin to the recipe it links to (pin.it short link)", async () => {
    const calls = stubFetch({
      "https://pin.it/abc123": () => redirectResponse(PIN),
      [PIN]: () => htmlResponse(pinPage()),
      [RECIPE]: () => htmlResponse(siteRecipePage()),
    });
    const source = await extractImportSource("https://pin.it/abc123", createDeadline(5_000));
    expect(source.sections[0].label).toBe("STRUCTURED DATA");
    expect(source.sourceUrl).toBe("https://www.example.com/recipes/lentil-soup/");
    expect(source.sourceName).toBe("Example Kitchen");
    expect(calls).not.toContain("https://unrelated.example/other-pin");
  });

  it("follows a pin that links to a TikTok", async () => {
    stubFetch({
      [PIN]: () => htmlResponse(pinPage({ outbound: TIKTOK })),
      [TIKTOK]: () => htmlResponse(tiktokPage()),
      [TIKTOK_VTT_URL]: () => textResponse(tiktokVtt, "video/mp4"),
    });
    expect((await extractImportSource(PIN, createDeadline(5_000))).sourceName).toBe("TikTok — Panacea Palm");
  });

  it("uses the pin's own description when the linked site blocks us and the description is a recipe", async () => {
    const body = "Lentil soup. Ingredients: 1 cup lentils, 4 cups stock, 1 onion, 2 carrots. Method: sauté the onion and carrots, add lentils and stock, simmer 30 minutes, season with salt and pepper and serve with chopped parsley and a squeeze of lemon.";
    stubFetch({ [PIN]: () => htmlResponse(pinPage({ articleBody: body })), [RECIPE]: () => htmlResponse(cloudflareChallenge, 403) });
    const source = await extractImportSource(PIN, createDeadline(5_000));
    expect(source.sections).toEqual([{ label: "CAPTION", text: body }]);
    expect(source.sourceName).toBe("Pinterest — Jenn Fishkind");
  });

  it("reports the linked site's failure when the pin description is too thin", async () => {
    stubFetch({ [PIN]: () => htmlResponse(pinPage()), [RECIPE]: () => htmlResponse(cloudflareChallenge, 403) });
    expect((await failure(extractImportSource(PIN, createDeadline(5_000)))).reason).toBe("blocked");
  });

  it("reports no_recipe for a pin with no link and a thin description", async () => {
    stubFetch({ [PIN]: () => htmlResponse(pinPage({ outbound: null })) });
    expect((await failure(extractImportSource(PIN, createDeadline(5_000)))).reason).toBe("no_recipe");
  });

  it("never follows a pin to another pin (one hop only)", async () => {
    const other = "https://www.pinterest.com/pin/999/";
    const calls = stubFetch({ [PIN]: () => htmlResponse(pinPage({ outbound: other })) });
    await failure(extractImportSource(PIN, createDeadline(5_000)));
    expect(calls).toEqual([PIN]);
  });
});

describe("extractImportSource — Instagram", () => {
  beforeEach(() => vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key"));

  const reel = { url: "https://www.instagram.com/reel/DCt9t_QSvOc/", title: "Panacea Palm on Instagram", description: "Sheetpan chicken <strong>kebabs</strong> with garlic sauce" };
  const same = { url: TIKTOK, title: "High Protein Sheetpan Chicken Kebabs", description: "panaceapalm on TikTok" };
  const other = { url: "https://www.tiktok.com/@x/video/1", title: "Easy chicken recipe", description: "Watch this video" };
  const search = (...results: object[]) => ({ [braveUrl(REEL)]: () => jsonResponse({ web: { results } }) });

  it("imports the same video cross-posted to TikTok, and says where it came from", async () => {
    stubFetch({
      ...search(reel, other, same),
      [TIKTOK]: () => htmlResponse(tiktokPage()),
      [TIKTOK_VTT_URL]: () => textResponse(tiktokVtt, "video/mp4"),
    });
    const source = await extractImportSource(REEL, createDeadline(5_000));
    expect(source.sourceName).toBe("TikTok — Panacea Palm");
    expect(source.sections.map((s) => s.label)).toEqual(["CAPTION", "TRANSCRIPT"]);
    expect(source.note).toBe("Instagram can't be read directly, so this came from TikTok — Panacea Palm. Check that it's the same recipe.");
  });

  it.each([
    ["another video", [reel, other]],
    ["a result that can't be compared with the reel", [same]],
    ["results without text", [{ url: reel.url }, { url: TIKTOK }]],
    ["a broken answer", [null, { url: 5 }]],
  ])("doesn't import %s", async (_name, results) => {
    const calls = stubFetch(search(...(results as object[])));
    expect(await failure(extractImportSource(REEL, createDeadline(5_000)))).toMatchObject({ reason: "blocked", detail: "Instagram requires login; no cross-post found" });
    expect(calls).toHaveLength(1);
  });

  it("reports blocked when no cross-post exists (user pastes or screenshots)", async () => {
    stubFetch({ [braveUrl(REEL)]: () => jsonResponse({ web: { results: [{ url: "https://www.instagram.com/p/x/" }] } }) });
    expect((await failure(extractImportSource(REEL, createDeadline(5_000)))).reason).toBe("blocked");
  });

  it("never fetches Instagram itself, and skips search without an API key", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
    const calls = stubFetch({});
    expect((await failure(extractImportSource(REEL, createDeadline(5_000)))).reason).toBe("blocked");
    expect(calls).toEqual([]);
  });

  it("treats a search API error as no cross-post, and logs it", async () => {
    stubFetch({ [braveUrl(REEL)]: () => htmlResponse("rate limited", 429) });
    expect(await failure(extractImportSource(REEL, createDeadline(5_000)))).toMatchObject({ reason: "blocked", detail: "Instagram requires login; search failed: HTTP 429" });
  });
});

describe("pickCreatorTikTok", () => {
  // Real titles, from the Short the owner reported on 2026-12-29
  const video = { title: "The TASTIEST High Protein Smash Burger Tacos! 🔥🍔🌮 26g protein each, ONLY 265 calories!", author: "Panacea Palm" };
  const url = "https://www.tiktok.com/@panaceapalm/video/7556649327607762198";
  const match = { url, title: "High Protein Smash Burger Tacos! 🔥🍔🌮 #highprotein #smashburgertacos 26g Protein Each!" };

  it("finds the same dish by the same creator, wherever it ranks", () => {
    const steak = { url: "https://www.tiktok.com/@panaceapalm/video/7610102571574889750", title: "High Protein Crispy Cheesy Steak Tacos! 35g of protein each! 30 mins to make" };
    expect(pickCreatorTikTok(video, [steak, match])).toBe(url);
    expect(pickCreatorTikTok(video, [steak])).toBeNull();
  });

  it("prefers the closest title", () => {
    const close = { url: "https://www.tiktok.com/@panaceapalm/video/1", title: "Crispy smash burger tacos" };
    const title = "Crispy Cheesy Smash Burger Tacos";
    expect(pickCreatorTikTok({ ...video, title }, [close, { url, title }])).toBe(url);
  });

  it.each([
    ["another creator's version", { ...match, url: "https://www.tiktok.com/@mealswithmax/video/7544048356935372055" }],
    ["another dish with most of the same words", { url, title: "High Protein Smash Burger Bowl" }],
    ["a profile page", { ...match, url: "https://www.tiktok.com/@panaceapalm" }],
    ["another site with the handle in its address", { ...match, url: "https://example.com/@panaceapalm/video/1" }],
    ["a result without a title", { url }],
  ])("leaves out %s", (_name, result) => {
    expect(pickCreatorTikTok(video, [result])).toBeNull();
  });

  it("knows a creator by a longer or accented name, but not by a very short one", () => {
    const at = (handle: string) => [{ ...match, url: `https://www.tiktok.com/@${handle}/video/1` }];
    expect(pickCreatorTikTok(video, at("panaceapalm.official"))).not.toBeNull();
    expect(pickCreatorTikTok({ ...video, author: "Panacéa Palm Recipes" }, at("panaceapalm"))).not.toBeNull();
    expect(pickCreatorTikTok({ ...video, author: "Pan" }, at("panaceapalm"))).toBeNull();
    expect(pickCreatorTikTok({ ...video, author: "" }, at("panaceapalm"))).toBeNull();
    expect(pickCreatorTikTok({ ...video, author: "料理" }, at("panaceapalm"))).toBeNull();
  });

  it("needs a title that names a dish", () => {
    expect(pickCreatorTikTok({ ...video, title: "The BEST tacos ever!" }, [{ url, title: "The BEST tacos ever!" }])).toBeNull();
  });
});

describe("extractImportSource — YouTube without recipe text", () => {
  beforeEach(() => vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key"));

  const page = (description = "") => ({
    [YT_WATCH]: () => htmlResponse(youTubePage({ title: "The TASTIEST Sheetpan Chicken Kebabs! 🔥 #shorts", author: "Panacea Palm", description })),
  });
  const SEARCH = braveUrl("site:tiktok.com Panacea Palm The TASTIEST Sheetpan Chicken Kebabs");
  const search = (...results: object[]) => ({ [SEARCH]: () => jsonResponse({ web: { results } }) });
  const found = search({ url: TIKTOK, title: "High Protein Sheetpan Chicken Kebabs" });
  const run = () => extractImportSource(YT_WATCH, createDeadline(5_000));

  it.each(["", "Full recipe on my website!"])("imports the creator's TikTok when the description is %j", async (description) => {
    stubFetch({
      ...page(description),
      ...found,
      [TIKTOK]: () => htmlResponse(tiktokPage()),
      [TIKTOK_VTT_URL]: () => textResponse(tiktokVtt, "text/vtt"),
    });
    const source = await run();
    expect(source).toMatchObject({
      sourceName: "TikTok — Panacea Palm",
      sourceUrl: TIKTOK,
      imageUrl: expect.stringContaining("i.ytimg.com"), // TikTok has no lasting image
      note: "The YouTube video has no recipe in its description, so this came from TikTok — Panacea Palm. Check that it's the same recipe.",
    });
    expect(source.sections.map((s) => s.label)).toEqual(["CAPTION", "TRANSCRIPT"]);
  });

  it("doesn't search when the description holds the recipe", async () => {
    const calls = stubFetch(page(YT_DESCRIPTION));
    expect((await run()).note).toBeUndefined();
    expect(calls).toEqual([YT_WATCH]);
  });

  it.each([
    ["no match", search({ url: TIKTOK, title: "Garlic noodles" }), "no cross-post found"],
    ["a search error", { [SEARCH]: () => htmlResponse("rate limited", 429) }, "search failed: HTTP 429"],
    ["a removed TikTok", { ...found, [TIKTOK]: () => htmlResponse("gone", 404) }, "TikTok copy: not_found"],
    ["a TikTok without text", { ...found, [TIKTOK]: () => htmlResponse(tiktokPage({ desc: "Kebabs!", subtitles: [] })) }, "TikTok copy: no_recipe"],
  ])("reports no recipe after %s", async (_name, routes, detail) => {
    stubFetch({ ...page(), ...routes });
    const error = await failure(run());
    expect(error.reason).toBe("no_recipe");
    expect(error.detail).toContain(detail);
  });

  describe("when YouTube refuses the page", () => {
    const refused = { [YT_WATCH]: () => htmlResponse(youTubePage({ status: "LOGIN_REQUIRED" })) };
    const title = { [YT_OEMBED]: () => jsonResponse({ title: "The TASTIEST Sheetpan Chicken Kebabs! 🔥 #shorts", author_name: "Panacea Palm" }) };

    it.each([
      ["a bot check", refused],
      ["an error status", { [YT_WATCH]: () => htmlResponse("Too many requests", 429) }],
    ])("still finds the creator's TikTok after %s", async (_name, routes) => {
      stubFetch({
        ...routes,
        ...title,
        ...found,
        [TIKTOK]: () => htmlResponse(tiktokPage()),
        [TIKTOK_VTT_URL]: () => textResponse(tiktokVtt, "text/vtt"),
      });
      expect(await run()).toMatchObject({
        sourceUrl: TIKTOK,
        imageUrl: expect.stringContaining("i.ytimg.com"),
        note: "YouTube wouldn't let the app read that video, so this came from TikTok — Panacea Palm. Check that it's the same recipe.",
      });
    });

    it.each([
      ["there is no matching TikTok", { ...title, ...search() }, "playability LOGIN_REQUIRED; no cross-post found"],
      ["the title can't be read either", { [YT_OEMBED]: () => htmlResponse("Unauthorized", 401) }, "playability LOGIN_REQUIRED"],
      ["the title lookup answers nonsense", { [YT_OEMBED]: () => jsonResponse({ title: 5 }) }, "playability LOGIN_REQUIRED"],
    ])("reports the refusal when %s", async (_name, routes, detail) => {
      stubFetch({ ...refused, ...routes });
      expect(await failure(run())).toMatchObject({ reason: "blocked", detail });
    });

    it("doesn't look for a copy of a removed video", async () => {
      const calls = stubFetch({ [YT_WATCH]: () => htmlResponse(youTubePage({ status: "ERROR", reason: "Video unavailable" })) });
      expect((await failure(run())).reason).toBe("not_found");
      expect(calls).toEqual([YT_WATCH]);
    });
  });

  it("skips the search without a key", async () => {
    vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
    const calls = stubFetch(page());
    expect(await failure(run())).toMatchObject({ reason: "no_recipe", detail: expect.stringContaining("no search key") });
    expect(calls).toEqual([YT_WATCH]);
  });

  it("doesn't go on from a video that was itself found by searching", async () => {
    const calls = stubFetch({
      [braveUrl(REEL)]: () =>
        jsonResponse({ web: { results: [
          { url: "https://www.instagram.com/reel/DCt9t_QSvOc/", title: "Sheetpan chicken kebabs" },
          { url: YT_WATCH, title: "Sheetpan Chicken Kebabs" },
        ] } }),
      ...page(),
    });
    expect((await failure(extractImportSource(REEL, createDeadline(5_000)))).reason).toBe("no_recipe");
    expect(calls).toHaveLength(2);
  });
});
