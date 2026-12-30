import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";

vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: vi.fn(async (request: NextRequest) => NextResponse.next({ request })),
}));
import { CSP_HEADER } from "@/lib/csp";
import { config, middleware } from "../middleware";

const checked = (url: string) => unstable_doesMiddlewareMatch({ config, url, nextConfig: {} });

describe("which requests need a session", () => {
  it("leaves out the app manifest, which browsers fetch without cookies", () => {
    expect(checked("/manifest.webmanifest")).toBe(false);
    expect(checked("/icons/icon-192.png")).toBe(false);
  });

  it("still covers every page and API route", () => {
    for (const url of ["/", "/plan", "/grocery", "/recipes/abc", "/api/recipes", "/manifest.webmanifest/x", "/manifest"]) expect(checked(url), url).toBe(true);
  });
});

describe("Content-Security-Policy", () => {
  const codeOf = (policy: string | null) => policy?.match(/'nonce-([^']+)'/)?.[1];

  it("gives the page and the browser the same one-time code, new each time", async () => {
    const [first, second] = await Promise.all([1, 2].map(() => middleware(new NextRequest("https://app.test/plan"))));
    const code = codeOf(first.headers.get(CSP_HEADER));
    expect(code).toBeTruthy();
    expect(codeOf(first.headers.get(`x-middleware-request-${CSP_HEADER.toLowerCase()}`))).toBe(code);
    expect(codeOf(second.headers.get(CSP_HEADER))).not.toBe(code);
  });

  it("ignores a policy sent with the request", async () => {
    const response = await middleware(new NextRequest("https://app.test/plan", { headers: { [CSP_HEADER]: "script-src 'nonce-guess'" } }));
    expect(response.headers.get(`x-middleware-request-${CSP_HEADER.toLowerCase()}`)).not.toContain("guess");
  });
});
