// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { GroceryListItem } from "@/lib/types";
import { createSyncQueue, retryDelay, withChange, type FieldChange, type SendResult } from "@/lib/grocerySync";

/** A stand-in for Supabase shared by every client in a test: one table, a
 *  change feed and private broadcast channels, each with an on/off switch. */
const server = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  clients: [] as FakeClient[],
  liveAllowed: true,
}));

type Handler = { type: string; filter: { event: string }; cb: (p: never) => void };

class FakeChannel {
  state = "closed";
  handlers: Handler[] = [];
  status?: (s: string) => void;
  constructor(public topic: string, public client: FakeClient) {}
  on(type: string, filter: { event: string }, cb: (p: never) => void) {
    this.handlers.push({ type, filter, cb });
    return this;
  }
  subscribe(cb?: (s: string) => void) {
    this.status = cb;
    this.client.channels.push(this);
    void Promise.resolve().then(() => {
      const refused = this.topic.startsWith("grocery-live") && !server.liveAllowed;
      const ok = this.client.online && !refused;
      this.state = ok ? "joined" : "errored";
      cb?.(ok ? "SUBSCRIBED" : "CHANNEL_ERROR");
    });
    return this;
  }
  async send({ event, payload }: { event: string; payload: unknown }) {
    for (const c of server.clients) {
      if (c === this.client || !c.online) continue;
      for (const ch of c.channels) if (ch.topic === this.topic && ch.state === "joined") ch.fire("broadcast", event, { payload });
    }
    return "ok";
  }
  fire(type: string, event: string, payload: unknown) {
    for (const h of this.handlers) if (h.type === type && h.filter.event === event) h.cb(payload as never);
  }
}

class FakeClient {
  online = true;
  signedIn = true;
  reads = 0;
  /** Delay before a read's result is delivered, after the rows are captured. */
  readDelay = 0;
  channels: FakeChannel[] = [];
  auth = { getSession: async () => ({ data: { session: this.signedIn ? {} : null } }) };
  realtime = { setAuth: async () => {} };
  channel(topic: string) { return new FakeChannel(topic, this); }
  async removeChannel(ch: FakeChannel) {
    ch.state = "closed";
    this.channels = this.channels.filter((c) => c !== ch);
    ch.status?.("CLOSED");
  }
  from() {
    const result = async () => {
      this.reads++;
      if (!this.online) throw new TypeError("Load failed");
      const data = structuredClone(server.rows);
      if (this.readDelay) await new Promise((r) => setTimeout(r, this.readDelay));
      return { data, error: null };
    };
    const q = { select: () => q, eq: () => q, order: () => q, abortSignal: result };
    return q;
  }
  /** The socket dies without the app being told. */
  goDeaf() { for (const c of this.channels) c.state = "deaf"; }
  /** The socket closes and the app is told. */
  drop() { this.online = false; for (const c of [...this.channels]) { c.state = "errored"; c.status?.("CHANNEL_ERROR"); } }
}

let nextClient: FakeClient;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => nextClient }));

import { POLL_MS, useGroceryRealtime } from "../useGroceryRealtime";

function row(id: string, over: Record<string, unknown> = {}) {
  return { id, household_id: "h", grocery_list_id: "l1", name: id, quantity: null, unit: null, category: "produce", store: "trader-joes", checked: false, dismissed: false, recipe_ids: [], is_manual: true, sort_order: 0, ...over };
}
function emit(event: "UPDATE" | "INSERT" | "DELETE", data: Record<string, unknown>) {
  for (const c of server.clients) {
    if (!c.online) continue;
    for (const ch of c.channels) {
      if (ch.topic === "grocery-list-l1" && ch.state === "joined") ch.fire("postgres_changes", event, { new: data, old: data });
    }
  }
}
function save(change: FieldChange) {
  server.rows = server.rows.map((r) => (r.id === change.itemId ? { ...r, [change.field]: change.value } : r));
  emit("UPDATE", server.rows.find((r) => r.id === change.itemId)!);
}

/** One phone with the list open. */
function phone({ poll = true, saveDelay = 0, responseDelay = 0 } = {}) {
  const client = new FakeClient();
  server.clients.push(client);
  nextClient = client;
  const queue = createSyncQueue({
    send: async (op): Promise<SendResult> => {
      if (saveDelay) await new Promise((r) => setTimeout(r, saveDelay));
      if (!client.online) return "retry";
      act(() => save(op));
      if (responseDelay) await new Promise((r) => setTimeout(r, responseDelay));
      return "saved";
    },
    storage: () => null,
  });
  const view = renderHook(({ listId }: { listId: string }) => {
    const [items, setItems] = useState<GroceryListItem[]>([]);
    return { items, setItems, ...useGroceryRealtime({ listId, queue, poll, setItems }) };
  }, { initialProps: { listId: "l1" } });
  return {
    client, queue, view,
    check(itemId: string, value = true) {
      const change: FieldChange = { itemId, field: "checked", value };
      act(() => {
        view.result.current.setItems((prev) => withChange(prev, change));
        view.result.current.broadcast(change);
        queue.change("l1", change);
      });
    },
    checked: (id: string) => view.result.current.items.find((i) => i.id === id)?.checked,
    ids: () => view.result.current.items.map((i) => i.id),
  };
}
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Long enough to connect, short of the first poll. */
const connected = () => tick(1000);

