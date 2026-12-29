"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Asks for a fresh nutrition estimate from the recipe's current ingredients */
export default function EstimateNutritionButton({ recipeId, label }: { recipeId: string; label: string }) {
  const [estimating, setEstimating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function estimate() {
    setEstimating(true);
    setError(null);
    try {
      const res = await fetch(`/api/recipes/${recipeId}/nutrition`, { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error);
      }
      router.refresh();
    } catch (err) {
      setError((err instanceof Error && err.message) || "Couldn't estimate the nutrition");
    } finally {
      setEstimating(false);
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={estimate}
        disabled={estimating}
        className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm text-text-secondary transition-colors hover:bg-border-light disabled:opacity-50"
      >
        {estimating ? "Estimating..." : label}
      </button>
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}
