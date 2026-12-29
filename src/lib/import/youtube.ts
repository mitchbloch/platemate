import { fetchPage, type Deadline } from "./fetchPage";
import { ImportFailure } from "./failure";
import { creditedSourceName, stripTracking } from "./platforms";
import { extractEmbeddedJson } from "./text";
import type { ImportSource } from ".";

/** YouTube: the watch page embeds the full description (og:description is
 *  cut at ~160 chars). Transcripts are not fetched: caption tracks now
 *  require a proof-of-origin token from YouTube's bot check (`exp=xpe`;
 *  every track returned an empty 200 on 2026-11-01), and generating one
 *  would mean defeating that check. */
const PLAYER_MARKER = /ytInitialPlayerResponse\s*=\s*/;

interface PlayerResponse {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: { videoId?: string; title?: string; author?: string; shortDescription?: string };
}

/** The 11-char video id from any YouTube URL shape, or null */
export function youTubeVideoId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const valid = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? id : null);
  if (parsed.hostname.toLowerCase() === "youtu.be") return valid(parsed.pathname.split("/")[1]);
  const fromQuery = valid(parsed.searchParams.get("v"));
  if (fromQuery) return fromQuery;
  const match = parsed.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
  return valid(match?.[1]);
}

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export interface YouTubeVideo {
  title: string;
  author: string;
  source: ImportSource;
}

export async function extractYouTube(url: string, deadline: Deadline): Promise<YouTubeVideo> {
  const id = youTubeVideoId(url);
  if (!id) throw new ImportFailure("unsupported", "not a YouTube video URL");

  // Always the watch page: embed/shorts/youtu.be variants carry less data
  const page = await fetchPage(watchUrl(id), { deadline });
  const onConsentWall = new URL(page.url).hostname.startsWith("consent.");
  const player = onConsentWall ? null : (extractEmbeddedJson(page.text, PLAYER_MARKER) as PlayerResponse | null);
  const status = player?.playabilityStatus?.status;
  if (status === "ERROR") throw new ImportFailure("not_found", player?.playabilityStatus?.reason ?? "video unavailable");

  // Consent wall, "confirm you're not a bot", age gate. The public preview
  // cuts the description at ~160 chars, which is never the whole recipe
  if (!player || status !== "OK") {
    throw new ImportFailure("blocked", onConsentWall ? "consent wall" : `playability ${status ?? "unknown"}`);
  }

  const { title, author, shortDescription } = player.videoDetails ?? {};
  return toVideo(id, url, title, author, shortDescription);
}

/** Title and channel only, from the endpoint YouTube offers for link
 *  previews. It answers servers that get the bot check on the page. */
export async function fetchYouTubeTitle(url: string, deadline: Deadline): Promise<YouTubeVideo | null> {
  const id = youTubeVideoId(url);
  if (!id) return null;
  try {
    const { text } = await fetchPage(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl(id))}&format=json`, {
      deadline,
      accept: "application/json",
    });
    const { title, author_name: author } = JSON.parse(text);
    return typeof title === "string" && typeof author === "string" ? toVideo(id, url, title, author) : null;
  } catch {
    return null;
  }
}

function toVideo(id: string, url: string, title = "", author = "", description = ""): YouTubeVideo {
  const caption = [title, description.trim()].filter(Boolean).join("\n\n");
  return {
    title,
    author,
    source: {
      sections: [{ label: "CAPTION", text: caption }],
      images: [],
      sourceName: creditedSourceName("YouTube", author),
      imageUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      sourceUrl: stripTracking(url),
    },
  };
}
