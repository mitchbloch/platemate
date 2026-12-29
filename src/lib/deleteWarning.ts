/** Where a recipe is used: all of it goes when the recipe is deleted. */
export interface RecipeUsage {
  thisWeek: boolean;
  laterWeeks: number;
  pastWeeks: number;
  cooked: boolean;
  rated: boolean;
  shared: boolean;
}

const weeks = (count: number, which: string) => (count > 0 ? [`${count} ${which} ${count === 1 ? "week" : "weeks"}`] : []);
const list = new Intl.ListFormat("en-US");

/** What deleting a recipe also removes; empty when it is used nowhere. */
export function deleteWarning(usage: RecipeUsage): string {
  const plans = [
    ...(usage.thisWeek ? ["this week's plan"] : []),
    ...weeks(usage.laterWeeks, "later"),
    ...weeks(usage.pastWeeks, "past"),
  ];
  const records = [...(usage.cooked ? ["cook history"] : []), ...(usage.rated ? ["ratings"] : [])];
  const sentences: string[] = [];
  if (plans.length > 0) {
    sentences.push(`Also removes it from ${list.format(plans)}${records.length > 0 ? `, along with its ${list.format(records)}` : ""}.`);
  } else if (records.length > 0) {
    sentences.push(`Also removes its ${list.format(records)}.`);
  }
  if (usage.shared) sentences.push("Its shared link stops working.");
  return sentences.join(" ");
}
