// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createMigrationDb, id } from "./migrationDb";

const setup = `
  CREATE TABLE grocery_lists (id uuid PRIMARY KEY, household_id uuid);
  CREATE TABLE grocery_list_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), grocery_list_id uuid NOT NULL, name text NOT NULL, is_manual boolean NOT NULL DEFAULT false);
  CREATE TABLE meal_plan_recipes (
    id uuid PRIMARY KEY, meal_plan_id uuid NOT NULL, recipe_id uuid NOT NULL, servings_override integer);
  INSERT INTO grocery_list_items (grocery_list_id, name) VALUES ('${id(1)}', 'Onion'), ('${id(1)}', 'Onion');
  INSERT INTO meal_plan_recipes VALUES
    ('${id(11)}', '${id(1)}', '${id(5)}', NULL),
    ('${id(12)}', '${id(1)}', '${id(5)}', 4),
    ('${id(13)}', '${id(1)}', '${id(6)}', NULL),
    ('${id(14)}', '${id(1)}', '${id(6)}', NULL),
    ('${id(15)}', '${id(2)}', '${id(5)}', NULL);
`;

describe("migration 024", () => {
  it("keeps one of each planned recipe, the one with chosen servings first", async () => {
    const db = await createMigrationDb(setup, "024_grocery_sync.sql");
    const { rows } = await db.query<{ id: string }>("SELECT id FROM meal_plan_recipes ORDER BY id");
    expect(rows.map((r) => r.id)).toEqual([id(12), id(13), id(15)]);
    await expect(db.query(`INSERT INTO meal_plan_recipes VALUES ('${id(16)}', '${id(1)}', '${id(5)}', 2)`)).rejects.toMatchObject({ code: "23505" });
  });

  it("leaves existing items alone, and allows one row per ingredient from now on", async () => {
    const db = await createMigrationDb(setup, "024_grocery_sync.sql");
    expect((await db.query("SELECT match_key, recipe_quantity, recipe_unit, plus_some FROM grocery_list_items")).rows).toEqual(
      Array(2).fill({ match_key: null, recipe_quantity: null, recipe_unit: null, plus_some: false }),
    );
    // How the version before this one adds rows
    await db.query(`INSERT INTO grocery_list_items (grocery_list_id, name) VALUES ('${id(1)}', 'Onion')`);
    // How this one does
    const add = `INSERT INTO grocery_list_items (grocery_list_id, name, match_key) VALUES ('${id(1)}', 'Onion', 'onion|')`;
    await db.query(add);
    await db.query(`${add} ON CONFLICT (grocery_list_id, match_key) DO NOTHING`);
    await expect(db.query(add)).rejects.toMatchObject({ code: "23505" });
    expect((await db.query("SELECT count(*)::int AS n FROM grocery_list_items")).rows).toEqual([{ n: 4 }]);
  });
});
