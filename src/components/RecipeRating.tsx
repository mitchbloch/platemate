"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/apiFetch";
import { MAX_RATING, type RecipeRatings } from "@/lib/ratings";

const STARS = Array.from({ length: MAX_RATING }, (_, i) => i + 1);

const plural = (n: number) => `${n} ${n === 1 ? "star" : "stars"}`;

/** Your rating (tap a star; tap your current one to clear it), with your
 *  partner's beside it. */
export default function RecipeRating({ recipeId, ratings }: { recipeId: string; ratings: RecipeRatings }) {
  const router = useRouter();
  const [mine, setMine] = useState(ratings.mine);
  const [failed, setFailed] = useState(false);
  const wanted = useRef(ratings.mine);
  const saved = useRef(ratings.mine);
  const saving = useRef(false);

  async function rate(stars: number) {
    const next = stars === wanted.current ? null : stars;
    wanted.current = next;
    setMine(next);
    setFailed(false);
    if (saving.current) return; // the loop below picks up the newer value

    // One request at a time, so quick taps can't be saved out of order
    saving.current = true;
    while (wanted.current !== saved.current) {
      const target = wanted.current;
      const { ok } = await apiFetch(`/api/recipes/${recipeId}/rating`, {
        method: target === null ? "DELETE" : "PUT",
        body: target === null ? undefined : { rating: target },
      });
      if (ok) {
        saved.current = target;
      } else if (wanted.current === target) {
        wanted.current = saved.current;
        setMine(saved.current);
        setFailed(true);
      }
    }
    saving.current = false;
    // The library and plan must not show the old average from the cache
    router.refresh();
  }

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div role="group" aria-label="Your rating" className="-ml-2 flex">
          {STARS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => rate(n)}
              aria-pressed={mine === n}
              aria-label={mine === n ? `Clear your rating of ${plural(n)}` : `Rate ${plural(n)}`}
              className={`flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                mine !== null && n <= mine ? "text-gold" : "text-border hover:text-gold"
              }`}
            >
              <span aria-hidden="true">★</span>
            </button>
          ))}
        </div>
        {mine === null && <span className="text-sm text-text-muted">Tap to rate</span>}
        {ratings.others.map(({ userId, name, rating }) => (
          <span key={userId} className="text-sm text-text-muted">
            {name}: <span className="font-medium text-gold" aria-label={plural(rating)}>★ {rating}</span>
          </span>
        ))}
      </div>
      {failed && <p role="alert" className="text-sm text-danger">Couldn&apos;t save your rating. Try again.</p>}
    </div>
  );
}
