"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/apiFetch";
import { createSyncQueue, sendResultForStatus, type SyncQueue } from "@/lib/grocerySync";

/** Don't mention pending changes that save straight away. */
const WAITING_NOTICE_MS = 1500;

// One queue for the whole visit, so changes keep retrying while the user is
// on another tab of the app.
let shared: SyncQueue | null = null;

export function getGroceryQueue(): SyncQueue {
  shared ??= createSyncQueue({
    send: async ({ listId, itemId, field, value }) => {
      const { status } = await apiFetch(`/api/grocery-lists/${listId}/items`, {
        method: "PATCH",
        body: { itemId, [field]: value },
        keepalive: true,
      });
      return sendResultForStatus(status);
    },
    storage: () => {
      try {
        return window.localStorage;
      } catch {
        return null; // blocked by the browser
      }
    },
  });
  return shared;
}

const noPending = () => 0;

/** The check-off queue, plus how many changes have been waiting a while. */
export function useGroceryQueue(): { queue: SyncQueue; waitingCount: number } {
  const queue = getGroceryQueue();
  const pendingCount = useSyncExternalStore(queue.subscribe, queue.pendingCount, noPending);
  const [slow, setSlow] = useState(false);
  const hasPending = pendingCount > 0;

  useEffect(() => {
    if (!hasPending) return;
    const timer = setTimeout(() => setSlow(true), WAITING_NOTICE_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [hasPending]);

  return { queue, waitingCount: slow ? pendingCount : 0 };
}
