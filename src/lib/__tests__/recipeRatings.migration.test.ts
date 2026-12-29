// Runs the real migration 021.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMigrationDb, id, runAs } from "./migrationDb";

const [OURS, THEIRS, ME, PARTNER, OUTSIDER, RECIPE] = [1, 2, 3, 4, 5, 6].map(id);
let db: PGlite;

beforeAll(async () => {
  db = await createMigrationDb(`
    CREATE TABLE recipes (id uuid PRIMARY KEY, household_id uuid);
    ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
    CREATE POLICY members ON recipes FOR SELECT USING (household_id IN (SELECT user_household_ids()));
    GRANT SELECT ON recipes TO authenticated;
    CREATE FUNCTION update_updated_at() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
    INSERT INTO recipes VALUES ('${RECIPE}', '${OURS}');
  `, "021_recipe_ratings.sql");
});
beforeEach(() => db.exec(`
  DELETE FROM household_members;
  INSERT INTO household_members VALUES ('${OURS}', '${ME}'), ('${OURS}', '${PARTNER}'), ('${THEIRS}', '${OUTSIDER}');
`));
afterAll(() => db.close());

/** The app's upsert, sent by `as` */
const rate = (as: string | null, stars: number, { user = as, household = OURS } = {}) =>
  runAs(db, as, `
    INSERT INTO recipe_ratings (recipe_id, user_id, household_id, rating)
    VALUES ('${RECIPE}', '${user}', '${household}', ${stars})
    ON CONFLICT (recipe_id, user_id) DO UPDATE SET rating = excluded.rating, household_id = excluded.household_id`);
const all = async () => (await db.query("SELECT user_id, rating FROM recipe_ratings ORDER BY user_id")).rows;

describe("recipe_ratings access", () => {
  it("keeps one rating per person and shows both to the household only", async () => {
    await rate(ME, 4);
    await rate(ME, 5);
    await rate(PARTNER, 3);
    expect((await runAs(db, ME, "SELECT rating FROM recipe_ratings ORDER BY rating")).rows).toEqual([{ rating: 3 }, { rating: 5 }]);
    expect((await runAs(db, OUTSIDER, "SELECT * FROM recipe_ratings")).rows).toEqual([]);
    await expect(runAs(db, null, "SELECT * FROM recipe_ratings")).rejects.toThrow("permission denied");
  });

  it("refuses ratings from outside the household, as someone else, or out of range", async () => {
    await expect(rate(OUTSIDER, 1)).rejects.toThrow("row-level security");
    await expect(rate(OUTSIDER, 1, { household: THEIRS })).rejects.toThrow("row-level security");
    await expect(rate(ME, 1, { user: PARTNER })).rejects.toThrow("row-level security");
    await expect(rate(ME, 6)).rejects.toThrow("check constraint");
  });

  it("lets you change and clear only your own", async () => {
    await rate(ME, 5);
    await rate(PARTNER, 3);
    await runAs(db, ME, `UPDATE recipe_ratings SET rating = 1 WHERE user_id = '${PARTNER}'`);
    await runAs(db, ME, "DELETE FROM recipe_ratings");
    expect(await all()).toEqual([{ user_id: PARTNER, rating: 3 }]);
  });

  it("drops a person's ratings when they leave the household", async () => {
    await rate(ME, 5);
    await rate(PARTNER, 1);
    await db.exec(`DELETE FROM household_members WHERE user_id = '${PARTNER}'`);
    expect(await all()).toEqual([{ user_id: ME, rating: 5 }]);
  });
});
