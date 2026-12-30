"use client";

import type { ReactNode } from "react";
import { useWakeLock } from "@/hooks/useWakeLock";
import type { Recipe } from "@/lib/types";
import { IngredientLine, UnscaledStepsNote } from "./RecipeContent";

/** The recipe at the stove: the screen stays on, and ingredients and steps
 *  can be ticked off. `ticked` lives in the recipe page, so leaving cook mode
 *  by accident loses nothing. */
export default function CookMode({ recipe, servings, servingsControl, ticked, onTick, onExit, children }: {
  recipe: Recipe;
  servings: number;
  servingsControl: ReactNode;
  ticked: ReadonlySet<string>;
  onTick: (key: string) => void;
  onExit: () => void;
  /** What to do when finished */
  children: ReactNode;
}) {
  useWakeLock(true);
  const factor = servings / recipe.servings;

  function row(key: string, content: ReactNode, marker?: ReactNode) {
    const done = ticked.has(key);
    return (
      <li key={key}>
        <label className={`flex min-h-11 cursor-pointer items-start gap-3 py-2 text-lg leading-relaxed ${done ? "opacity-50" : ""}`}>
          <input type="checkbox" checked={done} onChange={() => onTick(key)} className="mt-1.5 h-5 w-5 shrink-0 accent-primary" />
          {marker}
          <span className={`min-w-0 text-text ${done ? "line-through" : ""}`}>{content}</span>
        </label>
      </li>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-start justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">{recipe.title}</h1>
        <button type="button" onClick={onExit} className="min-h-11 shrink-0 rounded-lg border border-border px-4 text-sm text-text-secondary transition-colors hover:bg-border-light">
          Stop cooking
        </button>
      </div>

      <section className="mb-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-text">Ingredients</h2>
        <div className="mb-3">{servingsControl}</div>
        <ul className="divide-y divide-border-light">
          {recipe.ingredients.map((ingredient, i) => row(`ingredient-${i}`, <IngredientLine ingredient={ingredient} factor={factor} />))}
        </ul>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-display text-lg font-semibold text-text">Steps</h2>
        {factor !== 1 && <UnscaledStepsNote servings={recipe.servings} />}
        <ol className="divide-y divide-border-light">
          {recipe.instructions.map((step, i) => row(`step-${i}`, step, <span className="shrink-0 font-medium text-primary">{i + 1}.</span>))}
        </ol>
      </section>

      {children}
    </div>
  );
}
