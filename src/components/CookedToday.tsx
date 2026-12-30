"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/apiFetch";
import { formatDay } from "@/lib/weekDates";

/** Records that the recipe was cooked today, or takes it back. */
export default function CookedToday({ recipeId, cookedToday, lastCooked, onChange }: {
  recipeId: string;
  cookedToday: boolean;
  /** The last date before today */
  lastCooked: string | null;
  onChange: (cookedToday: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(cooked: boolean) {
    setSaving(true);
    setError(null);
    const { ok, error } = await apiFetch(`/api/recipes/${recipeId}/cooked`, { method: cooked ? "PUT" : "DELETE" });
    setSaving(false);
    if (ok) onChange(cooked);
    else setError(`${error}. Try again.`);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 text-sm">
      {cookedToday ? (
        <>
          <span role="status" className="font-medium text-accent">Cooked today</span>
          <button type="button" onClick={() => save(false)} disabled={saving} className="min-h-11 px-2 text-text-secondary underline disabled:opacity-50">
            Undo
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => save(true)}
            disabled={saving}
            className="min-h-11 rounded-lg border border-border px-4 text-text-secondary transition-colors hover:bg-border-light disabled:opacity-50"
          >
            {saving ? "Saving..." : "I cooked this today"}
          </button>
          {lastCooked && <span className="text-text-muted">Last cooked {formatDay(lastCooked)}</span>}
        </>
      )}
      {error && <p role="alert" className="w-full text-danger">{error}</p>}
    </div>
  );
}
