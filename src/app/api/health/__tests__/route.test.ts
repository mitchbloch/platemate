import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RECIPE_MODEL } from "@/lib/models";

const KEY = "test-health-key";
const state = vi.hoisted(() => ({
  supabaseError: null as null | { message: string },
  anthropicError: null as null | Error,
  models: [] as string[],
  supabaseCalls: 0,
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    models = {
      retrieve: async (id: string) => {
        state.models.push(id);
        if (state.anthropicError) throw state.anthropicError;
        return { id };
      },
    };
  },
}));
vi.mock("@/lib/supabase/anon", () => ({
  createAnonClient: () => ({
    rpc: () => ({
      abortSignal: async () => {
        state.supabaseCalls++;
        return { data: null, error: state.supabaseError };
      },
    }),
  }),
}));

import { GET } from "../route";

const get = (key?: string) =>
  GET(new NextRequest("http://localhost/api/health", { headers: key === undefined ? {} : { "x-health-key": key } }));

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv("HEALTH_CHECK_KEY", KEY);
  state.supabaseError = null;
  state.anthropicError = null;
  state.models = [];
  state.supabaseCalls = 0;
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  it("reports both services working", async () => {
    const res = await get(KEY);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, supabase: true, anthropic: true });
    expect(state.models).toEqual([RECIPE_MODEL]);
    expect(state.supabaseCalls).toBe(1);
  });

  it.each([["no key", undefined], ["an empty key", ""], ["a wrong key", "nope"], ["part of the key", KEY.slice(0, -1)]])(
    "refuses %s without calling anything",
    async (_, key) => {
      const res = await get(key);
      expect(res.status).toBe(401);
      expect(state.models).toEqual([]);
      expect(state.supabaseCalls).toBe(0);
    },
  );

  it("refuses everyone when no key is configured", async () => {
    vi.stubEnv("HEALTH_CHECK_KEY", "");
    expect((await get("")).status).toBe(503);
    expect(state.supabaseCalls).toBe(0);
  });

  it("says which service failed, with the detail only in the logs", async () => {
    state.anthropicError = new Error("model: claude-old not found");
    const anthropicDown = await get(KEY);
    expect(anthropicDown.status).toBe(503);
    expect(await anthropicDown.json()).toEqual({ ok: false, supabase: true, anthropic: false });
    expect(log).toHaveBeenCalledWith("[health] anthropic", state.anthropicError);

    state.anthropicError = null;
    state.supabaseError = { message: "connection refused" };
    const supabaseDown = await get(KEY);
    expect(supabaseDown.status).toBe(503);
    expect(await supabaseDown.json()).toEqual({ ok: false, supabase: false, anthropic: true });
  });
});
