import { absoluteHttpUrl, creditedSourceName, detectSource, stripTracking } from "./platforms";
import { fetchPage, subDeadline, type Deadline } from "./fetchPage";
import { ImportFailure } from "./failure";
import { extractRecipeJsonLd, extractSocialPosting } from "./jsonLd";
import { contentLength, extractMeta, htmlToText } from "./text";
import { extractTikTok } from "./tiktok";
import { extractYouTube, fetchYouTubeTitle, type YouTubeVideo } from "./youtube";

export type SectionLabel = "STRUCTURED DATA" | "PAGE TEXT" | "CAPTION" | "TRANSCRIPT" | "USER TEXT";

/** Everything extracted from a source, ready for the single Claude call */
export interface ImportSource {
  sections: { label: SectionLabel; text: string }[];
  /** Base64 JPEG screenshots/photos (no data: prefix) */
  images: string[];
  /** Set when extraction knows it ("TikTok — Panacea Palm"); else Claude infers */
  sourceName: string | null;
  /** Stable image URL, or null. Claude never supplies this. */
  imageUrl: string | null;
  /** Clean URL to save with the recipe (tracking params removed) */
  sourceUrl: string | null;
  /** The page's own ingredient lines, numbered in STRUCTURED DATA: Claude
   *  answers with the numbers */
  ingredientLines?: string[];
  /** Something about how this was found that the user should check */
  note?: string;
}

/** One budget per import, inside the route's 60s maxDuration (decision 9).
 *  Extraction gets at most EXTRACT_BUDGET_MS so Claude always has time. */
export const IMPORT_BUDGET_MS = 57_000;
export const EXTRACT_BUDGET_MS = 15_000;

/** Most text from a web page sent to Claude, whether structured data or
 *  visible page text (tags removed, so 60k covers a long page). */
const SECTION_TEXT_LIMIT = 60_000;
/** Less text than this holds no full recipe, and Claude would have to invent
 *  one. Text and screenshots the user adds have no minimum. */
const MIN_CONTENT_LENGTH = 200;

const textLength = (source: ImportSource) => contentLength(source.sections.map((s) => s.text).join("\n"));

/** A recipe web page: its Recipe JSON-LD when present, else its text */
async function extractWeb(url: string, deadline: Deadline): Promise<ImportSource> {
  const page = await fetchPage(url, { deadline });
  const ld = extractRecipeJsonLd(page.text, page.url);
  const base = {
    images: [],
    sourceName: extractMeta(page.text, "og:site_name"),
    imageUrl: ld?.imageUrl ?? absoluteHttpUrl(extractMeta(page.text, "og:image"), page.url),
    sourceUrl: stripTracking(page.url),
  };

  if (ld) {
    const recipeIngredient = ld.ingredients.map((line, index) => ({ index, line }));
    const structured = JSON.stringify({ ...ld.recipe, recipeIngredient });
    if (structured.length <= SECTION_TEXT_LIMIT) {
      return {
        ...base,
        sections: [{ label: "STRUCTURED DATA", text: structured }],
        ingredientLines: ld.ingredients,
      };
    }
    // Cutting JSON partway would hand Claude broken data; read the page instead
    console.warn(`[import] structured data is ${structured.length} chars, using page text`);
  }

  const text = htmlToText(page.text);
  return { ...base, sections: [{ label: "PAGE TEXT", text: text.slice(0, SECTION_TEXT_LIMIT) }] };
}

// ── Sources that point somewhere else ──

/** Pinterest, Instagram and some YouTube videos resolve to another URL;
 *  follow at most this many */
const MAX_HOPS = 1;
const CROSS_POST_BUDGET_MS = 5_000;

