import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { GroceryListItem } from "../types";
import { rowToGroceryListItem } from "../groceryRows";
import { isFieldChange, type FieldChange } from "../grocerySync";

export type SubscriptionStatus = "SUBSCRIBED" | "TIMED_OUT" | "CLOSED" | "CHANNEL_ERROR";

const READ_TIMEOUT_MS = 8000;
const LIVE_EVENT = "change";

/** Database change feed for one list. */
export function subscribeToGroceryList(
  supabase: SupabaseClient,
  groceryListId: string,
  callbacks: {
    onUpdate: (item: GroceryListItem) => void;
    onInsert: (item: GroceryListItem) => void;
    onDelete: (oldItem: { id: string }) => void;
    onStatus?: (status: SubscriptionStatus) => void;
  },
): RealtimeChannel {
  const source = {
    schema: "public",
    table: "grocery_list_items",
    filter: `grocery_list_id=eq.${groceryListId}`,
  };
  return supabase
    .channel(`grocery-list-${groceryListId}`)
    .on("postgres_changes", { event: "UPDATE", ...source }, (payload) => {
      callbacks.onUpdate(rowToGroceryListItem(payload.new));
    })
    .on("postgres_changes", { event: "INSERT", ...source }, (payload) => {
      callbacks.onInsert(rowToGroceryListItem(payload.new));
    })
    .on("postgres_changes", { event: "DELETE", ...source }, (payload) => {
      callbacks.onDelete({ id: (payload.old as Record<string, unknown>).id as string });
    })
    .subscribe((status) => callbacks.onStatus?.(status as SubscriptionStatus));
}

/**
 * Phone-to-phone channel: carries a check-off at the moment of the tap, ahead
 * of the database. Private; migration 019 limits it to the list's household.
 * Best effort: without it, the change feed still delivers.
 */
export function joinGroceryLive(
  supabase: SupabaseClient,
  groceryListId: string,
  onChange: (change: FieldChange) => void,
): RealtimeChannel {
  return supabase
    .channel(`grocery-live:${groceryListId}`, {
      config: { private: true, broadcast: { self: false } },
    })
    .on("broadcast", { event: LIVE_EVENT }, ({ payload }) => {
      if (isFieldChange(payload)) onChange(payload);
    })
    .subscribe();
}

export function sendLiveChange(channel: RealtimeChannel, { itemId, field, value }: FieldChange) {
  // When not joined, send() would fall back to a slower HTTP call; the
  // database write already covers that case.
  if (channel.state !== "joined") return;
  void channel.send({ type: "broadcast", event: LIVE_EVENT, payload: { itemId, field, value } });
}

/** Current rows of a list, straight from the database under RLS. Null when
 *  they can't be read (offline, signed out): never an empty list by mistake. */
export async function readGroceryItems(
  supabase: SupabaseClient,
  groceryListId: string,
): Promise<GroceryListItem[] | null> {
  try {
    // Without a session the query runs as anon, and RLS returns zero rows
    if (!(await hasSession(supabase))) return null;
    const { data, error } = await supabase
      .from("grocery_list_items")
      .select("*")
      .eq("grocery_list_id", groceryListId)
      .order("sort_order")
      .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
    return error || !data ? null : data.map(rowToGroceryListItem);
  } catch {
    return null;
  }
}

/** True once a live session (refreshed if it had expired) is available. */
export async function hasSession(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session !== null;
}
