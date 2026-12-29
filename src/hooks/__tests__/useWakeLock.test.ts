// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useWakeLock } from "../useWakeLock";

type Lock = { released: boolean; release: () => Promise<void> };
let locks: Lock[];
let visibility: DocumentVisibilityState;
const request = vi.fn();
const held = () => locks.filter((l) => !l.released).length;
const newLock = () => {
  const lock: Lock = { released: false, release: async () => void (lock.released = true) };
  locks.push(lock);
  return lock;
};
const show = (state: DocumentVisibilityState) => act(async () => {
  visibility = state;
  if (state === "hidden") locks.forEach((l) => (l.released = true)); // as browsers do
  document.dispatchEvent(new Event("visibilitychange"));
});

beforeEach(() => {
  locks = [];
  visibility = "visible";
  request.mockReset().mockImplementation(async () => newLock());
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("useWakeLock", () => {
  it("holds one lock while active and lets go afterwards", async () => {
    const { rerender } = renderHook(({ on }) => useWakeLock(on), { initialProps: { on: false } });
    expect(request).not.toHaveBeenCalled();
    await act(async () => rerender({ on: true }));
    expect(held()).toBe(1);
    await act(async () => document.body.click());
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => rerender({ on: false }));
    expect(held()).toBe(0);
    await show("visible");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("asks again when the page is shown again", async () => {
    renderHook(() => useWakeLock(true));
    await act(async () => {});
    await show("hidden");
    expect(held()).toBe(0);
    await show("visible");
    expect(held()).toBe(1);
  });

  it("releases a lock that arrives after leaving", async () => {
    let grant: (lock: Lock) => void = () => {};
    request.mockImplementationOnce(() => new Promise<Lock>((resolve) => (grant = resolve)));
    const { unmount } = renderHook(() => useWakeLock(true));
    unmount();
    await act(async () => grant(newLock()));
    expect(locks).toHaveLength(1);
    expect(held()).toBe(0);
  });

  it("tries again on a tap when it was refused", async () => {
    request.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
    renderHook(() => useWakeLock(true));
    await act(async () => {});
    expect(held()).toBe(0);
    await act(async () => document.body.click());
    expect(held()).toBe(1);
  });

  it("does nothing where the browser has no wake lock", () => {
    Reflect.deleteProperty(navigator, "wakeLock");
    expect(() => renderHook(() => useWakeLock(true)).unmount()).not.toThrow();
  });
});
