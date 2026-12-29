// Runs the real migration 022.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMigrationDb, id, runAs } from "./migrationDb";

const [HOME, OTHER, ADMIN, MEMBER, OUTSIDER, RECIPE, THEIR_RECIPE] = [1, 2, 3, 4, 5, 6, 7].map(id);
let db: PGlite;

beforeAll(async () => {
  db = await createMigrationDb(`
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE TABLE households (id uuid PRIMARY KEY, invite_code text NOT NULL DEFAULT 'old-code');
    ALTER TABLE household_members
      ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ADD role text NOT NULL DEFAULT 'member',
      ADD created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      ADD FOREIGN KEY (household_id) REFERENCES households ON DELETE CASCADE,
      ADD FOREIGN KEY (user_id) REFERENCES auth.users ON DELETE CASCADE;
    CREATE TABLE user_profiles (id uuid PRIMARY KEY, display_name text, active_household_id uuid);
    CREATE TABLE recipes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), household_id uuid, title text, description text, cuisine text,
      meal_type text, difficulty text, servings int, total_time_minutes int, ingredients jsonb, instructions jsonb,
      nutrition jsonb, dietary_flags jsonb, tags jsonb, image_url text, is_slow_cooker boolean, source_url text, source_name text);
    CREATE TABLE recipe_shares (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipe_id uuid NOT NULL, household_id uuid NOT NULL,
      created_by uuid NOT NULL, token text NOT NULL UNIQUE, view_count int NOT NULL DEFAULT 0,
      save_count int NOT NULL DEFAULT 0, revoked_at timestamptz);
    ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
    CREATE POLICY members ON recipes USING (household_id IN (SELECT user_household_ids()));
    ALTER TABLE recipe_shares ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Household members can select shares" ON recipe_shares FOR SELECT USING (household_id IN (SELECT user_household_ids()));
    CREATE POLICY "Household members can revoke shares" ON recipe_shares FOR UPDATE USING (household_id IN (SELECT user_household_ids()));
    CREATE POLICY "Members create their own shares" ON recipe_shares FOR INSERT
      WITH CHECK (household_id IN (SELECT user_household_ids()) AND created_by = auth.uid());
    -- The live policies before 022, recursion included
    ALTER TABLE household_members ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Members can view household members" ON household_members FOR SELECT USING (household_id IN (SELECT user_household_ids()));
    CREATE POLICY "Admins can insert members" ON household_members FOR INSERT
      WITH CHECK (household_id IN (SELECT household_id FROM household_members WHERE user_id = auth.uid() AND role = 'admin'));
    CREATE POLICY "Admins can update members" ON household_members FOR UPDATE
      USING (household_id IN (SELECT household_id FROM household_members WHERE user_id = auth.uid() AND role = 'admin'));
    CREATE POLICY "Admins can remove members" ON household_members FOR DELETE
      USING (household_id IN (SELECT household_id FROM household_members WHERE user_id = auth.uid() AND role = 'admin') OR user_id = auth.uid());
    GRANT ALL ON recipes, recipe_shares, household_members TO anon, authenticated;
    CREATE FUNCTION create_household_with_member(text, text) RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    CREATE FUNCTION join_household_by_code(text, text) RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    CREATE FUNCTION regenerate_invite_code(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
    CREATE FUNCTION get_shared_recipe(token_input text) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';
    CREATE FUNCTION save_shared_recipe(token_input text) RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';
    REVOKE ALL ON FUNCTION create_household_with_member, join_household_by_code, regenerate_invite_code, save_shared_recipe FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION create_household_with_member, join_household_by_code, regenerate_invite_code, save_shared_recipe TO anon, authenticated;

    INSERT INTO recipe_shares (recipe_id, household_id, created_by, token) VALUES
      ('${RECIPE}', '${OTHER}', '${OUTSIDER}', 'mismatched-before'), ('${RECIPE}', '${HOME}', '${ADMIN}', 'good-before');
    INSERT INTO recipes (id, household_id, title) VALUES ('${RECIPE}', '${HOME}', 'Chili');
  `, "022_sharing_and_membership.sql");
});
afterAll(() => db.close());

