import { useEffect } from "react";

/** Keeps the screen on while `active` and the page is visible, where the
 *  browser supports it. The browser drops the lock whenever the page is
 *  hidden, so it is asked for again on return. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    async function acquire() {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped || (lock && !lock.released)) await next.release();
        else lock = next;
      } catch {
        // Refused, for example in low power mode: the screen sleeps as usual
      }
    }

    void acquire();
    document.addEventListener("visibilitychange", acquire);
    // A browser may refuse until the page is touched
    document.addEventListener("click", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      document.removeEventListener("click", acquire);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
