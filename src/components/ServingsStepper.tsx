import { MAX_SERVINGS } from "@/lib/quantity";

const button =
  "flex h-11 w-11 items-center justify-center rounded-lg border border-border text-lg text-text-secondary transition-colors hover:bg-border-light disabled:opacity-40";

/** Servings one at a time, or doubled in one tap. `title` names the recipe
 *  for screen readers, since a plan shows several of these. */
export default function ServingsStepper({ title, servings, recipeServings, onChange }: {
  title: string;
  servings: number;
  /** What the recipe makes as written */
  recipeServings: number;
  onChange: (servings: number) => void;
}) {
  const changed = servings !== recipeServings;
  return (
    <div role="group" aria-label={`Servings of ${title}`} className="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" aria-label="One serving fewer" onClick={() => onChange(servings - 1)} disabled={servings <= 1} className={button}>
        &minus;
      </button>
      <span aria-live="polite" className="min-w-20 text-center font-medium text-text">
        {servings} {servings === 1 ? "serving" : "servings"}
      </span>
      <button type="button" aria-label="One serving more" onClick={() => onChange(servings + 1)} disabled={servings >= MAX_SERVINGS} className={button}>
        +
      </button>
      {(changed || recipeServings * 2 <= MAX_SERVINGS) && (
        <button
          type="button"
          onClick={() => onChange(changed ? recipeServings : recipeServings * 2)}
          className="min-h-11 px-2 font-medium text-primary transition-colors hover:text-primary-dark"
        >
          {changed ? `Reset to ${recipeServings}` : "Double"}
        </button>
      )}
    </div>
  );
}
