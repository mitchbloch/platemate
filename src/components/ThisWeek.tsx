import Link from "next/link";
import type { HomeData } from "@/lib/home";
import { MEAL_TYPE_LABELS } from "@/lib/types";
import { formatWeekLabel, shiftWeek } from "@/lib/weekDates";
import WeekLink from "./WeekLink";

const card = "rounded-2xl border border-border bg-surface p-5 shadow-warm";
const cardTitle = "font-display text-lg font-semibold text-text";
const action = "mt-3 inline-flex min-h-11 items-center text-sm font-medium text-primary transition-colors hover:text-primary-dark";

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

const FIRST_STEPS = [
  { href: "/recipes/add", title: "Import a recipe", text: "Paste a link, some text or a screenshot." },
  { href: "/plan", title: "Plan your week", text: "Pick the meals you want to cook." },
  { href: "/grocery", title: "Make the grocery list", text: "It adds up the ingredients, and you both tick them off." },
];

export default function ThisWeek({ home }: { home: HomeData }) {
  return home.hasRecipes ? <WeekOverview home={home} /> : <FirstSteps />;
}

function FirstSteps() {
  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight text-text">Welcome to Platemate</h1>
      <p className="mt-2 text-text-secondary">Three steps to your first week:</p>
      <ol className="mt-6 space-y-3">
        {FIRST_STEPS.map(({ href, title, text }, i) => (
          <li key={href}>
            <Link href={href} className={`${card} card-hover flex items-center gap-4`}>
              <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light font-semibold text-primary-dark">
                {i + 1}
              </span>
              <span>
                <span className="block font-medium text-text">{title}</span>
                <span className="block text-sm text-text-secondary">{text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}

function WeekOverview({ home }: { home: HomeData }) {
  const { weekStart, defaultWeek, meals, shopping, nextWeekMeals } = home;
  return (
    <>
      <h1 className="font-display text-3xl font-semibold tracking-tight text-text">This week</h1>
      <p className="mt-1 text-text-secondary">{formatWeekLabel(weekStart)}</p>

      <div className="mt-6 grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        <section aria-labelledby="home-meals" className={card}>
          <h2 id="home-meals" className={cardTitle}>Meals</h2>
          {meals.length === 0 ? (
            <p className="mt-2 text-sm text-text-secondary">Nothing planned for this week.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border-light">
              {meals.map(({ id, recipe, mealType, servingsOverride }) => (
                <li key={id}>
                  <Link
                    href={`/recipes/${recipe.id}?from=${encodeURIComponent("/")}${servingsOverride ? `&servings=${servingsOverride}` : ""}`}
                    className="group flex min-h-12 flex-col justify-center py-2"
                  >
                    <span className="font-medium text-text transition-colors group-hover:text-primary">{recipe.title}</span>
                    <span className="text-sm text-text-secondary">
                      {[
                        MEAL_TYPE_LABELS[mealType],
                        recipe.totalTimeMinutes ? `${recipe.totalTimeMinutes} min` : null,
                        count(servingsOverride ?? recipe.servings, "serving"),
                      ].filter(Boolean).join(" · ")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <WeekLink href="/plan" week={weekStart} defaultWeek={defaultWeek} className={action}>
            {meals.length === 0 ? "Plan this week" : "Open the plan"} &rarr;
          </WeekLink>
        </section>

        <div className="space-y-5">
          <Shopping shopping={shopping} weekStart={weekStart} defaultWeek={defaultWeek} />

          {shopping.completed && (
            <section aria-labelledby="home-next" className={card}>
              <h2 id="home-next" className={cardTitle}>Next week</h2>
              <p className="mt-2 text-sm text-text-secondary">
                {nextWeekMeals > 0 ? `${count(nextWeekMeals, "meal")} planned.` : "Nothing planned yet."}
              </p>
              <WeekLink href="/plan" week={shiftWeek(weekStart, 1)} defaultWeek={defaultWeek} className={action}>
                {nextWeekMeals > 0 ? "Open next week" : "Plan next week"} &rarr;
              </WeekLink>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Shopping({ shopping: { checked, total, completed, list }, weekStart, defaultWeek }: {
  shopping: HomeData["shopping"];
  weekStart: string;
  defaultWeek: string;
}) {
  const note = completed
    ? "This week's shop is done."
    : list === "missing"
      ? "This week's meals aren't on the list yet."
      : list === "outdated"
        ? "The plan changed since the list was made."
        : total === 0 ? "Nothing on the list yet." : null;
  const label = completed
    ? "See the list"
    : list === "missing" ? "Make the list" : list === "outdated" ? "Update the list" : "Open the list";
  return (
    <section aria-labelledby="home-shopping" className={card}>
      <h2 id="home-shopping" className={cardTitle}>Shopping</h2>
      {note && <p className="mt-2 text-sm text-text-secondary">{note}</p>}
      {!completed && total > 0 && (
        <>
          <p className="mt-2 text-sm font-medium text-text">{checked} of {total} checked</p>
          <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-full bg-border-light">
            <div className="h-full rounded-full bg-accent" style={{ width: `${(checked / total) * 100}%` }} />
          </div>
        </>
      )}
      <WeekLink href="/grocery" week={weekStart} defaultWeek={defaultWeek} className={action}>
        {label} &rarr;
      </WeekLink>
    </section>
  );
}