async function extractPinterest(url: string, deadline: Deadline, hops: number): Promise<ImportSource> {
  const page = await fetchPage(url, { deadline }); // pin.it short links redirect here
  const post = extractSocialPosting(page.text, page.url);
  const outbound = post?.linkedUrl;

  let outboundFailure: ImportFailure | null = null;
  if (outbound && detectSource(outbound) !== "pinterest" && hops < MAX_HOPS) {
    try {
      return await extractImportSource(outbound, deadline, hops + 1);
    } catch (err) {
      if (!(err instanceof ImportFailure)) throw err;
      outboundFailure = err; // e.g. the recipe site blocks us — try the pin itself
    }
  }

  if (post && contentLength(post.description) >= MIN_CONTENT_LENGTH) {
    return {
      sections: [{ label: "CAPTION", text: post.description }],
      images: [],
      sourceName: creditedSourceName("Pinterest", post.author),
      imageUrl: null,
      sourceUrl: stripTracking(page.url),
    };
  }
  throw outboundFailure ?? new ImportFailure("no_recipe", "pin has no outbound link or description");
}

interface SearchResult {
  url: string;
  title?: string;
  description?: string;
}

/** Words that any two recipe posts share */
const COMMON_WORDS = new Set([
  "recipe", "instagram", "tiktok", "youtube", "video", "reel", "short", "watch", "like", "comment",
  "food", "cooking", "easy", "quick", "simple", "healthy", "delicious", "tasty", "tastiest", "best", "perfect", "viral", "ever",
  "high", "protein", "calorie", "macro", "gram", "minute", "meal", "ingredient", "serve", "full",
  "with", "from", "this", "that", "your", "make", "made", "more", "have", "just", "only", "each", "under",
]);

/** Words that say which dish a post is about, in the singular */
function significantWords({ title, description }: Omit<SearchResult, "url">): Set<string> {
  const words = `${title ?? ""} ${description ?? ""}`.replace(/<[^>]+>/g, "").toLowerCase().match(/\p{L}{4,}/gu) ?? [];
  return new Set(words.map((word) => (word.length > 4 ? word.replace(/s$/, "") : word)).filter((word) => !COMMON_WORDS.has(word)));
}

const sharedCount = (a: Set<string>, b: Set<string>) => [...a].filter((word) => b.has(word)).length;

const instagramId = (url: string) => url.match(/\/(?:p|reels?|tv)\/([\w-]+)/)?.[1];

/** The first TikTok or YouTube result that reads like the same post as the
 *  search's own result for `url`. Without that one there's nothing to compare. */
export function pickCrossPost(url: string, results: SearchResult[]): string | null {
  const id = instagramId(url);
  const original = results.find((r) => detectSource(r.url) === "instagram" && id && instagramId(r.url) === id);
  if (!original) return null;
  const words = significantWords(original);
  const match = results.find(
    (r) => ["tiktok", "youtube"].includes(detectSource(r.url)) && sharedCount(words, significantWords(r)) >= 2,
  );
  return match?.url ?? null;
}

/** Whether a TikTok handle belongs to a YouTube channel, going by the name:
 *  "Panacea Palm" is @panaceapalm, and may be @panaceapalm.official */
function sameCreator(channel: string, handle: string): boolean {
  const [a, b] = [channel, handle].map((name) => name.normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, ""));
  return Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a));
}

/** The same creator's TikTok of the same dish. Their other recipes look
 *  alike, so nearly all of the title's words must match. */
export function pickCreatorTikTok({ title, author }: Pick<YouTubeVideo, "title" | "author">, results: SearchResult[]): string | null {
  const words = significantWords({ title });
  const needed = Math.max(2, Math.ceil(words.size * 0.75));
  const [best] = results
    .filter((r) => {
      const handle = r.url.match(/\/@([\w.]+)\/(?:video|photo)\/\d+/)?.[1];
      return detectSource(r.url) === "tiktok" && handle && sameCreator(author, handle);
    })
    .map((r) => ({ url: r.url, shared: sharedCount(words, significantWords(r)) }))
    .filter((r) => r.shared >= needed)
    .sort((a, b) => b.shared - a.shared);
  return best?.url ?? null;
}

/** Brave Search for another copy of a post. `detail` says why there is none,
 *  for the log. */
