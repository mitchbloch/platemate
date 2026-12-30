import { describe, expect, it, vi } from "vitest";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";

vi.mock("@/lib/supabase/middleware", () => ({ updateSession: vi.fn() }));
import { config } from "../middleware";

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
