import type { GroceryListItem } from "./types";

/**
 * Keeps check-offs and dismissals correct on a bad connection.
 *
 * - Every local change is a pending op: retried until the server has it, and
 *   stored on the device so it survives iOS closing the app.
 * - A pending op always wins over incoming server data for its field.
 * - Otherwise the newest knowledge wins. A list snapshot can be older than
 *   something we already heard, so it is ignored for any field that changed
 *   after the snapshot was requested.
 */

export type SyncField = "checked" | "dismissed";
const SYNC_FIELDS: SyncField[] = ["checked", "dismissed"];

export interface FieldChange {
  itemId: string;
  field: SyncField;
  value: boolean;
}

export interface PendingOp extends FieldChange {
  listId: string;
  /** When the user made the change (ms). */
  at: number;
}

/** "retry": might work later. "rejected": the server will never accept it. */
export type SendResult = "saved" | "retry" | "rejected";

export type QueueEvent =
  /** The set of unsaved changes is different. */
  | { type: "pending" }
  /** The server refused this change for good; the screen must undo it. */
  | { type: "rejected"; op: PendingOp }
  /** We heard conflicting values for a field: read the list again to settle it. */
  | { type: "conflict" };

const RETRY_DELAYS_MS = [1000, 3000, 10_000, 30_000];
/** Backoff shared by saves and reconnects. */
export function retryDelay(failures: number): number {
  return RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];
}

/** A stored change older than this is stale intent, not an unsaved tick. */
export const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A partner's broadcast arrives before their save commits; snapshots
 *  requested in between still hold the old value. As long as a save can take
 *  (apiFetch's timeout). */
export const BROADCAST_GRACE_MS = 8000;
/** A row that contradicts something learned this recently is probably a late
 *  echo of an earlier change. */
const ECHO_WINDOW_MS = 2000;
const STORAGE_KEY = "platemate-pending-grocery";

/** Which HTTP failures are worth retrying (0 = no response). */
export function sendResultForStatus(status: number): SendResult {
  if (status >= 200 && status < 300) return "saved";
  if (status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status)) return "rejected";
  return "retry";
}

export function isFieldChange(value: unknown): value is FieldChange {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.itemId === "string" && SYNC_FIELDS.includes(v.field as SyncField) && typeof v.value === "boolean";
}

export function withChange(items: GroceryListItem[], { itemId, field, value }: FieldChange): GroceryListItem[] {
  return items.map((i) => (i.id === itemId ? { ...i, [field]: value } : i));
}

function isPendingOp(value: unknown): value is PendingOp {
  const v = value as Record<string, unknown>;
  return isFieldChange(value) && typeof v.listId === "string" && typeof v.at === "number";
}

function loadPending(storage: Storage | null): PendingOp[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isPendingOp) : [];
  } catch {
    return []; // unreadable storage must never break the list
  }
}

function savePending(storage: Storage | null, ops: PendingOp[]) {
  try {
    if (ops.length > 0) storage?.setItem(STORAGE_KEY, JSON.stringify(ops));
    else storage?.removeItem(STORAGE_KEY);
  } catch {
    // Storage full or blocked: the in-memory queue still works
  }
}

export interface SyncQueue {
  /** Restore stored changes and send them. Safe to call more than once. */
  start(): void;
  /** Record a local change and send it. */
  change(listId: string, change: FieldChange): void;
  /** Send everything unsent now (e.g. the connection came back). */
  flush(): void;
  /** A partner's broadcast. False if our own unsaved change wins. */
  acceptRemote(change: FieldChange): boolean;
  /** Learn from a change-feed row. Returns it with our unsaved changes on top. */
  acceptRow(item: GroceryListItem): GroceryListItem;
  /** A full list, with anything we know to be newer than it on top. */
  mergeSnapshot(items: GroceryListItem[], requestedAt: number): GroceryListItem[];
  pendingCount(): number;
  subscribe(listener: (event: QueueEvent) => void): () => void;
}

