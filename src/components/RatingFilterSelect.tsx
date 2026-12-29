"use client";

import { RATING_FILTER_LABELS, type RatingFilter } from "@/lib/ratings";

/** Shared by the recipe library and the plan picker. */
export default function RatingFilterSelect({ value, onChange }: {
  value: RatingFilter;
  onChange: (next: RatingFilter) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as RatingFilter)}
      aria-label="Filter by rating"
      className="min-h-11 rounded-lg border border-border bg-surface px-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
    >
      {/* Listed explicitly: object keys that look like numbers sort first */}
      {(["all", "4", "3", "none"] as const).map((key) => (
        <option key={key} value={key}>{RATING_FILTER_LABELS[key]}</option>
      ))}
    </select>
  );
}
