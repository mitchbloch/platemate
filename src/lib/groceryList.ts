import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { categoryToDb } from "./categoryMap";
import { deduplicateIngredients, normalizeForMatching } from "./ingredientMerge";
import { planRegenerate, restoreStapleAmounts, type ListChanges } from "./groceryRegenerate";
import { rowToGroceryListItem } from "./groceryRows";
import { planSnapshot, type ListPlan } from "./listPlan";
import { getPinnedItems } from "./pinnedItems";
import { getPantryItems } from "./pantryItems";
import type {
  GroceryList,
  GroceryListItem,
  GroceryListStatus,
  GroceryListWithItems,
  MealPlanRecipe,
  PlanSnapshot,
  Recipe,
  StoreName,
} from "./types";

// ── Row Converters ──

function rowToGroceryList(row: Record<string, unknown>): GroceryList {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    weekStart: row.week_start as string,
    mealPlanId: (row.meal_plan_id as string) ?? null,
    status: (row.status as GroceryListStatus) ?? "edit",
    completedAt: (row.completed_at as string) ?? null,
    builtFrom: (row.built_from as PlanSnapshot | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

// ── Read Operations ──

async function fetchListItems(
  listId: string,
): Promise<GroceryListItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("grocery_list_items")
    .select("*")
    .eq("grocery_list_id", listId)
    .order("sort_order");
  if (error) throw error;
  return (data ?? []).map(rowToGroceryListItem);
}

/**
 * Get or lazily create a grocery list for the given week.
 * On creation, pre-populates with pinned items (auto-dismissing pantry matches).
 */
export async function getOrCreateGroceryListByWeek(
  weekStart: string,
): Promise<GroceryListWithItems> {
  const supabase = await createClient();
  // Scope by active household — RLS alone returns rows from every household
  // the user belongs to.
  const householdId = await getActiveHouseholdId();

  // Try to find existing list
  const { data: existing, error: findError } = await supabase
    .from("grocery_lists")
    .select("*")
    .eq("household_id", householdId)
    .eq("week_start", weekStart)
    .maybeSingle();

  if (findError) throw findError;

  if (existing) {
    const list = rowToGroceryList(existing);
    const items = await fetchListItems(list.id);
    return { list, items };
  }

  // Create new list (no meal_plan_id yet)
  const { data: newList, error: createError } = await supabase
    .from("grocery_lists")
    .insert({ week_start: weekStart, household_id: householdId })
    .select()
    .single();

  if (createError) {
    // Unique violation: another household member created this week's list
    // concurrently — use theirs (already seeded with pinned items).
    if ((createError as { code?: string }).code === "23505") {
      return getOrCreateGroceryListByWeek(weekStart);
    }
    throw createError;
  }
  const list = rowToGroceryList(newList);

  // Pre-populate with pinned items
  const [pinnedItems, pantryItems] = await Promise.all([
    getPinnedItems(),
    getPantryItems(),
  ]);
  const pantryMatchingKeys = new Set(
    pantryItems.map((p) => normalizeForMatching(p.name)),
  );

  if (pinnedItems.length > 0) {
    // Assign sort_order per group for seeded items
    const groupCounters = new Map<string, number>();
    const rows = pinnedItems.map((pinned) => {
      const key = `${pinned.store}|${categoryToDb(pinned.category)}`;
      const count = (groupCounters.get(key) ?? 0) + 1;
      groupCounters.set(key, count);
      return {
        grocery_list_id: list.id,
        household_id: householdId,
        name: pinned.name,
        quantity: pinned.quantity,
        unit: pinned.unit,
        category: categoryToDb(pinned.category),
        store: pinned.store,
        checked: false,
        dismissed: pantryMatchingKeys.has(normalizeForMatching(pinned.name)),
        recipe_ids: [],
        is_manual: true,
        sort_order: count * 1000,
      };
    });
    const { error: insertError } = await supabase
      .from("grocery_list_items")
      .insert(rows);
    if (insertError) throw insertError;
  }

  const items = await fetchListItems(list.id);
  return { list, items };
}

/** What the week's list was built from, next to what is planned now. */
export async function getListPlan(weekStart: string): Promise<ListPlan> {
  const [supabase, householdId] = await Promise.all([createClient(), getActiveHouseholdId()]);
  const [list, meals] = await Promise.all([
    supabase
      .from("grocery_lists")
      .select("id, status, built_from")
      .eq("household_id", householdId)
      .eq("week_start", weekStart)
      .maybeSingle(),
    supabase
      .from("meal_plan_recipes")
      // Joined to recipes too: a meal whose recipe you can't see isn't planned
      .select("recipe_id, servings_override, meal_plans!inner(week_start), recipes!inner(id)")
      .eq("household_id", householdId)
      .eq("meal_plans.week_start", weekStart),
  ]);
  if (list.error) throw list.error;
  if (meals.error) throw meals.error;

  return {
    builtFrom: list.data ? (list.data.built_from ?? (await recipesOnList(list.data.id))) : null,
    planned: planSnapshot(meals.data.map((m) => ({ recipeId: m.recipe_id, servingsOverride: m.servings_override }))),
    completed: list.data?.status === "completed",
  };
}

/** For lists last built before migration 024: the recipes their items are for. */
async function recipesOnList(listId: string): Promise<PlanSnapshot> {
  const items = await fetchListItems(listId);
  return planSnapshot(items.flatMap((i) => i.recipeIds).map((recipeId) => ({ recipeId, servingsOverride: null })));
}

// ── Generate ──

/** Bring the list up to date with the plan. Safe to repeat: with the same plan
 *  it changes nothing. No meals means no recipe items. */
export async function syncRecipesIntoList(
  list: GroceryList,
  mealPlanId: string | null,
  meals: Array<MealPlanRecipe & { recipe: Recipe }>,
): Promise<GroceryListWithItems & { pantryDismissedNames: string[] }> {
  const supabase = await createClient();
  const recipeItems = deduplicateIngredients(meals.map((meal) => ({ meal, recipe: meal.recipe })));
  const [pantryItems, staples] = await Promise.all([
    getPantryItems(),
    list.builtFrom === null ? getPinnedItems() : [],
  ]);
  const pantryNames = pantryItems.map((p) => p.name);

  let changes: ListChanges;
  for (let attempt = 1; ; attempt++) {
    let items = await fetchListItems(list.id);
    try {
      const restored = restoreStapleAmounts(items, staples);
      if (restored.length > 0) {
        await updateRows(restored);
        items = await fetchListItems(list.id);
      }
      changes = planRegenerate(items, recipeItems, pantryNames);
      await applyChanges(list, changes);
      break;
    } catch (error) {
      // The other phone updated the list at the same moment: look again
      if ((error as { code?: string }).code !== "23505" || attempt === 2) throw error;
    }
  }

  // Last, so that a list only partly updated still counts as out of date
  const { data, error } = await supabase
    .from("grocery_lists")
    .update({ built_from: planSnapshot(meals), ...(mealPlanId && { meal_plan_id: mealPlanId }) })
    .eq("id", list.id)
    .select()
    .single();
  if (error) throw error;

  return {
    list: rowToGroceryList(data),
    items: await fetchListItems(list.id),
    pantryDismissedNames: changes.inserts.filter((row) => row.dismissed).map((row) => row.name),
  };
}

async function updateRows(updates: ListChanges["updates"]): Promise<void> {
  const supabase = await createClient();
  const results = await Promise.all(
    updates.map(({ id, change }) => supabase.from("grocery_list_items").update(change).eq("id", id)),
  );
  for (const { error } of results) {
    if (error) throw error;
  }
}

/** Deletes come last: a failure partway must never empty the list. */
async function applyChanges(list: GroceryList, { updates, inserts, deletes }: ListChanges): Promise<void> {
  const supabase = await createClient();
  await updateRows(updates);
  if (inserts.length > 0) {
    const { error } = await supabase.from("grocery_list_items").upsert(
      inserts.map((row) => ({ ...row, grocery_list_id: list.id, household_id: list.householdId })),
      // The other phone may have just added the same row
      { onConflict: "grocery_list_id,match_key", ignoreDuplicates: true },
    );
    if (error) throw error;
  }
  if (deletes.length > 0) {
    const { error } = await supabase.from("grocery_list_items").delete().in("id", deletes);
    if (error) throw error;
  }
}

// ── Write Operations ──

export async function addGroceryListItem(
  groceryListId: string,
  item: {
    name: string;
    quantity: number | null;
    unit: string | null;
    category: string;
    store: StoreName;
  },
): Promise<GroceryListItem> {
  const supabase = await createClient();
  const dbCategory = categoryToDb(item.category);

  // Place new item at end of its group
  const { data: maxData } = await supabase
    .from("grocery_list_items")
    .select("sort_order")
    .eq("grocery_list_id", groceryListId)
    .eq("store", item.store)
    .eq("category", dbCategory)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextSortOrder = ((maxData?.sort_order as number) ?? 0) + 1000;

  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("grocery_list_items")
    .insert({
      grocery_list_id: groceryListId,
      household_id: householdId,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      category: dbCategory,
      store: item.store,
      checked: false,
      dismissed: false,
      recipe_ids: [],
      is_manual: true,
      sort_order: nextSortOrder,
    })
    .select()
    .single();

  if (error) throw error;
  return rowToGroceryListItem(data);
}

/** False if the item is gone, e.g. removed on the other phone. */
export async function updateGroceryListItem(
  itemId: string,
  updates: Partial<{
    name: string;
    quantity: number | null;
    unit: string | null;
    category: string;
    store: StoreName;
    checked: boolean;
    dismissed: boolean;
    sortOrder: number;
  }>,
): Promise<boolean> {
  const supabase = await createClient();

  const row: Record<string, unknown> = {};
  if (updates.name !== undefined) row.name = updates.name;
  if (updates.quantity !== undefined) row.quantity = updates.quantity;
  if (updates.unit !== undefined) row.unit = updates.unit;
  if (updates.category !== undefined) row.category = categoryToDb(updates.category);
  if (updates.store !== undefined) row.store = updates.store;
  if (updates.checked !== undefined) row.checked = updates.checked;
  if (updates.dismissed !== undefined) row.dismissed = updates.dismissed;
  if (updates.sortOrder !== undefined) row.sort_order = updates.sortOrder;

  const { data, error } = await supabase
    .from("grocery_list_items")
    .update(row)
    .eq("id", itemId)
    .select("id");

  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function bulkUpdateSortOrder(
  items: Array<{ id: string; sortOrder: number }>,
): Promise<void> {
  const supabase = await createClient();
  const results = await Promise.all(
    items.map((item) =>
      supabase
        .from("grocery_list_items")
        .update({ sort_order: item.sortOrder })
        .eq("id", item.id),
    ),
  );
  for (const { error } of results) {
    if (error) throw error;
  }
}

export async function deleteGroceryListItem(itemId: string): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_list_items")
    .delete()
    .eq("id", itemId);

  if (error) throw error;
}

export async function deleteGroceryList(listId: string): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("grocery_lists")
    .delete()
    .eq("id", listId);

  if (error) throw error;
}

// ── List-level Updates ──

export async function updateGroceryList(
  listId: string,
  updates: Partial<{ status: GroceryListStatus; completedAt: string | null }>,
): Promise<void> {
  const supabase = await createClient();
  const row: Record<string, unknown> = {};
  if (updates.status !== undefined) row.status = updates.status;
  if (updates.completedAt !== undefined) row.completed_at = updates.completedAt;

  const { error } = await supabase
    .from("grocery_lists")
    .update(row)
    .eq("id", listId);

  if (error) throw error;
}
