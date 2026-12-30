import { afterEach, describe, expect, it, vi } from "vitest";
import { contentSecurityPolicy, describeCspReport } from "../csp";

afterEach(() => vi.unstubAllEnvs());

const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(`${name} `));

describe("contentSecurityPolicy", () => {
  it("allows inline scripts only with the one-time code", () => {
    expect(directive(contentSecurityPolicy("abc"), "script-src")).toBe("script-src 'self' 'nonce-abc'");
  });

  it("allows eval in development only, where React needs it", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(contentSecurityPolicy("abc")).toContain("'unsafe-eval'");
    vi.stubEnv("NODE_ENV", "production");
    expect(contentSecurityPolicy("abc")).not.toContain("'unsafe-eval'");
  });

  it("allows requests and live updates from Supabase, and nothing else outside", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co/");
    expect(directive(contentSecurityPolicy("x"), "connect-src")).toBe("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(directive(contentSecurityPolicy("x"), "connect-src")).toBe("connect-src 'self'");
  });
});

describe("describeCspReport", () => {
  const report = (fields: Record<string, unknown>) => describeCspReport({ "csp-report": fields });

  it("names the rule, the blocked origin and the part of the app", () => {
    expect(report({ "effective-directive": "img-src", "blocked-uri": "https://example.com/a.png?x=1", "document-uri": "https://app.test/recipes/123" })).toBe(
      "img-src blocked https://example.com on /recipes",
    );
    expect(report({ "violated-directive": "script-src 'self'", "blocked-uri": "inline", "document-uri": "https://app.test/" })).toBe("script-src blocked inline on /");
    expect(report({ "effective-directive": "script-src-elem", "blocked-uri": "chrome-extension://abcdef/x.js", "document-uri": "https://app.test/plan" })).toMatch(/^script-src-elem blocked chrome-extension:/);
  });

  it("leaves out share tokens, ids and query strings", () => {
    const line = report({ "effective-directive": "img-src", "blocked-uri": "https://example.com/secret", "document-uri": "https://app.test/r/secret?code=secret#secret" });
    expect(line).toBe("img-src blocked https://example.com on /r");
  });

  it("copies nothing it does not recognize", () => {
    expect(report({ "effective-directive": "img-src\n[csp] fake" })).toBeNull();
    expect(report({ "effective-directive": "img-src", "blocked-uri": "a\nb", "document-uri": 5 })).toBe("img-src blocked unknown on /?");
    for (const body of [null, 1, "x", [], {}, { "csp-report": null }, { "csp-report": "x" }]) expect(describeCspReport(body)).toBeNull();
  });
});
