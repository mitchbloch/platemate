import { describe, expect, it } from "vitest";
import { GROCERY_CATEGORY_ORDER } from "../categoryMap";
import { sectionOrder, toStoredSections } from "../grocerySections";

const names = (...list: unknown[]) => list.map((name) => ({ name, ingredientTypes: [] }));

describe("sectionOrder", () => {
  it("keeps the stored order", () => {
    expect(sectionOrder(names("Frozen", "Other", "Pantry", "Dairy", "Produce", "Protein"))).toEqual(["Frozen", "Other", "Pantry", "Dairy", "Produce", "Protein"]);
  });

  it("puts Frozen before Other for a household from before it was a section", () => {
    expect(sectionOrder(names("Produce", "Protein", "Dairy", "Pantry", "Other"))).toEqual(["Produce", "Protein", "Dairy", "Pantry", "Frozen", "Other"]);
    expect(sectionOrder(names("Other", "Produce", "Protein", "Dairy", "Pantry"))).toEqual(["Frozen", "Other", "Produce", "Protein", "Dairy", "Pantry"]);
  });

  it("ignores renamed, repeated and broken entries, but never loses a section", () => {
    const order = sectionOrder([...names("Snacks", "produce", "Produce", null), null, "Dairy", {}]);
    expect(order[0]).toBe("Produce");
    expect([...order].sort()).toEqual([...GROCERY_CATEGORY_ORDER].sort());
  });

  it("is the default when nothing usable is stored", () => {
    for (const stored of [undefined, null, [], {}, "Dairy"]) expect(sectionOrder(stored)).toEqual(GROCERY_CATEGORY_ORDER);
  });

  it("survives being stored", () => {
    const order = [...GROCERY_CATEGORY_ORDER].reverse();
    const stored = toStoredSections(order);
    expect(sectionOrder(stored)).toEqual(order);
    expect(stored.find((s) => s.name === "Protein")!.ingredientTypes).toEqual(["meat", "seafood"]);
    expect(stored.flatMap((s) => s.ingredientTypes)).toHaveLength(11);
  });
});
