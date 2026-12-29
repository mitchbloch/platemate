const DUMMY_ORIGIN = "http://internal.invalid";

/** Same-origin path check for "return to" links carried in the URL.
 *  Browsers drop, swap and resolve characters when they read an address, so
 *  this parses the value the same way and judges and returns the result. */
export function safeInternalPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(value, DUMMY_ORIGIN);
  } catch {
    return null;
  }
  // A cleaned-up path can itself start with "//", which names another site
  if (url.origin !== DUMMY_ORIGIN || url.pathname.startsWith("//")) return null;
  return url.pathname + url.search + url.hash;
}

/** Where a recipe page's back link goes and what it says. */
export function backLinkFor(from: unknown): { href: string; label: string } {
  const href = safeInternalPath(from);
  if (href?.startsWith("/plan")) return { href, label: "Back to plan" };
  if (href?.startsWith("/grocery")) return { href, label: "Back to grocery list" };
  if (href === "/") return { href, label: "Back to home" };
  return { href: "/recipes", label: "Back to recipes" };
}
