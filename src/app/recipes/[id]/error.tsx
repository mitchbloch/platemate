"use client";

import PageError from "@/components/PageError";

export default function RecipeDetailError({ reset }: { reset: () => void }) {
  return <PageError title="Couldn't load this recipe" reset={reset} />;
}
