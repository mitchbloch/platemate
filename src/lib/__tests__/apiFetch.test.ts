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
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 400, error: "Nope" });
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    expect(await apiFetch("/x")).toMatchObject({ ok: false, status: 502, error: "Request failed (502)" });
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
