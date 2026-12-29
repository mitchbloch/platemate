// @vitest-environment jsdom
// What every page does when the app opens or comes back
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const auth = vi.hoisted(() => ({ loaded: 0, getSession: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabase/client", () => {
  auth.loaded += 1;
  return { createClient: () => ({ auth: { getSession: auth.getSession } }) };
});

import { setTourDone } from "@/lib/tourDone";
import { useOnboarding } from "../useOnboarding";
import { RESUME_REFRESH_AFTER_MS, useResumeRefresh } from "../useResumeRefresh";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the tour", () => {
  let storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  const fetchMock = vi.fn();
  const profile = (over: object) => fetchMock.mockImplementation(async () => Response.json({ onboardingCompleted: false, onboardingSkipped: false, ...over }));
  beforeEach(() => {
    const stored = new Map<string, string>();
    storage = {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    };
    vi.stubGlobal("localStorage", storage);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  it.each([["finished", { onboardingCompleted: true }], ["skipped", { onboardingSkipped: true }]])("once %s, isn't asked about again", async (_how, over) => {
    profile(over);
    const first = renderHook(() => useOnboarding());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    expect(first.result.current.shouldShowTour).toBe(false);
    first.unmount();

    const second = renderHook(() => useOnboarding());
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second.result.current.shouldShowTour).toBe(false);
  });

  it("shows for a new account, also on a device where someone else finished it", async () => {
    setTourDone(true);
    setTourDone(false); // signing out, or setting up a household
    profile({});
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.shouldShowTour).toBe(true));
  });

  it("asks again after a failed or signed-out answer", async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: "Unauthorized" }, { status: 401 }));
    const first = renderHook(() => useOnboarding());
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    first.unmount();
    profile({});
    const second = renderHook(() => useOnboarding());
    await waitFor(() => expect(second.result.current.shouldShowTour).toBe(true));
  });

  it("still works when storage is blocked", async () => {
    const blocked = () => { throw new Error("blocked"); };
    Object.assign(storage, { getItem: blocked, setItem: blocked, removeItem: blocked });
    profile({ onboardingCompleted: true });
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.shouldShowTour).toBe(false);
  });
});

describe("coming back to the app", () => {
  let now = 0;
  const show = (state: "hidden" | "visible") => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  };
  beforeEach(() => {
    router.refresh.mockReset();
    auth.getSession.mockReset().mockResolvedValue({});
    now = 1_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });

  it("loads the Supabase client only then, renews the session, and refreshes after it", async () => {
    let renewed = () => {};
    auth.getSession.mockReturnValue(new Promise<void>((resolve) => { renewed = resolve; }));
    renderHook(() => useResumeRefresh());
    show("hidden");
    now += RESUME_REFRESH_AFTER_MS - 1;
    show("visible");
    await act(async () => {});
    expect(auth.loaded).toBe(0);
    expect(router.refresh).not.toHaveBeenCalled();

    show("hidden");
    now += RESUME_REFRESH_AFTER_MS;
    show("visible");
    await waitFor(() => expect(auth.getSession).toHaveBeenCalledOnce());
    expect(router.refresh).not.toHaveBeenCalled();
    renewed();
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it("refreshes even if the session can't be renewed", async () => {
    auth.getSession.mockRejectedValue(new Error("offline"));
    renderHook(() => useResumeRefresh());
    show("hidden");
    now += RESUME_REFRESH_AFTER_MS;
    show("visible");
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });
});
