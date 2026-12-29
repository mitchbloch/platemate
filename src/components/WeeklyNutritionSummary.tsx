import {
  NUTRIENT_DISPLAY,
  formatNutrient,
  weeklyNutritionSummary,
  type PlannedNutrition,
  type WeeklyNutrient,
} from "@/lib/nutrition";

const STATUS: Record<WeeklyNutrient["status"], { label: string; style: string }> = {
  ok: { label: "OK", style: "bg-accent-light text-accent" },
  close: { label: "Close", style: "bg-gold-light text-gold" },
  over: { label: "Over", style: "bg-danger-light text-danger" },
};

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** One person's share of the planned meals against the budget for them.
 *  `condensed` is the one-line version shown while picking meals. */
export default function WeeklyNutritionSummary({ meals, householdSize, condensed = false }: {
  meals: PlannedNutrition[];
  householdSize: number;
  condensed?: boolean;
}) {
  const { nutrients, counted, unknownServings } = weeklyNutritionSummary(meals, householdSize);
  if (counted === 0) return null;

  if (condensed) {
    return (
      <div role="group" aria-label="This week per person" className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs shadow-warm">
        <span className="text-text-muted">Per person</span>
        {nutrients.map(({ nutrient, perPerson, status }) => (
          <span key={nutrient} className={`rounded-md px-1.5 py-0.5 font-medium ${STATUS[status].style}`}>
            {NUTRIENT_DISPLAY[nutrient].short} {formatNutrient(nutrient, perPerson)} · {STATUS[status].label}
          </span>
        ))}
        {counted < meals.length && <span className="text-text-muted">{counted} of {meals.length} meals</span>}
      </div>
    );
  }

  return (
    <section aria-label="Weekly nutrition" className="rounded-2xl border border-border bg-surface p-4 shadow-warm">
      <h3 className="text-sm font-medium text-text-muted">
        This week per person, from {plural(counted, "planned meal")}
      </h3>
      {counted < meals.length && (
        <p className="mt-1 text-xs text-text-muted">
          ({counted} of {meals.length} meals have nutrition data)
        </p>
      )}

      <ul className="mt-3 space-y-2 text-sm">
        {nutrients.map(({ nutrient, perPerson, budget, status, highPortions }) => {
          const portions = Math.round(highPortions * 10) / 10;
          return (
            <li key={nutrient} className="flex items-start justify-between gap-3">
              <div>
                <span className="font-medium text-text">{NUTRIENT_DISPLAY[nutrient].label}</span>{" "}
                <span className="text-text-secondary">≈ {formatNutrient(nutrient, perPerson)}</span>
                <div className="text-xs text-text-muted">
                  Budget {formatNutrient(nutrient, budget)}
                  {portions > 0 && ` · includes ${plural(portions, "high portion")}`}
                </div>
              </div>
              <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${STATUS[status].style}`}>
                {STATUS[status].label}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-xs text-text-muted">
        Estimates, assuming {householdSize === 1 ? "one person eats" : `${householdSize} people eat`} every serving
        (change this in Settings). The budget covers only these meals, at 40% of a daily limit per portion.
        {unknownServings > 0 && ` ${plural(unknownServings, "meal")} without a serving count, taken as one portion each.`}
      </p>
    </section>
  );
}
