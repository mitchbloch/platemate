/** Remembers on this device that the tour was finished or skipped, so that the
 *  app needn't ask the server at every launch. The profile stays the record. */
const KEY = "platemate-tour-done";

export function isTourDone(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false; // storage blocked: ask the server
  }
}

export function setTourDone(done: boolean): void {
  try {
    if (done) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the next launch asks the server
  }
}
