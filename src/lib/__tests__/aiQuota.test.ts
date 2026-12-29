import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  result: { data: null, error: null } as { data: unknown; error: unknown },
  calls: [] as unknown[][],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: async (...args: unknown[]) => { state.calls.push(args); return state.result; } }),
}));

import { consumeAiQuota } from "../aiQuota";

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.calls = [];
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("consumeAiQuota", () => {
  it("lets the call go ahead and counts it under its kind", async () => {
    state.result = { data: "ok", error: null };
    expect(await consumeAiQuota("generate")).toBeNull();
    expect(state.calls).toEqual([["consume_ai_quota", { p_kind: "generate" }]]);
  });

  it("explains the user's own limit for each kind", async () => {
    state.result = { data: "user_limit", error: null };
    expect(await consumeAiQuota("import")).toMatch(/import limit/);
    expect(await consumeAiQuota("generate")).toMatch(/recipe generation/);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("explains and logs the limit for all users", async () => {
    state.result = { data: "global_limit", error: null };
    expect(await consumeAiQuota("import")).toMatch(/Platemate has reached its limit/);
    expect(errorLog).toHaveBeenCalledOnce();
  });

  it("throws when the check fails, keeping database detail out of the message", async () => {
    const cause = { message: "function consume_ai_quota does not exist" };
    state.result = { data: null, error: cause };
    const err = await consumeAiQuota("import").catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toMatch(/consume_ai_quota/);
    expect((err as Error).cause).toBe(cause);
  });

  it("throws on an answer it doesn't know", async () => {
    state.result = { data: null, error: null };
    await expect(consumeAiQuota("import")).rejects.toThrow(/Couldn't check your daily limit/);
  });
});