describe("useGroceryRealtime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    server.rows = [row("a"), row("b")];
    server.clients = [];
    server.liveAllowed = true;
  });
  afterEach(async () => {
    // Let the closing socket settle: the next test waits on it
    cleanup();
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
  });

  it("shows a partner's check before it is saved", async () => {
    const mine = phone({ saveDelay: 2000 });
    const theirs = phone();
    await connected();
    mine.check("a");
    await tick();
    expect(server.rows[0].checked).toBe(false);
    expect(theirs.checked("a")).toBe(true);
  });

  it("still syncs through the database when the live channel is refused", async () => {
    server.liveAllowed = false;
    const mine = phone();
    const theirs = phone();
    await connected();
    mine.check("a");
    await tick();
    expect(theirs.checked("a")).toBe(true);
  });

  it("catches up on what was missed while disconnected", async () => {
    const mine = phone();
    const theirs = phone({ poll: false });
    await connected();
    act(() => theirs.client.drop());
    mine.check("a");
    await tick();
    expect(theirs.checked("a")).toBe(false);
    theirs.client.online = true;
    await tick(retryDelay(0) + 1000);
    expect(theirs.checked("a")).toBe(true);
  });

  it("notices a silently dead connection within one poll", async () => {
    const mine = phone();
    const theirs = phone();
    await connected();
    theirs.client.goDeaf();
    mine.check("a");
    await tick(POLL_MS);
    expect(theirs.checked("a")).toBe(true);
  });

  it("keeps a check made offline, and both phones agree afterwards", async () => {
    const mine = phone();
    const theirs = phone();
    await connected();
    act(() => mine.client.drop());
    mine.check("a");
    theirs.check("b");
    await tick(POLL_MS);
    expect(mine.checked("a")).toBe(true);
    expect(mine.queue.pendingCount()).toBe(1);

    mine.client.online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await tick(1000);
    expect(mine.queue.pendingCount()).toBe(0);
    for (const p of [mine, theirs]) expect([p.checked("a"), p.checked("b")]).toEqual([true, true]);
  });

  it("a read that started before a check can't undo it", async () => {
    const mine = phone();
    await connected();
    mine.client.readDelay = 400;
    await tick(POLL_MS - 1000 + 100); // the poll's read is now in flight
    mine.check("a");
    await tick(1000);
    expect(mine.checked("a")).toBe(true);
  });

  it("a read that overlapped a new item doesn't drop it", async () => {
    const mine = phone();
    await connected();
    mine.client.readDelay = 400;
    await tick(POLL_MS - 1000 + 100);
    act(() => { server.rows.push(row("c")); emit("INSERT", row("c")); });
    await tick(350);
    expect(mine.ids()).toContain("c");
    await tick(1500);
    expect(mine.ids()).toEqual(["a", "b", "c"]);
  });

  it("does not re-read over an edit that is still saving", async () => {
    const mine = phone();
    await connected();
    let finish = () => {};
    act(() => {
      mine.view.result.current.setItems((prev) => prev.filter((i) => i.id !== "b"));
      void mine.view.result.current.trackEdit(() => new Promise<{ ok: boolean }>((r) => { finish = () => r({ ok: true }); }));
    });
    await tick(POLL_MS);
    expect(mine.ids()).toEqual(["a"]);
    server.rows = [row("a")];
    finish();
    await tick(1000);
    expect(mine.ids()).toEqual(["a"]);
  });

  it("agrees with the partner when both change the same item at once", async () => {
    // No polling: this has to settle by itself
    const mine = phone({ poll: false, responseDelay: 300 });
    const theirs = phone({ poll: false });
    await connected();
    mine.check("a", true); // commits now; we hear so 300ms later
    await tick(100);
    theirs.check("a", false); // commits second, so it should win
    await tick(3000);
    expect(server.rows[0].checked).toBe(false);
    expect([mine.checked("a"), theirs.checked("a")]).toEqual([false, false]);
  });

  it("re-reads after an edit whose response was lost", async () => {
    const mine = phone({ poll: false });
    await connected();
    server.rows = [row("a")]; // the delete landed...
    await act(async () => { await mine.view.result.current.trackEdit(async () => ({ ok: false })); });
    await tick(1000);
    expect(mine.ids()).toEqual(["a"]); // ...so the item doesn't linger
  });

  it("never blanks the list when signed out", async () => {
    const mine = phone();
    await connected();
    mine.client.signedIn = false;
    server.rows = []; // what RLS would return without a session
    await tick(POLL_MS);
    expect(mine.ids()).toEqual(["a", "b"]);
  });

  it("reconnects and re-reads on return from the background", async () => {
    const mine = phone({ poll: false });
    await connected();
    mine.client.goDeaf();
    server.rows[0].checked = true;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await tick(1000);
    expect(mine.checked("a")).toBe(true);
    expect(mine.client.channels.map((c) => c.state)).toEqual(["joined", "joined"]);
  });

  it("overlapping reconnects leave exactly one pair of channels", async () => {
    const mine = phone();
    await connected();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await tick(3000);
    expect(mine.client.channels.map((c) => c.topic).sort()).toEqual(["grocery-list-l1", "grocery-live:l1"]);
  });

  it("moves to the new list's channels, and closes everything on unmount", async () => {
    const mine = phone();
    await connected();
    mine.view.rerender({ listId: "l2" });
    await tick(1000);
    expect(mine.client.channels.map((c) => c.topic).sort()).toEqual(["grocery-list-l2", "grocery-live:l2"]);
    mine.view.unmount();
    await tick(60_000);
    expect(mine.client.channels).toEqual([]);
  });
});
