import { formatRating, MAX_RATING } from "@/lib/ratings";

/** "★ 4.5" on cards and lists. Nothing for an unrated recipe. */
export default function AverageRating({ average }: { average: number | undefined }) {
  if (average === undefined) return null;
  const label = formatRating(average);
  return (
    <span className="font-medium text-gold">
      <span aria-hidden="true">★ {label}</span>
      <span className="sr-only">Rated {label} out of {MAX_RATING}</span>
    </span>
  );
}
