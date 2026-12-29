// Runs the real migration 019, with Supabase's realtime schema stubbed.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMigrationDb, id, runAs } from "./migrationDb";

const [OURS, THEIRS, ME, OUTSIDER, LIST] = [1, 2, 3, 4, 5].map(id);
const TOPIC = `grocery-live:${LIST}`;
let db: PGlite;

beforeAll(async () => {
  db = await createMigrationDb(`
    CREATE SCHEMA realtime;
    CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('test.topic', true), '') $$;
    CREATE TABLE realtime.messages (extension text);
    ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
    CREATE TABLE grocery_lists (id uuid PRIMARY KEY, household_id uuid);
    ALTER TABLE grocery_lists ENABLE ROW LEVEL SECURITY;
    CREATE POLICY members ON grocery_lists FOR SELECT USING (household_id IN (SELECT user_household_ids()));
    GRANT USAGE ON SCHEMA realtime TO anon, authenticated;
    GRANT SELECT, INSERT ON realtime.messages TO anon, authenticated;
    GRANT SELECT ON grocery_lists TO anon, authenticated;
    INSERT INTO household_members VALUES ('${OURS}', '${ME}'), ('${THEIRS}', '${OUTSIDER}');
    INSERT INTO grocery_lists VALUES ('${LIST}', '${OURS}');
    INSERT INTO realtime.messages VALUES ('broadcast');
  `, "019_grocery_live_channel.sql");
});
afterAll(() => db.close());

async function access(userId: string | null, topic: string, extension = "broadcast") {
  await db.exec(`SELECT set_config('test.topic', '${topic}', false)`);
  const receive = (await runAs(db, userId, "SELECT 1 FROM realtime.messages")).rows.length > 0;
  const send = await runAs(db, userId, `INSERT INTO realtime.messages VALUES ('${extension}')`).then(() => true, () => false);
  return { receive, send };
}

describe("grocery live channel access", () => {
  it("lets a household member send and receive", async () => {
    expect(await access(ME, TOPIC)).toEqual({ receive: true, send: true });
  });

  it.each([
    ["another household", OUTSIDER, TOPIC],
    ["someone signed out", null, TOPIC],
    ["a list that doesn't exist", ME, `grocery-live:${id(9)}`],
    ["a topic that isn't a list", ME, "grocery-live:nope"],
  ])("refuses %s", async (_name, user, topic) => {
    expect(await access(user, topic)).toEqual({ receive: false, send: false });
  });

  it("allows check-offs only, not presence", async () => {
    expect((await access(ME, TOPIC, "presence")).send).toBe(false);
  });
});
