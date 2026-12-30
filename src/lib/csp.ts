/** Report-only: browsers report what the policy would block, and block nothing */
export const CSP_HEADER = "Content-Security-Policy-Report-Only";

export const CSP_REPORT_PATH = "/api/csp-report";

/**
 * What a page may load and connect to. `nonce` is a one-time code: Next puts it
 * on its own inline scripts, so an inline script from anywhere else won't run.
 */
export function contentSecurityPolicy(nonce: string): string {
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseOrigins = supabase ? [new URL(supabase).origin, new URL(supabase).origin.replace(/^http/, "ws")] : [];
  // React and Vercel Analytics need these in `npm run dev` only
  const devScripts = process.env.NODE_ENV === "development" ? ["'unsafe-eval'", "https://va.vercel-scripts.com"] : [];

  return Object.entries({
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, ...devScripts],
    // Inline styles: React `style` props, drag and drop
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...supabaseOrigins],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "report-uri": [CSP_REPORT_PATH],
  })
    .map(([directive, sources]) => [directive, ...sources].join(" "))
    .join("; ");
}

/** An origin, or the bare word browsers send for things without one ("inline", "eval", "data") */
function blockedSource(value: unknown): string {
  if (typeof value !== "string") return "unknown";
  if (/^[a-z-]{1,40}$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.origin === "null" ? url.protocol.slice(0, 40) : url.origin.slice(0, 200);
  } catch {
    return "unknown";
  }
}

/** First part of the path only: the rest can hold a share token or an id */
function pageSection(value: unknown): string {
  try {
    const section = new URL(String(value)).pathname.split("/")[1];
    return /^[a-z-]{0,40}$/.test(section) ? `/${section}` : "/?";
  } catch {
    return "/?";
  }
}

/** One log line for a browser's report, or null if it isn't one. Anyone can
 *  send these, so nothing is copied from it as is. */
export function describeCspReport(body: unknown): string | null {
  const report = (body as { "csp-report"?: Record<string, unknown> } | null)?.["csp-report"];
  if (!report || typeof report !== "object") return null;
  const directive = report["effective-directive"] ?? report["violated-directive"];
  const name = typeof directive === "string" ? directive.split(" ")[0] : "";
  if (!/^[a-z-]{1,40}$/.test(name)) return null;
  return `${name} blocked ${blockedSource(report["blocked-uri"])} on ${pageSection(report["document-uri"])}`;
}
