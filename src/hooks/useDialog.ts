import { useEffect, useRef } from "react";

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

/** For a modal, mounted while it is open: moves the focus into it, keeps Tab
 *  inside, closes on Escape, and gives the focus back. Put the ref on the
 *  element with role="dialog", with tabIndex={-1}. */
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const before = document.activeElement;
    // Not a button: a key pressed just as it opens shouldn't press one
    dialog.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key !== "Tab" || !dialog) return;
      const all = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = all.indexOf(document.activeElement as HTMLElement);
      const leaving = e.shiftKey ? at <= 0 : at === -1 || at === all.length - 1;
      if (!leaving) return;
      e.preventDefault();
      all.at(e.shiftKey ? -1 : 0)?.focus();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  return ref;
}
