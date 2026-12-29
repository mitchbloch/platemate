import { NextRequest, NextResponse } from "next/server";
import { updateHouseholdPreferences, getHousehold } from "@/lib/household";
import { getUser } from "@/lib/supabase/auth";
import { householdErrorResponse } from "../../errors";

/** PATCH /api/households/[id]/preferences — Update household preferences */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();

    await updateHouseholdPreferences(id, body);

    const updated = await getHousehold(id);
    return NextResponse.json(updated);
  } catch (error) {
    return householdErrorResponse(error, "PATCH /api/households/preferences", "Failed to update preferences");
  }
}
