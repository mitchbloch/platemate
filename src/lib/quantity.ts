// Serving counts and ingredient amounts, for showing a recipe at another size

export const MAX_SERVINGS = 100;

export function isServings(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SERVINGS;
}

const FRACTIONS: [number, string][] = [
  [0, ""], [1 / 8, "1/8"], [1 / 4, "1/4"], [1 / 3, "1/3"], [1 / 2, "1/2"], [2 / 3, "2/3"], [3 / 4, "3/4"], [1, ""],
];
/** Covers amounts stored as 0.33 or 0.67 */
const TOLERANCE = 0.02;

/** An amount as a cook would write it: 1.5 → "1 1/2", 0.67 → "2/3", 187.5 →
 *  "188". Amounts that aren't a kitchen fraction keep up to two decimals. */
export function formatAmount(quantity: number): string {
  if (quantity >= 100) return String(Math.round(quantity));
  const whole = Math.floor(quantity);
  const match = FRACTIONS.find(([value]) => Math.abs(quantity - whole - value) < TOLERANCE);
  if (match) {
    const [value, text] = match;
    const units = value === 1 ? whole + 1 : whole;
    // A real amount never shows as nothing
    if (units > 0 || text || quantity === 0) return [units || "", text].filter(Boolean).join(" ") || "0";
  }
  return String(Math.max(Math.round(quantity * 100) / 100, 0.01));
}