const before = new Map<string, boolean>();
beforeEach(async () => {
  if (before.size === 0) {
    for (const r of (await db.query<{ token: string; revoked_at: unknown }>("SELECT token, revoked_at FROM recipe_shares")).rows) {
      before.set(r.token, r.revoked_at !== null);
    }
  }
  await db.exec(`
    DELETE FROM recipe_shares; DELETE FROM recipes; DELETE FROM user_profiles; DELETE FROM households; DELETE FROM auth.users;
    INSERT INTO auth.users VALUES ('${ADMIN}'), ('${MEMBER}'), ('${OUTSIDER}');
    INSERT INTO households (id) VALUES ('${HOME}'), ('${OTHER}');
    INSERT INTO household_members (household_id, user_id, role) VALUES ('${HOME}', '${ADMIN}', 'admin'), ('${HOME}', '${MEMBER}', 'member'), ('${OTHER}', '${OUTSIDER}', 'admin');
    INSERT INTO user_profiles VALUES ('${ADMIN}', 'Sam', '${HOME}'), ('${MEMBER}', 'Alex', '${HOME}'), ('${OUTSIDER}', 'Pat', '${OTHER}');
    INSERT INTO recipes (id, household_id, title, tags) VALUES ('${RECIPE}', '${HOME}', 'Chili', '["spicy"]'), ('${THEIR_RECIPE}', '${OTHER}', 'Soup', NULL);
  `);
});

const share = (as: string, recipe: string, household: string, token: string) =>
  runAs(db, as, `INSERT INTO recipe_shares (recipe_id, household_id, created_by, token) VALUES ('${recipe}', '${household}', '${as}', '${token}')`);
const open = async (token: string) =>
  (await runAs(db, null, `SELECT get_shared_recipe('${token}') AS r`)).rows[0].r as null | { sharedBy: string | null; recipe: { title: string; tags: string[] } };
const remove = (as: string | null, user: string, household = HOME) =>
  runAs(db, as, `SELECT remove_household_member('${household}', '${user}') AS code`);
const roles = async (household = HOME) =>
  (await db.query("SELECT user_id, role FROM household_members WHERE household_id = $1 ORDER BY user_id", [household])).rows;
const inviteCode = async () => (await db.query<{ invite_code: string }>("SELECT invite_code FROM households WHERE id = $1", [HOME])).rows[0].invite_code;
const activeHousehold = async (user: string) =>
  (await db.query<{ active_household_id: string | null }>("SELECT active_household_id FROM user_profiles WHERE id = $1", [user])).rows[0].active_household_id;

describe("share links", () => {
  it("revokes only existing links filed under the wrong household", () => {
    expect(Object.fromEntries(before)).toEqual({ "mismatched-before": true, "good-before": false });
  });

  it("opens a real link signed out, with the sharer's name, and counts the view", async () => {
    await share(MEMBER, RECIPE, HOME, "t1");
    expect(await open("t1")).toMatchObject({ sharedBy: "Alex", recipe: { title: "Chili", tags: ["spicy"] } });
    expect((await db.query("SELECT view_count FROM recipe_shares")).rows).toEqual([{ view_count: 1 }]);
  });

  it("never shows an email address as the name", async () => {
    await db.exec(`UPDATE user_profiles SET display_name = 'alex@example.com' WHERE id = '${MEMBER}'`);
    await share(MEMBER, RECIPE, HOME, "t1");
    expect((await open("t1"))?.sharedBy).toBeNull();
  });

  it("can't be made for another household's recipe", async () => {
    await expect(share(OUTSIDER, RECIPE, OTHER, "x")).rejects.toThrow(/row-level security/);
    await expect(share(OUTSIDER, RECIPE, HOME, "x")).rejects.toThrow(/row-level security/);
  });

  it("neither opens nor saves when the link and recipe don't match", async () => {
    await db.exec(`INSERT INTO recipe_shares (recipe_id, household_id, created_by, token) VALUES ('${RECIPE}', '${OTHER}', '${OUTSIDER}', 'x')`);
    expect(await open("x")).toBeNull();
    await expect(runAs(db, OUTSIDER, "SELECT save_shared_recipe('x')")).rejects.toThrow(/no longer active/);
  });

  it("can be revoked by the household, and nothing else about it can change", async () => {
    await share(MEMBER, RECIPE, HOME, "t1");
    await expect(runAs(db, MEMBER, `UPDATE recipe_shares SET recipe_id = '${THEIR_RECIPE}'`)).rejects.toThrow(/permission denied/);
    await expect(runAs(db, MEMBER, "UPDATE recipe_shares SET token = 'mine'")).rejects.toThrow(/permission denied/);
    await runAs(db, OUTSIDER, "UPDATE recipe_shares SET revoked_at = now()"); // not theirs: changes nothing
    expect(await open("t1")).not.toBeNull();
    await runAs(db, ADMIN, "UPDATE recipe_shares SET revoked_at = now()");
    expect(await open("t1")).toBeNull();
  });

  it("copies a shared recipe into the other household", async () => {
    await share(MEMBER, RECIPE, HOME, "t1");
    const { rows } = await runAs(db, OUTSIDER, "SELECT save_shared_recipe('t1') AS r");
    expect(rows[0].r).toMatchObject({ existing: false });
    expect((await db.query("SELECT title FROM recipes WHERE household_id = $1 ORDER BY title", [OTHER])).rows).toEqual([{ title: "Chili" }, { title: "Soup" }]);
  });
});

