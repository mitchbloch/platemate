"use client";

import { useEffect, type RefObject } from "react";

/** Lets iOS finish its keyboard animation before we measure. */
export const KEYBOARD_SETTLE_MS = 300;

/** Phones only, like `.app-shell` in globals.css: from `sm` up it is ordinary
 *  document flow. */
const SHELL_ACTIVE_QUERY = "(max-width: 639px)";

function isTextEntry(el: EventTarget | null): boolean {
  if (el instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit"].includes(el.type);
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

/**
 * In an installed iOS app the viewport can stay ~59px short after the
 * keyboard closes, which leaves anything anchored to the bottom too high.
 * Re-laying out the full-height element makes WebKit measure again. Hiding
 * and showing happen in one task, so nothing is painted in between.
 */
export function useViewportRecovery(shellRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let keyboardWasOpen = false;

    function recover() {
      timer = null;
      const shell = shellRef.current;
      if (!shell || !window.matchMedia(SHELL_ACTIVE_QUERY).matches) return;
      // Focus moved to another field: the keyboard is still up
      if (isTextEntry(document.activeElement)) return;
      keyboardWasOpen = false;

      // The shell fills the screen, so the document itself never scrolls;
      // any offset is left over from iOS revealing a focused field.
      if (window.scrollY !== 0) window.scrollTo(0, 0);

      const scroller = shell.querySelector<HTMLElement>("main");
      const scrollTop = scroller?.scrollTop ?? 0;
      shell.style.display = "none";
      void shell.offsetHeight; // force the layout
      shell.style.display = "";
      if (scroller) scroller.scrollTop = scrollTop;
    }

    function onFocusIn(e: FocusEvent) {
      if (isTextEntry(e.target)) keyboardWasOpen = true;
    }

    function schedule() {
      if (!keyboardWasOpen) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(recover, KEYBOARD_SETTLE_MS);
    }

    // focusout covers a normal dismissal; the viewport resize covers a
    // focused field being removed from the page, which WebKit doesn't report.
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [shellRef]);
}
