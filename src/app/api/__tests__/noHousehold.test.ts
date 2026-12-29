// Accounts that can't be answered: signed out, or not in a household
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { NextResponse } from "next/server";

let user: { id: string } | null;
let profile: { data: unknown; error: unknown };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: user && { claims: { sub: user.id } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => profile }) }) }),
  }),
}));

import { getActiveHouseholdId } from "@/lib/supabase/auth";
import { GET as pantry } from "../pantry-items/route";
import { GET as conversations } from "../generate/route";
import { GET as plan } from "../meal-plans/route";
import { POST as importLink } from "../recipes/parse/route";
import { POST as importText } from "../recipes/parse-text/route";

const post = (body: unknown) => new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) });
const routes: [string, () => Promise<NextResponse>][] = [
  ["pantry", () => pantry()],
  ["conversations", () => conversations()],
  ["plan", () => plan(new NextRequest("http://x/api?week=2026-12-27"))],
  ["import from a link", () => importLink(post({ url: "https://example.com/soup" }))],
  ["import from text", () => importText(post({ text: "Soup: simmer the leeks for an hour, then blend." }))],
];

beforeEach(() => {
  user = { id: "u1" };
  profile = { data: { active_household_id: null }, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(routes)("%s", (_name, call) => {
  it("says that there is no household yet", async () => {
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Set up your household first", reason: "no_household" });
  });

  it("answers 401 when signed out", async () => {
    user = null;
    expect((await call()).status).toBe(401);
  });
});

it("still redirects a page", async () => {
  await expect(getActiveHouseholdId()).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;.*\/signup\?step=household/) });
  user = null;
  await expect(getActiveHouseholdId()).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;.*\/login/) });
});

it("doesn't mistake a database problem for a missing household", async () => {
  profile = { data: null, error: { code: "57014", message: "timeout" } };
  await expect(getActiveHouseholdId()).rejects.toEqual(profile.error);
  expect((await pantry()).status).toBe(500);
});
