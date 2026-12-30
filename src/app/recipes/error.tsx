"use client";

import PageError from "@/components/PageError";

export default function RecipesError({ reset }: { reset: () => void }) {
  return <PageError title="Couldn't load your recipes" reset={reset} />;
}
