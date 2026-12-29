// An in-memory Postgres with stand-ins for the parts of Supabase that
// household access rules rely on. New tables get no API access by default,
// like the live project since 2026-10-30.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

/** A readable fixed uuid: id(3) ends in ...03 */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export async function createMigrationDb(setup: string, migration: string): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE household_members (household_id uuid, user_id uuid, UNIQUE (household_id, user_id));
    CREATE FUNCTION user_household_ids() RETURNS SETOF uuid
      LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS
      $$ SELECT household_id FROM household_members WHERE user_id = auth.uid() $$;
    ${setup}
  `);
  await db.exec(readFileSync(path.resolve(__dirname, "../../../supabase/migrations", migration), "utf8"));
  return db;
}

/** Run one statement as a signed-in person, or signed out for null. */
export async function runAs(db: PGlite, userId: string | null, sql: string) {
  await db.exec(`SELECT set_config('test.uid', '${userId ?? ""}', false); SET ROLE ${userId ? "authenticated" : "anon"};`);
  try {
    return await db.query<Record<string, unknown>>(sql);
  } finally {
    await db.exec("RESET ROLE");
  }
}