/** Add a row, or replace it if the change feed delivered it first. */
export function upsertItem(items: GroceryListItem[], item: GroceryListItem): GroceryListItem[] {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}

export function createSyncQueue({ send, storage }: {
  send: (op: PendingOp) => Promise<SendResult>;
  storage: () => Storage | null;
}): SyncQueue {
  const pending = new Map<string, PendingOp>();
  const inFlight = new Set<string>();
  /** Last value we learned per item and field, and when it became true. */
  const known = new Map<string, { value: boolean; at: number }>();
  /** Pending fields for which the other phone reported a different value. */
  const contested = new Set<string>();
  const listeners = new Set<(event: QueueEvent) => void>();
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const keyOf = (c: { itemId: string; field: SyncField }) => `${c.itemId}:${c.field}`;

  function emit(event: QueueEvent) {
    listeners.forEach((l) => l(event));
  }

  function pendingChanged() {
    savePending(storage(), [...pending.values()]);
    emit({ type: "pending" });
  }

  function scheduleRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      sendAll();
    }, retryDelay(failures++));
  }

  async function sendOp(key: string, op: PendingOp) {
    inFlight.add(key);
    const result = await send(op).catch((): SendResult => "retry");
    inFlight.delete(key);

    if (result === "retry") {
      scheduleRetry();
      return;
    }
    failures = 0;
    if (pending.get(key) !== op) {
      // Changed again while this was in flight: send the newer value
      const newer = pending.get(key);
      if (newer) void sendOp(key, newer);
      return;
    }
    pending.delete(key);
    if (result === "saved") {
      known.set(key, { value: op.value, at: Date.now() });
    } else {
      known.delete(key);
    }
    pendingChanged();
    if (result === "rejected") emit({ type: "rejected", op });
    // Which of the two saves landed last? Only the database knows.
    if (contested.delete(key)) emit({ type: "conflict" });
  }

  function sendAll() {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    for (const [key, op] of pending) {
      if (!inFlight.has(key)) void sendOp(key, op);
    }
  }

  return {
    start() {
      const oldest = Date.now() - PENDING_MAX_AGE_MS;
      for (const op of loadPending(storage())) {
        const key = keyOf(op);
        if (op.at >= oldest && !pending.has(key)) pending.set(key, op);
      }
      pendingChanged();
      sendAll();
    },
    change(listId, change) {
      pending.set(keyOf(change), { ...change, listId, at: Date.now() });
      pendingChanged();
      sendAll();
    },
    flush() {
      failures = 0; // things just changed for the better: start over
      sendAll();
    },
    acceptRemote(change) {
      const key = keyOf(change);
      const op = pending.get(key);
      if (op) {
        if (op.value !== change.value) contested.add(key);
        return false;
      }
      known.set(key, { value: change.value, at: Date.now() + BROADCAST_GRACE_MS });
      return true;
    },
    acceptRow(item) {
      const merged = { ...item };
      let conflict = false;
      for (const field of SYNC_FIELDS) {
        const key = keyOf({ itemId: item.id, field });
        const op = pending.get(key);
        if (op) {
          if (op.value !== item[field]) contested.add(key);
          merged[field] = op.value;
          continue;
        }
        const recent = known.get(key);
        const now = Date.now();
        if (recent && recent.value !== item[field] && recent.at > now - ECHO_WINDOW_MS) {
          merged[field] = recent.value;
          known.set(key, { value: recent.value, at: now });
          conflict = true;
        } else {
          known.set(key, { value: item[field], at: now });
        }
      }
      if (conflict) emit({ type: "conflict" });
      return merged;
    },
    mergeSnapshot(items, requestedAt) {
      return items.map((item) => {
        const merged = { ...item };
        for (const field of SYNC_FIELDS) {
          const key = keyOf({ itemId: item.id, field });
          const newer = known.get(key);
          const op = pending.get(key);
          if (op) merged[field] = op.value;
          else if (newer && newer.at >= requestedAt) merged[field] = newer.value;
        }
        return merged;
      });
    },
    pendingCount: () => pending.size,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
