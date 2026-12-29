export interface ApiResult<T> {
  ok: boolean;
  /** HTTP status, or 0 when no response arrived (offline, timeout). */
  status: number;
  data: T | null;
  error: string | null;
  /** The whole answer when it wasn't ok, for callers that act on its fields */
  reply?: Record<string, unknown>;
}

const DEFAULT_TIMEOUT_MS = 8000;

/** JSON fetch that never throws and never hangs. Opens household setup when
 *  the account has no household. */
export async function apiFetch<T = unknown>(
  path: string,
  { method = "GET", body, timeoutMs = DEFAULT_TIMEOUT_MS, keepalive }: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
    /** Let the request finish even if iOS suspends the app right after. */
    keepalive?: boolean;
  } = {},
): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method,
      signal: controller.signal,
      keepalive,
      ...(body !== undefined && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data: data as T, error: null };
    if (data?.reason === "no_household" && window.location.pathname !== "/signup") {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- no router outside components
      window.location.assign("/signup?step=household");
    }
    const error = typeof data?.error === "string" ? data.error : `Something went wrong (${res.status})`;
    return { ok: false, status: res.status, data: null, error, reply: data ?? {} };
  } catch {
    return { ok: false, status: 0, data: null, error: "Can't reach Platemate" };
  } finally {
    clearTimeout(timer);
  }
}