describe("household admins", () => {
  /** The app's role change, sent by `as`; returns how many rows changed */
  const setRole = async (as: string, user: string, role: "admin" | "member") =>
    (await runAs(db, as, `UPDATE household_members SET role = '${role}' WHERE user_id = '${user}' RETURNING user_id`)).rows.length;

  it("can promote and demote (regression: policy recursion made this always fail)", async () => {
    expect(await setRole(ADMIN, MEMBER, "admin")).toBe(1);
    expect(await setRole(MEMBER, ADMIN, "member")).toBe(1);
    expect(await roles()).toEqual([{ user_id: ADMIN, role: "member" }, { user_id: MEMBER, role: "admin" }]);
  });

  it("are the only ones who can change roles, and only in their household", async () => {
    expect(await setRole(MEMBER, MEMBER, "admin")).toBe(0);
    expect(await setRole(OUTSIDER, MEMBER, "admin")).toBe(0);
    await expect(runAs(db, ADMIN, `UPDATE household_members SET household_id = '${OTHER}'`)).rejects.toThrow(/permission denied/);
  });

  it("can't add or remove members except through the functions", async () => {
    await expect(runAs(db, ADMIN, `INSERT INTO household_members (household_id, user_id) VALUES ('${HOME}', '${OUTSIDER}')`)).rejects.toThrow(/row-level security/);
    await runAs(db, ADMIN, `DELETE FROM household_members WHERE user_id = '${MEMBER}'`);
    expect(await roles()).toHaveLength(2);
  });

  it("stops the only admin stepping down or leaving", async () => {
    await expect(setRole(ADMIN, ADMIN, "member")).rejects.toThrow(/at least one admin/);
    await expect(remove(ADMIN, ADMIN)).rejects.toThrow(/at least one admin/);
    await expect(setRole(OUTSIDER, OUTSIDER, "member")).rejects.toThrow(/at least one admin/); // alone in the household
  });

  it("allows both once there is another admin", async () => {
    await setRole(ADMIN, MEMBER, "admin");
    await setRole(ADMIN, ADMIN, "member");
    await remove(ADMIN, ADMIN);
    expect(await roles()).toEqual([{ user_id: MEMBER, role: "admin" }]);
  });

  it("lets the last member leave, and a household be deleted", async () => {
    await remove(OUTSIDER, OUTSIDER, OTHER);
    expect(await roles(OTHER)).toEqual([]);
    await db.exec(`DELETE FROM households WHERE id = '${HOME}'`);
    expect(await roles()).toEqual([]);
  });

  it("passes the role on when the only admin's account is deleted", async () => {
    await db.exec(`DELETE FROM auth.users WHERE id = '${ADMIN}'`);
    expect(await roles()).toEqual([{ user_id: MEMBER, role: "admin" }]);
  });
});

describe("remove_household_member", () => {
  it("removes them, changes the invite code and clears their household", async () => {
    const code = (await remove(ADMIN, MEMBER)).rows[0].code;
    expect(code).toMatch(/^[0-9a-f]{12}$/);
    expect(await inviteCode()).toBe(code);
    expect(await roles()).toEqual([{ user_id: ADMIN, role: "admin" }]);
    expect(await activeHousehold(MEMBER)).toBeNull();
    expect(await activeHousehold(ADMIN)).toBe(HOME);
  });

  it("falls back to another household they belong to", async () => {
    await db.exec(`INSERT INTO household_members (household_id, user_id) VALUES ('${OTHER}', '${MEMBER}')`);
    await remove(ADMIN, MEMBER);
    expect(await activeHousehold(MEMBER)).toBe(OTHER);
  });

  it("lets a member leave, without telling them the new code", async () => {
    expect((await remove(MEMBER, MEMBER)).rows).toEqual([{ code: null }]);
    expect(await inviteCode()).not.toBe("old-code");
  });

  it("refuses members, outsiders and signed-out callers", async () => {
    await expect(remove(MEMBER, ADMIN)).rejects.toThrow(/Only household admins/);
    await expect(remove(OUTSIDER, MEMBER)).rejects.toThrow(/Only household admins/);
    await expect(remove(null, MEMBER)).rejects.toThrow(/permission denied/);
    await expect(remove(ADMIN, OUTSIDER)).rejects.toThrow(/Not a member/);
    expect(await inviteCode()).toBe("old-code");
    expect(await roles()).toHaveLength(2);
  });
});

it("keeps signed-out callers to the public share page", async () => {
  for (const call of ["create_household_with_member('', '')", "join_household_by_code('', '')", `regenerate_invite_code('${HOME}')`, "save_shared_recipe('')"]) {
    await expect(runAs(db, null, `SELECT ${call}`)).rejects.toThrow(/permission denied/);
  }
});
