import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; user_metadata: Record<string, unknown> },
  failure: null as unknown,
  rpc: [] as unknown[][],
}));
const act = vi.hoisted(() => (value: unknown) => async () => {
  if (state.failure) throw state.failure;
  return value;
});
vi.mock("@/lib/supabase/auth", () => ({ getUser: async () => state.user }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: async (...args: unknown[]) => { state.rpc.push(args); return { data: "h1", error: null }; } }),
}));
vi.mock("@/lib/household", () => ({
  NotAllowedError: class NotAllowedError extends Error {},
  getHousehold: async () => ({ id: "h1" }),
  updateHouseholdPreferences: act(undefined),
  updateMemberRole: act(undefined),
  removeMember: act("newcode"),
  regenerateInviteCode: act("newcode"),
}));

import { NotAllowedError } from "@/lib/household";
import { POST as create } from "../route";
import { POST as join } from "../join/route";
import { PATCH as preferences } from "../[id]/preferences/route";
import { POST as inviteCode } from "../[id]/invite-code/route";
import { DELETE as remove, PATCH as changeRole } from "../[id]/members/[userId]/route";

const request = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/households", { method, body: body ? JSON.stringify(body) : undefined });
const member = { params: Promise.resolve({ id: "h1", userId: "u2" }) };
const household = { params: Promise.resolve({ id: "h1" }) };
const routes = {
  "change a role": () => changeRole(request("PATCH", { role: "admin" }), member),
  "remove a member": () => remove(request("DELETE"), member),
  "change the invite code": () => inviteCode(request("POST"), household),
  "change preferences": () => preferences(request("PATCH", { name: "X" }), household),
};

beforeEach(() => {
  state.user = { id: "u1", email: "sam@example.com", user_metadata: {} };
  state.failure = null;
  state.rpc = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe.each(Object.entries(routes))("%s", (_, call) => {
  it("needs a signed-in user", async () => {
    state.user = null;
    expect((await call()).status).toBe(401);
  });

  it.each([
    ["no row changed", () => new NotAllowedError()],
    ["the function refused", () => ({ code: "42501", message: "Only household admins can remove members" })],
    ["the older function refused", () => ({ code: "P0001", message: "Only household admins can regenerate the invite code" })],
  ])("is a 403 for non-admins (%s)", async (_, failure) => {
    state.failure = failure();
    const res = await call();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Only household admins can do that" });
  });

  it("hides unexpected database errors", async () => {
    state.failure = { code: "XX000", message: "relation secret_table is broken" };
    const res = await call();
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/secret_table/);
  });
});

describe("member routes", () => {
  it("explain why the only admin can't step down", async () => {
    state.failure = { code: "23514", message: "A household needs at least one admin" };
    const res = await routes["change a role"]();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "A household needs at least one admin" });
  });

  it("say when the person is already gone", async () => {
    state.failure = { code: "P0002", message: "Not a member of this household" };
    expect((await routes["remove a member"]()).status).toBe(404);
  });

  it("make the app look for a household again after someone leaves, and only then", async () => {
    const kept = (await routes["remove a member"]()).cookies.get("platemate-has-household");
    expect(kept).toBeUndefined();
    const left = await remove(request("DELETE"), { params: Promise.resolve({ id: "h1", userId: "u1" }) });
    expect(left.cookies.get("platemate-has-household")).toMatchObject({ value: "", expires: new Date(0) });
  });

  it("return the new invite code", async () => {
    expect(await (await routes["remove a member"]()).json()).toEqual({ success: true, inviteCode: "newcode" });
    expect(await (await routes["change the invite code"]()).json()).toEqual({ inviteCode: "newcode" });
  });
});

describe("display names", () => {
  const nameSent = () => (state.rpc[0][1] as { p_display_name: unknown }).p_display_name;

  it.each([
    ["create", () => create(request("POST", { name: "Home" }))],
    ["join", () => join(request("POST", { inviteCode: "abc" }))],
  ])("never fall back to the email address (%s)", async (_, call) => {
    await call();
    expect(nameSent()).toBeNull();
  });

  it("use the name given, then the account's name", async () => {
    await create(request("POST", { name: "Home", displayName: " Sam " }));
    expect(nameSent()).toBe("Sam");
    state.rpc = [];
    state.user!.user_metadata = { full_name: "Sam Lee" };
    await create(request("POST", { name: "Home" }));
    expect(nameSent()).toBe("Sam Lee");
  });
});

describe("people eating", () => {
  it.each([0, 13, 2.5, "2", null])("rejects %s", async (householdSize) => {
    expect((await preferences(request("PATCH", { householdSize }), household)).status).toBe(400);
  });
  it.each([1, 12])("accepts %i", async (householdSize) => {
    expect((await preferences(request("PATCH", { householdSize }), household)).status).toBe(200);
  });
});
