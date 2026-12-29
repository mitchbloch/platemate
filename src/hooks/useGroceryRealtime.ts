"use client";

import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import {
  hasSession, joinGroceryLive, readGroceryItems, sendLiveChange, subscribeToGroceryList,
} from "@/lib/supabase/realtime";
import { retryDelay, upsertItem, withChange, type FieldChange, type SyncQueue } from "@/lib/grocerySync";
import type { GroceryListItem } from "@/lib/types";

/** While shopping, the longest a silently dead connection can go unnoticed. */
export const POLL_MS = 10_000;
const REREAD_MS = 500;
const READ_RETRY_MS = 5000;
/** realtime-js spends 100ms "disconnecting" once its last channel is removed,
 *  and silently ignores connect() during that time. */
const SOCKET_CLOSE_MS = 150;

/** Settles once the last closed connection is really gone. Shared, because the
 *  socket is: changing weeks closes one list's channels and opens another's. */
let socketClosed: Promise<unknown> = Promise.resolve();

/**
 * Keeps a grocery list's items in step with the other phone.
 *
 * Realtime doesn't replay what was missed while disconnected, so the list is
 * read again after every (re)connect, on resume, when the network returns,
 * and on a timer while `poll` is set.
 */
export function useGroceryRealtime({ listId, queue, poll, setItems }: {
  listId: string | null;
  queue: SyncQueue;
  poll: boolean;
  setItems: Dispatch<SetStateAction<GroceryListItem[]>>;
}) {
  const liveRef = useRef<RealtimeChannel | null>(null);
  const catchUpRef = useRef<(delayMs?: number) => void>(() => {});
  /** Changes the queue doesn't cover (add, edit, remove, reorder), ours or
   *  the partner's. A read that overlapped one is out of date. */
  const editsRef = useRef({ inFlight: 0, lastAt: 0 });

  /** Tell the other phone right away; the queue does the actual save. */
  const broadcast = useCallback((change: FieldChange) => {
    if (liveRef.current) sendLiveChange(liveRef.current, change);
  }, []);

  /** Run a save that isn't a check-off, so re-reads don't undo it. If it
   *  failed it may still have landed (a lost response), so read the list. */
  const trackEdit = useCallback(async <T extends { ok: boolean }>(save: () => Promise<T>): Promise<T> => {
    editsRef.current.inFlight++;
    const result = await save();
    editsRef.current.inFlight--;
    editsRef.current.lastAt = Date.now();
    if (!result.ok) catchUpRef.current(REREAD_MS);
    return result;
  }, []);

  useEffect(() => {
    if (!listId) return;
    const id = listId;
    const supabase = createClient();
    let cancelled = false;

    // ── Catch-up reads ──
    let reading = false;
    let readAgain = false;
    let readTimer: ReturnType<typeof setTimeout> | undefined;

    function readLater(ms: number) {
      clearTimeout(readTimer);
      readTimer = setTimeout(catchUp, ms);
    }

    async function catchUp() {
      if (reading) {
        readAgain = true;
        return;
      }
      clearTimeout(readTimer);
      reading = true;
      readAgain = false;
      const requestedAt = Date.now();
      const rows = await readGroceryItems(supabase, id);
      reading = false;
      if (cancelled) return;

      if (!rows) {
        readLater(READ_RETRY_MS);
        return;
      }
      const { inFlight, lastAt } = editsRef.current;
      const outdated = inFlight > 0 || lastAt >= requestedAt;
      if (!outdated) setItems(queue.mergeSnapshot(rows, requestedAt));
      if (outdated || readAgain) readLater(REREAD_MS);
    }
    catchUpRef.current = (delayMs = 0) => (delayMs > 0 ? readLater(delayMs) : void catchUp());
    const unsubscribe = queue.subscribe(({ type }) => {
      // Not at once: a read must start after the change it settles
      if (type !== "pending") readLater(REREAD_MS);
    });

    /** The feed told us something a read already under way may not include. */
    function noteEdit() {
      editsRef.current.lastAt = Date.now();
    }

    // ── Connection ──
    let channels: RealtimeChannel[] = [];
    // Bumped on every (re)connect, so events from an older connection,
    // including our own closing of it, are ignored
    let generation = 0;
    let attempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    function closeChannels() {
      const old = channels;
      channels = [];
      liveRef.current = null;
      if (old.length === 0) return;
      socketClosed = Promise.allSettled(old.map((channel) => supabase.removeChannel(channel)))
        .then(() => new Promise((resolve) => setTimeout(resolve, SOCKET_CLOSE_MS)));
    }

    function reconnectLater() {
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, retryDelay(attempts++));
    }

    /** Always a fresh socket: after iOS suspends the app the old one can look
     *  open while delivering nothing. */
    async function connect() {
      const mine = ++generation;
      const stale = () => cancelled || mine !== generation;
      clearTimeout(reconnectTimer);

      closeChannels();
      await socketClosed;
      if (stale()) return;

      // An expired token makes Realtime drop the subscription silently
      const signedIn = await hasSession(supabase).catch(() => false);
      if (stale()) return;
      if (!signedIn) {
        reconnectLater();
        return;
      }
      await supabase.realtime.setAuth();
      if (stale()) return;

      const feed = subscribeToGroceryList(supabase, id, {
        onUpdate: (item) => {
          noteEdit();
          const merged = queue.acceptRow(item);
          setItems((prev) => prev.map((i) => (i.id === merged.id ? merged : i)));
        },
        onInsert: (item) => {
          noteEdit();
          const merged = queue.acceptRow(item);
          setItems((prev) => upsertItem(prev, merged));
        },
        onDelete: (old) => {
          noteEdit();
          setItems((prev) => prev.filter((i) => i.id !== old.id));
        },
        onStatus: (status) => {
          if (stale()) return;
          if (status === "SUBSCRIBED") {
            clearTimeout(reconnectTimer);
            attempts = 0;
            void catchUp();
          } else {
            reconnectLater();
          }
        },
      });
      const live = joinGroceryLive(supabase, id, (change) => {
        if (queue.acceptRemote(change)) setItems((prev) => withChange(prev, change));
      });
      channels = [feed, live];
      liveRef.current = live;
    }

    function resume() {
      if (document.visibilityState !== "visible") return;
      queue.flush();
      void catchUp();
      attempts = 0;
      void connect();
    }

    void connect();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);

    return () => {
      cancelled = true;
      unsubscribe();
      clearTimeout(readTimer);
      clearTimeout(reconnectTimer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      catchUpRef.current = () => {};
      closeChannels();
    };
  }, [listId, queue, setItems]);

  useEffect(() => {
    if (!poll || !listId) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") catchUpRef.current();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [poll, listId]);

  return { broadcast, trackEdit };
}
