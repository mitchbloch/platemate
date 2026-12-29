import { createClient } from "./supabase/server";
import type {
  Household,
  HouseholdMember,
  HouseholdInvite,
  MealSchedule,
  GroceryCategory,
  NutritionPriority,
} from "./types";

/** The change matched no row: row security hides rows the caller may not
 *  change, so the database reports success with nothing updated. */
export class NotAllowedError extends Error {
  constructor() {
    super("Not allowed");
    this.name = "NotAllowedError";
  }
}

/** Convert Supabase row to Household */
function rowToHousehold(row: Record<string, unknown>): Household {
  return {
    id: row.id as string,
    name: row.name as string,
    inviteCode: row.invite_code as string,
    inviteCodeExpiresAt: row.invite_code_expires_at as string | null,
    groceryStores: row.grocery_stores as string[],
    defaultStore: row.default_store as string,
    mealSchedule: row.meal_schedule as MealSchedule,
    defaultServings: row.default_servings as number,
    dietaryPreferences: row.dietary_preferences as string[],
    groceryCategories: row.grocery_categories as GroceryCategory[],
    nutritionPriorities: row.nutrition_priorities as NutritionPriority[],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function rowToMember(row: Record<string, unknown>): HouseholdMember {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    userId: row.user_id as string,
    role: row.role as HouseholdMember["role"],
    displayName: (row.display_name as string) ?? null,
    createdAt: row.created_at as string,
  };
}

function rowToInvite(row: Record<string, unknown>): HouseholdInvite {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    email: row.email as string,
    invitedBy: row.invited_by as string,
    status: row.status as HouseholdInvite["status"],
    expiresAt: row.expires_at as string,
    createdAt: row.created_at as string,
  };
}

// ── Household CRUD ──

export async function getHousehold(id: string): Promise<Household | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("households")
    .select("*")
    .eq("id", id)
    .single();

  if (error) return null;
  return rowToHousehold(data);
}

export async function createHousehold(name: string): Promise<string> {
  const supabase = await createClient();
  const id = crypto.randomUUID();

  const { error } = await supabase
    .from("households")
    .insert({ id, name });

  if (error) throw error;
  return id;
}

export async function updateHouseholdPreferences(
  id: string,
  preferences: {
    name?: string;
    groceryStores?: string[];
    defaultStore?: string;
    mealSchedule?: MealSchedule;
    defaultServings?: number;
    dietaryPreferences?: string[];
    groceryCategories?: GroceryCategory[];
    nutritionPriorities?: NutritionPriority[];
  },
): Promise<void> {
  const supabase = await createClient();

  const row: Record<string, unknown> = {};
  if (preferences.name !== undefined) row.name = preferences.name;
  if (preferences.groceryStores !== undefined) row.grocery_stores = preferences.groceryStores;
  if (preferences.defaultStore !== undefined) row.default_store = preferences.defaultStore;
  if (preferences.mealSchedule !== undefined) row.meal_schedule = preferences.mealSchedule;
  if (preferences.defaultServings !== undefined) row.default_servings = preferences.defaultServings;
  if (preferences.dietaryPreferences !== undefined) row.dietary_preferences = preferences.dietaryPreferences;
  if (preferences.groceryCategories !== undefined) row.grocery_categories = preferences.groceryCategories;
  if (preferences.nutritionPriorities !== undefined) row.nutrition_priorities = preferences.nutritionPriorities;

  // An empty update returns no rows, which would look like "not allowed"
  if (Object.keys(row).length === 0) return;

  const { data, error } = await supabase
    .from("households")
    .update(row)
    .eq("id", id)
    .select("id");

  if (error) throw error;
  if (data.length === 0) throw new NotAllowedError();
}

// ── Invite Codes ──
// Joining by code goes through the join_household_by_code RPC (see
// migration 014) — a direct table lookup can't work because RLS only
// lets existing members read the household row.

export async function regenerateInviteCode(householdId: string): Promise<string> {
  const supabase = await createClient();
  // Admin-gated SECURITY DEFINER RPC (migration 014)
  const { data, error } = await supabase.rpc("regenerate_invite_code", {
    household_id_input: householdId,
  });

  if (error) throw error;
  return data as string;
}

// ── Members ──

/** Display names by user id. People without one are left out, and so is
 *  everyone if the lookup fails: a missing name only costs a label. */
export async function getDisplayNames(userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data: profiles } = await supabase
    .from("user_profiles")
    .select("id, display_name")
    .in("id", userIds);

  const names = new Map<string, string>();
  for (const p of profiles ?? []) {
    if (p.display_name) names.set(p.id, p.display_name);
  }
  return names;
}

export async function getHouseholdMembers(householdId: string): Promise<HouseholdMember[]> {
  const supabase = await createClient();
  const { data: memberData, error: memberError } = await supabase
    .from("household_members")
    .select("*")
    .eq("household_id", householdId)
    .order("created_at");

  if (memberError) throw memberError;
  const members = memberData ?? [];
  if (members.length === 0) return [];

  // Fetch display names from user_profiles
  const nameMap = await getDisplayNames(members.map((m) => m.user_id));

  return members.map((row) =>
    rowToMember({ ...row, display_name: nameMap.get(row.user_id) ?? null })
  );
}

export async function updateMemberRole(
  householdId: string,
  userId: string,
  role: "admin" | "member",
): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("household_members")
    .update({ role })
    .eq("household_id", householdId)
    .eq("user_id", userId)
    .select("user_id");

  if (error) throw error;
  if (data.length === 0) throw new NotAllowedError();
}

/** Remove a member, or leave. Also changes the invite code, so the old one
 *  can't be used to come back. Returns the new code, or null when leaving. */
export async function removeMember(householdId: string, userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_household_member", {
    p_household: householdId,
    p_user: userId,
  });

  if (error) throw error;
  return data as string | null;
}

// ── Email Invites ──

export async function createEmailInvite(
  householdId: string,
  email: string,
  invitedBy: string,
): Promise<HouseholdInvite> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("household_invites")
    .insert({
      household_id: householdId,
      email,
      invited_by: invitedBy,
    })
    .select("*")
    .single();

  if (error) throw error;
  return rowToInvite(data);
}

export async function getInvitesForHousehold(householdId: string): Promise<HouseholdInvite[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("household_invites")
    .select("*")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(rowToInvite);
}

export async function acceptInvite(inviteId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("household_invites")
    .update({ status: "accepted" })
    .eq("id", inviteId);

  if (error) throw error;
}
