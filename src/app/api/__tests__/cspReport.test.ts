import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../csp-report/route";

const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
beforeEach(() => warn.mockClear());
afterEach(() => vi.clearAllMocks());

const send = (body: string, length = body.length) =>
  POST(new NextRequest("https://app.test/api/csp-report", { method: "POST", body, headers: { "content-length": String(length) } }));
const report = JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://example.com/x", "document-uri": "https://app.test/plan" } });

describe("POST /api/csp-report", () => {
  it("logs one line per report", async () => {
    expect((await send(report)).status).toBe(204);
    expect(warn.mock.calls).toEqual([["[csp] img-src blocked https://example.com on /plan"]]);
  });

  it("ignores anything that is not a report, or is too large", async () => {
    expect((await send("not json")).status).toBe(204);
    expect((await send("{}")).status).toBe(204);
    expect((await send(report, 10_001)).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });
});
