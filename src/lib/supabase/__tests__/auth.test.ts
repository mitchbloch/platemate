import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => ({ cookies: [] as { name: string; value: string }[] }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => jar.cookies, set: () => {} }) }));

import { authFailureOf } from "../authFailure";
import { getActiveHouseholdId, getUserId } from "../auth";

// The real Supabase client, a session signed with a real key, and a stubbed
// network: what matters is which calls go out, and which sessions are refused.
const ORIGIN = "https://testref.supabase.co";
const b64 = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const ES256 = { name: "ECDSA", namedCurve: "P-256" };
let ours: CryptoKeyPair;
let publicJwk: JsonWebKey;
let calls: string[];
let profile: { status: number; body: unknown };

async function signIn({ key = ours.privateKey, claims = {}, swapPayload }: { key?: CryptoKey; claims?: object; swapPayload?: object } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { sub: "user-1", exp: now + 3600, iat: now, role: "authenticated", ...claims };
  const head = b64({ alg: "ES256", kid: "k1", typ: "JWT" });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${b64(payload)}`));
  const access_token = `${head}.${b64({ ...payload, ...swapPayload })}.${Buffer.from(signature).toString("base64url")}`;
  const session = { access_token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: payload.exp, user: { id: "user-1" } };
  jar.cookies = [{ name: "sb-testref-auth-token", value: `base64-${b64(session)}` }];
}

beforeAll(async () => {
  ours = (await crypto.subtle.generateKey(ES256, true, ["sign", "verify"])) as CryptoKeyPair;
  publicJwk = { ...(await crypto.subtle.exportKey("jwk", ours.publicKey)), kid: "k1", alg: "ES256" } as JsonWebKey;
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", ORIGIN);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  jar.cookies = [];
  calls = [];
  profile = { status: 200, body: { active_household_id: "home-1" } };
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input instanceof Request ? input.url : input));
    calls.push(pathname);
    if (pathname.endsWith("/jwks.json")) return Response.json({ keys: [publicJwk] });
    if (pathname === "/rest/v1/user_profiles") return Response.json(profile.body, { status: profile.status });
    return Response.json({ message: "unexpected" }, { status: 401 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const failureOf = (promise: Promise<unknown>) => promise.then(() => "none", (error) => authFailureOf(error) ?? error);

describe("signed in", () => {
  it("finds the household without asking the auth server", async () => {
    await signIn();
    expect(await getActiveHouseholdId()).toBe("home-1");
    expect(calls).not.toContain("/auth/v1/user");
    calls = [];
    // The signing key is remembered, so from then on only the profile is read
    expect(await getActiveHouseholdId()).toBe("home-1");
    expect(calls).toEqual(["/rest/v1/user_profiles"]);
  });

  it("sends an account without a household to set one up", async () => {
    await signIn();
    profile.body = { active_household_id: null };
    expect(await failureOf(getActiveHouseholdId())).toBe("no_household");
  });

  it("doesn't mistake a failed lookup for having no household", async () => {
    await signIn();
    profile = { status: 500, body: { message: "down" } };
    expect(await failureOf(getActiveHouseholdId())).toMatchObject({ message: "down" });
  });
});

describe("not signed in", () => {
  it("without a session", async () => {
    expect(await getUserId()).toBeNull();
    expect(await failureOf(getActiveHouseholdId())).toBe("signed_out");
    expect(calls).toEqual([]);
  });

  it("with a session signed by someone else", async () => {
    const theirs = (await crypto.subtle.generateKey(ES256, true, ["sign", "verify"])) as CryptoKeyPair;
    await signIn({ key: theirs.privateKey });
    expect(await getUserId()).toBeNull();
    expect(await failureOf(getActiveHouseholdId())).toBe("signed_out");
    expect(calls).not.toContain("/rest/v1/user_profiles");
  });

  it("with a session altered to be another person", async () => {
    await signIn({ swapPayload: { sub: "user-2" } });
    expect(await getUserId()).toBeNull();
  });

  it("with an expired session that can't be renewed", async () => {
    await signIn({ claims: { exp: Math.floor(Date.now() / 1000) - 60 } });
    expect(await getUserId()).toBeNull();
  });
});
