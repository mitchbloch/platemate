// Runs the real migration in an in-memory Postgres, with the parts of
// Supabase it relies on (roles, auth.users, auth.uid()) stubbed.
// PGlite has a single connection, so the lock against simultaneous calls
// can't be exercised here.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATION = path.resolve(__dirname, "../../../supabase/migrations/020_ai_usage_quota.sql");
const USER_A = "00000000-0000-4000-8000-00000000000a";
const USER_B = "00000000-0000-4000-8000-00000000000b";
const USER_C = "00000000-0000-4000-8000-00000000000c";

let db: PGlite;

/** Run `sql` the way PostgREST would: as a role, with the caller's user id */
async function as<T>(role: "anon" | "authenticated", userId: string | null, sql: string): Promise<T[]> {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);");
  }
}

async function consume(userId: string, kind: string): Promise<string> {
  const [row] = await as<{ result: string }>("authenticated", userId, `SELECT public.consume_ai_quota('${kind}') AS result`);
  return row.result;
}

/** Record past calls directly, as the table owner */
async function seed(userId: string, kind: string, count: number, age = "1 hour") {
  await db.exec(`INSERT INTO ai_usage_events (user_id, kind, created_at)
    SELECT '${userId}', '${kind}', now() - interval '${age}' FROM generate_series(1, ${count})`);
}

async function total(): Promise<number> {
  return (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM ai_usage_events")).rows[0].n;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    -- Supabase's defaults: new tables and functions are granted to both roles
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    INSERT INTO auth.users VALUES ('${USER_A}'), ('${USER_B}'), ('${USER_C}');
  `);
  await db.exec(readFileSync(MIGRATION, "utf8"));
});
beforeEach(() => db.exec("DELETE FROM ai_usage_events"));
afterAll(() => db.close());

describe("consume_ai_quota", () => {
  it("records each allowed attempt", async () => {
    expect(await consume(USER_A, "import")).toBe("ok");
    expect(await consume(USER_A, "generate")).toBe("ok");
    const { rows } = await db.query("SELECT user_id, kind FROM ai_usage_events ORDER BY id");
    expect(rows).toEqual([{ user_id: USER_A, kind: "import" }, { user_id: USER_A, kind: "generate" }]);
  });

  it.each([["import", 40], ["generate", 100]])("allows exactly the daily number of %s calls (%i)", async (kind, limit) => {
    await seed(USER_A, kind, limit - 1);
    expect(await consume(USER_A, kind)).toBe("ok");
    expect(await consume(USER_A, kind)).toBe("user_limit");
    expect(await total()).toBe(limit); // the refused attempt isn't recorded
  });

  it("counts each user and each kind separately", async () => {
    await seed(USER_A, "import", 40);
    expect(await consume(USER_A, "import")).toBe("user_limit");
    expect(await consume(USER_A, "generate")).toBe("ok");
    expect(await consume(USER_B, "import")).toBe("ok");
  });

  it("stops everyone at 300 calls across all users and kinds", async () => {
    await seed(USER_A, "generate", 100);
    await seed(USER_A, "import", 40);
    await seed(USER_B, "generate", 100);
    await seed(USER_B, "import", 40);
    await seed(USER_C, "generate", 19);
    expect(await consume(USER_C, "import")).toBe("ok"); // the 300th
    expect(await consume(USER_C, "import")).toBe("global_limit");
    expect(await total()).toBe(300);
  });

  it("forgets calls after 24 hours and deletes them after 30 days", async () => {
    await seed(USER_A, "import", 40, "25 hours");
    await seed(USER_B, "import", 5, "31 days");
    expect(await consume(USER_A, "import")).toBe("ok");
    expect(await total()).toBe(41);
  });

  it("rejects an unknown kind and a caller with no user", async () => {
    await expect(consume(USER_A, "other")).rejects.toThrow(/Unknown kind/);
    await expect(as("authenticated", null, "SELECT public.consume_ai_quota('import')")).rejects.toThrow(/Not authenticated/);
    expect(await total()).toBe(0);
  });

  it("can't be called signed out", async () => {
    await expect(as("anon", null, "SELECT public.consume_ai_quota('import')")).rejects.toThrow(/permission denied/);
  });

  it.each([
    ["read", "SELECT * FROM public.ai_usage_events"],
    ["reset", "DELETE FROM public.ai_usage_events"],
    ["backdate", "UPDATE public.ai_usage_events SET created_at = now() - interval '2 days'"],
    ["forge", `INSERT INTO public.ai_usage_events (user_id, kind) VALUES ('${USER_B}', 'import')`],
  ])("doesn't let users %s the counts", async (_, sql) => {
    await seed(USER_A, "import", 3);
    await expect(as("authenticated", USER_A, sql)).rejects.toThrow(/permission denied/);
    expect(await total()).toBe(3);
  });
});
