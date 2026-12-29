import { beforeEach, describe, expect, it, vi } from "vitest";

const exchange = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { exchangeCodeForSession: exchange } }) }));

import { GET } from "../route";

const landing = async (query: string) => (await GET(new Request(`https://app.test/auth/callback?${query}`))).headers.get("location");

describe("email confirmation link", () => {
  beforeEach(() => exchange.mockResolvedValue({ error: null }));

  it("continues to the page it names", async () => {
    const next = "/signup?step=household&next=%2Fr%2Fabc";
    expect(await landing(`code=c&next=${encodeURIComponent(next)}`)).toBe(`https://app.test${next}`);
  });

  it.each(["", "&next=//evil.com", "&next=/%09/evil.com", "&next=https://evil.com"])("goes to household setup for %j", async (next) => {
    expect(await landing(`code=c${next}`)).toBe("https://app.test/signup?step=household");
  });

  it("goes to sign-in when the code is missing or refused", async () => {
    expect(await landing("next=/plan")).toBe("https://app.test/login");
    exchange.mockResolvedValue({ error: new Error("expired") });
    expect(await landing("code=c&next=/plan")).toBe("https://app.test/login");
  });
});
