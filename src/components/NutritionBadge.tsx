import { NUTRIENT_DISPLAY, formatNutrient, getNutritionFlags, nutrientLevels, type FlagLevel } from "@/lib/nutrition";
import { nutritionWarnings, type NutritionSource } from "@/lib/nutritionChecks";

const LEVEL_STYLES: Record<FlagLevel, string> = {
  ok: "bg-accent-light text-accent",
  warning: "bg-gold-light text-gold",
  danger: "bg-danger-light text-danger",
};
const NEUTRAL_STYLE = "bg-border-light text-text-secondary";
const LEVEL_LABELS: Record<FlagLevel, string> = { ok: "OK", warning: "Moderate", danger: "High" };

const MACROS = [
  ["calories", "", "cal"],
  ["protein", "g", "protein"],
  ["carbs", "g", "carbs"],
  ["fat", "g", "fat"],
] as const;

/** A recipe's nutrition: everything on the recipe page, or only what stands
 *  out on cards and rows (`compact`). */
export default function NutritionBadge({ recipe, compact = false }: { recipe: NutritionSource; compact?: boolean }) {
  const { nutrition } = recipe;
  const warnings = nutritionWarnings(recipe);

  if (compact) {
    const flags = nutrition ? getNutritionFlags(nutrition) : [];
    const note = !nutrition ? "No nutrition data" : warnings.length > 0 ? "Unverified" : null;
    if (flags.length === 0 && !note) return null;

    return (
      <div className="flex flex-wrap gap-1">
        {flags.map(({ nutrient, value, level }) => (
          <span key={nutrient} className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}>
            {NUTRIENT_DISPLAY[nutrient].short} {formatNutrient(nutrient, value)} · {LEVEL_LABELS[level]}
          </span>
        ))}
        {note && <span className={`rounded-md px-1.5 py-0.5 text-xs ${NEUTRAL_STYLE}`}>{note}</span>}
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 shadow-warm">
      <h3 className="mb-3 text-sm font-medium text-text-muted">
        Nutrition (per serving, estimated)
      </h3>
      {nutrition ? (
        <>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {MACROS.map(([key, unit, label]) => (
              <div key={key}>
                <div className="font-semibold text-text">{nutrition[key]}{unit}</div>
                <div className="text-text-muted">{label}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {nutrientLevels(nutrition).map(({ nutrient, value, level }) => {
              // Doubtful numbers can't be called OK
              const unsure = level === "ok" && warnings.length > 0;
              return (
                <span key={nutrient} className={`rounded-md px-2 py-1 text-xs font-medium ${unsure ? NEUTRAL_STYLE : LEVEL_STYLES[level]}`}>
                  {NUTRIENT_DISPLAY[nutrient].label}: {formatNutrient(nutrient, value)}
                  {!unsure && ` · ${LEVEL_LABELS[level]}`}
                </span>
              );
            })}
            <span className={`rounded-md px-2 py-1 text-xs ${NEUTRAL_STYLE}`}>
              Fiber: {nutrition.fiber}g
            </span>
          </div>
          {warnings.length > 0 && (
            <div className="mt-3 text-sm text-text-secondary">
              <p className="font-medium text-text">Check these numbers</p>
              <ul className="list-disc pl-5">
                {warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-text-secondary">No nutrition data</p>
      )}
    </div>
  );
}
