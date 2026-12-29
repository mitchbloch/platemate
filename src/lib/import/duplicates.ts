import { listRecipeSources } from "../recipes";
import { sameRecipeName } from "../recipeSearch";
import { authFailureOf } from "../supabase/authFailure";
import type { SavedRecipeRef } from "../types";
import { detectSource, stripTracking } from "./platforms";
import { youTubeVideoId } from "./youtube";

type LibraryRecipe = Awaited<ReturnType<typeof listRecipeSources>>[number];

/** One key for every way of writing the same recipe link, or null. */
export function recipeLinkKey(url: string): string | null {
  const video = detectSource(url) === "youtube" ? youTubeVideoId(url) : null;
  if (video) return `youtube:${video}`;
  let parsed: URL;
  try {
    parsed = new URL(stripTracking(url));
  } catch {
    return null;
  }
  parsed.searchParams.sort();
  const host = parsed.host.replace(/^(?:www|m)\./, "");
  return `${host}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
}

const toRef = ({ id, title, sourceName }: LibraryRecipe): SavedRecipeRef => ({ id, title, sourceName });

export interface DuplicateCheck {
  sameLink(url: string | null): SavedRecipeRef | null;
  sameName(title: string): SavedRecipeRef | null;
}

/** Looks for an imported recipe in the household's library. Finds nothing
 *  when the user chose to import it anyway, or when the library can't be read:
 *  this is a courtesy and must never stop an import. */
export async function createDuplicateCheck(allowDuplicate: boolean): Promise<DuplicateCheck> {
  let library: LibraryRecipe[] = [];
  if (!allowDuplicate) {
    try {
      library = await listRecipeSources();
    } catch (error) {
      // Without an account to save to, there is nothing to import for
      if (authFailureOf(error)) throw error;
      console.error("[import] duplicate check skipped", error);
    }
  }
  const find = (matches: (r: LibraryRecipe) => boolean) => {
    const match = library.find(matches);
    return match ? toRef(match) : null;
  };
  return {
    sameLink(url) {
      const key = url && recipeLinkKey(url);
      return key ? find((r) => r.sourceUrl !== null && recipeLinkKey(r.sourceUrl) === key) : null;
    },
    sameName: (title) => find((r) => sameRecipeName(r.title, title)),
  };
}

/** Both import routes answer a known link with this (status 409). */
export function duplicateBody(duplicate: SavedRecipeRef) {
  return { error: "You already have this recipe.", reason: "duplicate", duplicate };
}
