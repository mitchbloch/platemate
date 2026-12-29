import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "../apiFetch";

describe("apiFetch", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("returns parsed data on success and sends JSON", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 1 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await apiFetch("/x", { method: "POST", body: { a: 1 } })).toEqual({ ok: true, status: 201, data: { id: 1 }, error: null });
    expect(fetchMock).toHaveBeenCalledWith("/x", expect.objectContaining({ method: "POST", body: '{"a":1}' }));
  });

  it("uses the server's message, or a generic one for a non-JSON body", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Nope" }), { status: 400 }));
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 400, error: "Nope", reply: { error: "Nope" } });
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 502, error: "Something went wrong (502)", reply: {} });
  });

  it("opens household setup when the account has no household, unless already there", async () => {
    const assign = vi.fn();
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Set up your household first", reason: "no_household" }), { status: 409 }));
    vi.stubGlobal("window", { location: { pathname: "/plan", assign } });
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 409, error: "Set up your household first" });
    expect(assign).toHaveBeenCalledWith("/signup?step=household");
    assign.mockClear();
    vi.stubGlobal("window", { location: { pathname: "/signup", assign } });
    await apiFetch("/x");
    expect(assign).not.toHaveBeenCalled();
  });

  it("reports a network failure as status 0", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("Load failed"); });
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 0 });
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const result = apiFetch("/x", { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toMatchObject({ ok: false, status: 0 });
  });
});
