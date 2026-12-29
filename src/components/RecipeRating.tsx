"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/apiFetch";
import { LOW_RATING, MAX_RATING, type RecipeRatings } from "@/lib/ratings";
import AverageRating from "./AverageRating";

const STARS = Array.from({ length: MAX_RATING }, (_, i) => i + 1);

const plural = (n: number) => `${n} ${n === 1 ? "star" : "stars"}`;

/** Your rating (tap a star; tap your current one to clear it), with your
 *  partner's beside it. A low one brings an offer to delete the recipe. */
export default function RecipeRating({
  recipeId,
  ratings,
  onDelete,
}: {
  recipeId: string;
  ratings: RecipeRatings;
  /** Ask to confirm deleting; resolves when the question is on screen */
  onDelete: () => Promise<void>;
}) {
  const router = useRouter();
  const [mine, setMine] = useState(ratings.mine);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  // Only right after rating: an old low rating shouldn't nag on every visit
  const [justRated, setJustRated] = useState(false);
  const [asking, setAsking] = useState(false);
  const wanted = useRef(ratings.mine);
  const savingRef = useRef(false);

  // A refresh brought newer data: rated on another device, or a save whose
  // response was lost. While saving, our own refresh will follow.
  const [seen, setSeen] = useState(ratings);
  if (ratings !== seen) {
    setSeen(ratings);
    if (!saving && ratings.mine !== mine) {
      setMine(ratings.mine);
      setFailed(false);
    }
  }

  async function rate(stars: number) {
    // `mine` hasn't re-rendered yet if this is the second of two quick taps
    const current = savingRef.current ? wanted.current : mine;
    const next = stars === current ? null : stars;
    wanted.current = next;
    setMine(next);
    setFailed(false);
    setJustRated(true);
    if (savingRef.current) return; // the loop below picks up the newer value

    // One request at a time, so quick taps can't be saved out of order
    savingRef.current = true;
    setSaving(true);
    let saved = mine;
    while (wanted.current !== saved) {
      const target = wanted.current;
      const { ok } = await apiFetch(`/api/recipes/${recipeId}/rating`, {
        method: target === null ? "DELETE" : "PUT",
        body: target === null ? undefined : { rating: target },
        keepalive: true,
      });
      if (ok) {
        saved = target;
      } else if (wanted.current === target) {
        wanted.current = saved;
        setMine(saved);
        setFailed(true);
      }
    }
    savingRef.current = false;
    setSaving(false);
    // The library and plan must not show the old average from the cache
    router.refresh();
  }

  async function askToDelete() {
    setAsking(true);
    await onDelete();
    setAsking(false);
    setJustRated(false);
  }

  const offerDelete = justRated && !saving && !failed && mine !== null && mine <= LOW_RATING;
  const higher = ratings.others.filter((o) => mine !== null && o.rating > mine);

  return (
    <div className="mb-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div role="group" aria-label="Your rating" className="-ml-2 flex">
          {STARS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => rate(n)}
              aria-pressed={mine === n}
              aria-label={plural(n)}
              className={`flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                mine !== null && n <= mine ? "text-gold" : "text-text-secondary hover:text-gold"
              }`}
            >
              <span aria-hidden="true">{mine !== null && n <= mine ? "★" : "☆"}</span>
            </button>
          ))}
        </div>
        {mine === null && <span className="text-sm text-text-muted">Tap to rate</span>}
        {ratings.others.map(({ userId, name, rating }) => (
          <span key={userId} className="text-sm text-text-muted">
            {name}: <AverageRating average={rating} />
          </span>
        ))}
      </div>
      {failed && <p role="alert" className="text-sm text-danger">Couldn&apos;t save your rating. Try again.</p>}
      <div aria-live="polite">
        {offerDelete && (
          <div className="flex flex-wrap items-center gap-x-4 text-sm text-text-secondary">
            <p>
              Won&apos;t make this again?
              {higher.map((o) => ` ${o.name} gave it ${plural(o.rating)}.`)}
            </p>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={askToDelete}
                disabled={asking}
                className="min-h-11 font-medium text-danger underline underline-offset-2 disabled:opacity-50"
              >
                {asking ? "Checking..." : "Delete it"}
              </button>
              <button type="button" onClick={() => setJustRated(false)} disabled={asking} className="min-h-11 underline underline-offset-2">
                Not now
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
