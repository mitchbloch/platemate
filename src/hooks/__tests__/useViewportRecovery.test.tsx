// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import AppShell from "@/components/AppShell";
import { KEYBOARD_SETTLE_MS } from "../useViewportRecovery";

let phone = true;
let displays: string[] = [];

function renderShell() {
  const view = render(
    <AppShell>
      <main data-testid="main">
        <input aria-label="first" />
        <input aria-label="second" />
        <button>plain</button>
      </main>
    </AppShell>,
  );
  const shell = view.container.querySelector<HTMLElement>(".app-shell")!;
  // Record the display value each time layout is forced
  Object.defineProperty(shell, "offsetHeight", {
    get() {
      displays.push(shell.style.display);
      // A hidden scroller loses its position in real browsers
      screen.getByTestId("main").scrollTop = 0;
      return 0;
    },
  });
  return shell;
}

describe("useViewportRecovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    phone = true;
    displays = [];
    vi.stubGlobal("matchMedia", () => ({ matches: phone }));
    vi.stubGlobal("scrollTo", vi.fn());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("re-lays out the shell once the keyboard closes, keeping the scroll position", () => {
    const shell = renderShell();
    const main = screen.getByTestId("main");
    main.scrollTop = 240;
    act(() => screen.getByLabelText("first").focus());
    act(() => screen.getByLabelText("first").blur());
    expect(displays).toEqual([]); // waits for the keyboard animation
    vi.advanceTimersByTime(KEYBOARD_SETTLE_MS);
    expect(displays).toEqual(["none"]);
    expect(shell.style.display).toBe("");
    expect(main.scrollTop).toBe(240);
  });

  it("does nothing while focus moves between fields", () => {
    renderShell();
    act(() => screen.getByLabelText("first").focus());
    act(() => screen.getByLabelText("second").focus());
    vi.advanceTimersByTime(KEYBOARD_SETTLE_MS);
    expect(displays).toEqual([]);
  });

  it("ignores focus leaving something that never opened the keyboard", () => {
    renderShell();
    act(() => screen.getByText("plain").focus());
    act(() => screen.getByText("plain").blur());
    vi.advanceTimersByTime(KEYBOARD_SETTLE_MS);
    expect(displays).toEqual([]);
  });

  it("clears a leftover document scroll offset", () => {
    renderShell();
    Object.defineProperty(window, "scrollY", { value: 59, configurable: true });
    act(() => screen.getByLabelText("first").focus());
    act(() => screen.getByLabelText("first").blur());
    vi.advanceTimersByTime(KEYBOARD_SETTLE_MS);
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("leaves larger screens alone", () => {
    phone = false;
    renderShell();
    act(() => screen.getByLabelText("first").focus());
    act(() => screen.getByLabelText("first").blur());
    vi.advanceTimersByTime(KEYBOARD_SETTLE_MS);
    expect(displays).toEqual([]);
  });
});
