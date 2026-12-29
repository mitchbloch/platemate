// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createMigrationDb } from "./migrationDb";

describe("migration 023", () => {
  it("defaults existing rows and accepts 1 to 12 people", async () => {
    const db = await createMigrationDb(
      "CREATE TABLE households (id int); CREATE TABLE recipes (id int); INSERT INTO households VALUES (1); INSERT INTO recipes VALUES (1);",
      "023_nutrition_accuracy.sql",
    );
    expect((await db.query("SELECT household_size FROM households")).rows).toEqual([{ household_size: 2 }]);
    expect((await db.query("SELECT nutrition_stale FROM recipes")).rows).toEqual([{ nutrition_stale: false }]);
    await db.query("UPDATE households SET household_size = 12");
    await expect(db.query("UPDATE households SET household_size = 0")).rejects.toThrow(/check constraint/);
    await expect(db.query("UPDATE households SET household_size = 13")).rejects.toThrow(/check constraint/);
  });
});
