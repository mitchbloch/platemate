import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROADCAST_GRACE_MS, PENDING_MAX_AGE_MS, retryDelay,
  createSyncQueue, isFieldChange, sendResultForStatus, upsertItem,
  type FieldChange, type PendingOp, type SendResult,
} from "../grocerySync";
import type { GroceryListItem } from "../types";

function item(id: string, over: Partial<GroceryListItem> = {}): GroceryListItem {
  return { id, householdId: "h", groceryListId: "l1", name: id, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null, category: "produce", store: "trader-joes", checked: false, dismissed: false, recipeIds: [], isManual: true, sortOrder: 0, ...over };
}
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    get length() { return map.size; },
  };
}
const check = (itemId: string, value = true): FieldChange => ({ itemId, field: "checked", value });

let results: SendResult[];
let sent: PendingOp[];
let rejected: PendingOp[];
let storage: Storage;
let conflicts: number;

function makeQueue() {
  const queue = createSyncQueue({
    send: async (op) => { sent.push(op); return results.shift() ?? "saved"; },
    storage: () => storage,
  });
  queue.subscribe((e) => {
    if (e.type === "rejected") rejected.push(e.op);
    if (e.type === "conflict") conflicts++;
  });
  return queue;
}
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("createSyncQueue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T15:00:00Z"));
    results = []; sent = []; rejected = []; storage = memoryStorage(); conflicts = 0;
  });
  afterEach(() => vi.useRealTimers());

  it("keeps a failed check and retries it until it is saved", async () => {
    results = ["retry", "retry", "saved"];
    const q = makeQueue(); q.start();
    q.change("l1", check("a"));
    await settle();
    expect(q.pendingCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(retryDelay(0));
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(sent).toHaveLength(3);
    expect(q.pendingCount()).toBe(0);
    expect(rejected).toEqual([]);
  });

  it("retries at once when the connection returns", async () => {
    results = ["retry"];
    const q = makeQueue(); q.start();
    q.change("l1", check("a"));
    await settle();
    q.flush();
    await settle();
    expect(q.pendingCount()).toBe(0);
  });

  it("collapses quick toggles to the last value, one request at a time", async () => {
    let release: (r: SendResult) => void = () => {};
    const seen: boolean[] = [];
    const q = createSyncQueue({
      send: (op) => { seen.push(op.value); return new Promise((r) => { release = r; }); },
      storage: () => storage,
    });
    q.start();
    q.change("l1", check("a", true));
    q.change("l1", check("a", false));
    q.change("l1", check("a", true));
    q.change("l1", check("a", false));
    expect(seen).toEqual([true]);
    release("saved"); await settle();
    expect(seen).toEqual([true, false]);
    release("saved"); await settle();
    expect(q.pendingCount()).toBe(0);
  });

  it("a stale list re-read cannot undo a check that is still being saved", async () => {
    results = ["retry"];
    const q = makeQueue(); q.start();
    q.change("l1", check("a"));
    await settle();
    expect(q.mergeSnapshot([item("a")], Date.now())[0].checked).toBe(true);
    expect(q.acceptRow(item("a")).checked).toBe(true);
  });

  it("ignores a snapshot requested before the save, trusts one requested after", async () => {
    const q = makeQueue(); q.start();
    const before = Date.now();
    vi.advanceTimersByTime(100);
    q.change("l1", check("a"));
    await settle();
    expect(q.pendingCount()).toBe(0);
    expect(q.mergeSnapshot([item("a")], before)[0].checked).toBe(true);
    // Partner unchecked it later; a fresh read is the truth
    expect(q.mergeSnapshot([item("a")], Date.now() + 1)[0].checked).toBe(false);
  });

  it("holds a partner's broadcast until their save can be read back", async () => {
    const q = makeQueue(); q.start();
    expect(q.acceptRemote(check("a"))).toBe(true);
    expect(q.mergeSnapshot([item("a")], Date.now() + 500)[0].checked).toBe(true);
    expect(q.mergeSnapshot([item("a")], Date.now() + BROADCAST_GRACE_MS + 1)[0].checked).toBe(false);
  });

  it("our own unsaved change wins over a partner's broadcast", async () => {
    results = ["retry"];
    const q = makeQueue(); q.start();
    q.change("l1", check("a", true));
    await settle();
    expect(q.acceptRemote(check("a", false))).toBe(false);
  });

  it("asks for a re-read when the partner's change overtook our save", async () => {
    let release: (r: SendResult) => void = () => {};
    const q = createSyncQueue({ send: () => new Promise((r) => { release = r; }), storage: () => storage });
    q.subscribe((e) => { if (e.type === "conflict") conflicts++; });
    q.start();
    q.change("l1", check("a", true));
    q.acceptRow(item("a", { checked: false })); // their uncheck, after our save committed
    expect(conflicts).toBe(0);
    release("saved");
    await settle();
    expect(conflicts).toBe(1);
    // ...and that later read is believed
    expect(q.mergeSnapshot([item("a")], Date.now() + 500)[0].checked).toBe(false);
  });

  it("a late echo of an earlier save doesn't flip the item back", async () => {
    const q = makeQueue(); q.start();
    q.change("l1", check("a", true));
    await settle();
    q.change("l1", check("a", false));
    await settle();
    expect(q.acceptRow(item("a", { checked: true })).checked).toBe(false);
    expect(conflicts).toBe(1);
    expect(q.mergeSnapshot([item("a", { checked: true })], Date.now() + 500)[0].checked).toBe(true);
  });

  it("survives the app being closed", async () => {
    results = ["retry"];
    const first = makeQueue(); first.start();
    first.change("l1", check("a"));
    await settle();

    const second = makeQueue(); second.start();
    expect(second.mergeSnapshot([item("a")], Date.now())[0].checked).toBe(true);
    await settle();
    expect(second.pendingCount()).toBe(0);
    expect(sent.at(-1)).toMatchObject({ listId: "l1", itemId: "a", value: true });
  });

  it("drops stored changes older than a day, and unreadable storage", async () => {
    storage.setItem("platemate-pending-grocery", JSON.stringify([
      { listId: "l1", itemId: "a", field: "checked", value: true, at: Date.now() - PENDING_MAX_AGE_MS - 1 },
      { nonsense: true }, null,
    ]));
    const q = makeQueue(); q.start();
    expect(q.pendingCount()).toBe(0);
    storage.setItem("platemate-pending-grocery", "{not json");
    expect(() => q.start()).not.toThrow();
  });

  it("gives up and reports a change the server rejects", async () => {
    results = ["rejected"];
    const q = makeQueue(); q.start();
    q.change("l1", check("a"));
    await settle();
    expect(q.pendingCount()).toBe(0);
    expect(rejected).toHaveLength(1);
    expect(q.mergeSnapshot([item("a")], 0)[0].checked).toBe(false);
  });

  it("tells subscribers when the pending count changes", async () => {
    const q = makeQueue(); q.start();
    const counts: number[] = [];
    const off = q.subscribe((e) => { if (e.type === "pending") counts.push(q.pendingCount()); });
    q.change("l1", check("a"));
    await settle();
    expect(counts).toEqual([1, 0]);
    off();
    q.change("l1", check("b"));
    expect(counts).toEqual([1, 0]);
  });
});

describe("helpers", () => {
  it.each([[200, "saved"], [0, "retry"], [500, "retry"], [401, "retry"], [429, "retry"], [400, "rejected"], [404, "rejected"]])(
    "status %i → %s", (status, expected) => expect(sendResultForStatus(status)).toBe(expected),
  );
  it("only accepts well-formed changes", () => {
    expect(isFieldChange(check("a"))).toBe(true);
    for (const bad of [null, "x", {}, { itemId: 1, field: "checked", value: true }, { itemId: "a", field: "name", value: true }, { itemId: "a", field: "checked", value: "yes" }]) {
      expect(isFieldChange(bad)).toBe(false);
    }
  });
  it("upsertItem never lists an item twice", () => {
    expect(upsertItem([item("a")], item("b"))).toHaveLength(2);
    expect(upsertItem([item("a")], item("a", { name: "new" }))).toEqual([item("a", { name: "new" })]);
  });
});
