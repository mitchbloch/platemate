"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/apiFetch";
import type { MealType } from "@/lib/types";

/** Plans the recipe for one week, named on the button ("this week"). */
export default function AddToPlanButton({ recipeId, mealType, weekStart, weekName, planned: initiallyPlanned }: {
  recipeId: string;
  mealType: MealType;
  weekStart: string;
  weekName: string;
  planned: boolean;
}) {
  const [planned, setPlanned] = useState(initiallyPlanned);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setAdding(true);
    setError(null);
    const { ok, error } = await apiFetch("/api/meal-plans/recipes", { method: "POST", body: { weekStart, recipeId, mealType } });
    setAdding(false);
    if (ok) setPlanned(true);
    else setError(`Couldn't add it to the plan. ${error}.`);
  }

  if (planned) {
    return (
      <Link href="/plan" className="inline-flex min-h-11 items-center px-1 text-sm font-medium text-accent">
        On the plan for {weekName}
      </Link>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={add}
        disabled={adding}
        className="min-h-11 rounded-lg border border-border px-4 text-sm text-text-secondary transition-colors hover:bg-border-light disabled:opacity-50"
      >
        {adding ? "Adding..." : `Add to ${weekName}`}
      </button>
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
    </>
  );
}
