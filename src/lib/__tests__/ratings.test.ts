import { describe, expect, it } from "vitest";
import { averageRatings, formatRating, isRating, matchesRatingFilter, parseRatingFilter } from "../ratings";

describe("ratings", () => {
  it("accepts whole stars from 1 to 5", () => {
    expect([1, 5].every(isRating)).toBe(true);
    for (const bad of [0, 6, 2.5, "4", null, undefined, NaN]) expect(isRating(bad)).toBe(false);
  });
  it("averages per recipe", () => {
    expect(averageRatings([{ recipeId: "a", rating: 5 }, { recipeId: "a", rating: 4 }, { recipeId: "b", rating: 2 }])).toEqual({ a: 4.5, b: 2 });
  });
  it("formats whole and part stars", () => {
    expect([formatRating(4), formatRating(4.5), formatRating(11 / 3)]).toEqual(["4", "4.5", "3.7"]);
  });
  it("filters on the true average, not the rounded label", () => {
    expect(matchesRatingFilter(3.97, "4")).toBe(false);
    expect(matchesRatingFilter(4, "4")).toBe(true);
    expect(matchesRatingFilter(undefined, "3")).toBe(false);
    expect(matchesRatingFilter(undefined, "none")).toBe(true);
    expect(matchesRatingFilter(1, "none")).toBe(false);
  });
  it("falls back to any rating for unknown URL values", () => {
    expect(["4", "none", "5", "toString", "", null].map(parseRatingFilter)).toEqual(["4", "none", "all", "all", "all", "all"]);
  });
});