async function searchForCopy(
  query: string,
  pick: (results: SearchResult[]) => string | null,
  deadline: Deadline,
): Promise<{ url: string | null; detail: string }> {
  const apiKey = process.env.BRAVE_SEARCH_API_KEY;
  if (!apiKey) return { url: null, detail: "no search key" };
  try {
    const response = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=10`,
      {
        signal: subDeadline(deadline, CROSS_POST_BUDGET_MS).signal,
        headers: { Accept: "application/json", "Accept-Encoding": "gzip", "X-Subscription-Token": apiKey },
      },
    );
    if (!response.ok) return { url: null, detail: `search failed: HTTP ${response.status}` };
    const data = await response.json();
    const results = Array.isArray(data?.web?.results) ? (data.web.results as Partial<SearchResult>[]) : [];
    const match = pick(results.filter((r): r is SearchResult => typeof r?.url === "string"));
    return { url: match, detail: match ? "" : "no cross-post found" };
  } catch (error) {
    return { url: null, detail: `search failed: ${error instanceof Error ? error.name : "unknown"}` };
  }
}

/** Instagram serves no caption without a login, so look for the same
 *  video on TikTok/YouTube; otherwise the user pastes or screenshots it */
async function extractInstagram(url: string, deadline: Deadline, hops: number): Promise<ImportSource> {
  const crossPost =
    hops < MAX_HOPS
      ? await searchForCopy(url, (results) => pickCrossPost(url, results), deadline)
      : { url: null, detail: "too many hops" };
  if (!crossPost.url) {
    throw new ImportFailure("blocked", `Instagram requires login; ${crossPost.detail}`);
  }
  const source = await extractImportSource(crossPost.url, deadline, hops + 1);
  return { ...source, note: `Instagram can't be read directly, so this came from ${source.sourceName}. Check that it's the same recipe.` };
}

/** Many Shorts have no description, what is said in them can't be read, and
 *  YouTube sometimes refuses our server altogether. TikTok gives caption and
 *  speech, so look for the creator's copy there. */
async function extractYouTubeOrCopy(url: string, deadline: Deadline, hops: number): Promise<ImportSource> {
  let video: YouTubeVideo;
  let refused: ImportFailure | null = null;
  try {
    video = await extractYouTube(url, deadline);
  } catch (error) {
    if (!(error instanceof ImportFailure) || error.reason !== "blocked" || hops >= MAX_HOPS) throw error;
    const known = await fetchYouTubeTitle(url, deadline);
    if (!known) throw error;
    video = known;
    refused = error;
  }
  const { source } = video;
  if (textLength(source) >= MIN_CONTENT_LENGTH || hops >= MAX_HOPS) return source;

  const title = video.title.replace(/#\S+/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const query = `site:tiktok.com ${video.author} ${title}`;
  const copy = await searchForCopy(query, (results) => pickCreatorTikTok(video, results), deadline);
  let detail = copy.detail;
  if (copy.url) {
    try {
      const tikTok = await extractImportSource(copy.url, deadline, hops + 1);
      return {
        ...tikTok,
        imageUrl: tikTok.imageUrl ?? source.imageUrl,
        note: `${refused ? "YouTube wouldn't let the app read that video" : "The YouTube video has no recipe in its description"}, so this came from ${tikTok.sourceName}. Check that it's the same recipe.`,
      };
    } catch (error) {
      // What went wrong with the copy isn't about the link the user gave
      if (!(error instanceof ImportFailure)) throw error;
      detail = `TikTok copy: ${error.reason}`;
    }
  }
  if (refused) throw new ImportFailure("blocked", `${refused.detail}; ${detail}`);
  throw new ImportFailure("no_recipe", `only ${textLength(source)} chars of text; ${detail}`);
}

/** Extract importable content from any supported URL */
export async function extractImportSource(url: string, deadline: Deadline, hops = 0): Promise<ImportSource> {
  const source = await extractFrom(url, deadline, hops);
  if (!source.ingredientLines && textLength(source) < MIN_CONTENT_LENGTH) {
    throw new ImportFailure("no_recipe", `only ${textLength(source)} chars of text`);
  }
  return source;
}

function extractFrom(url: string, deadline: Deadline, hops: number): Promise<ImportSource> {
  switch (detectSource(url)) {
    case "tiktok":
      return extractTikTok(url, deadline);
    case "youtube":
      return extractYouTubeOrCopy(url, deadline, hops);
    case "pinterest":
      return extractPinterest(url, deadline, hops);
    case "instagram":
      return extractInstagram(url, deadline, hops);
    case "web":
      return extractWeb(url, deadline);
  }
}
