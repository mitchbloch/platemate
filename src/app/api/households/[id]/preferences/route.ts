import { NextRequest, NextResponse } from "next/server";
import { updateHouseholdPreferences, getHousehold } from "@/lib/household";
import { sectionOrder, toStoredSections } from "@/lib/grocerySections";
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
    const size = body.householdSize;
    if (size !== undefined && !(Number.isInteger(size) && size >= 1 && size <= 12)) {
      return NextResponse.json({ error: "People eating must be a whole number from 1 to 12" }, { status: 400 });
    }

    await updateHouseholdPreferences(id, {
      ...body,
      ...(body.groceryCategories !== undefined && { groceryCategories: toStoredSections(sectionOrder(body.groceryCategories)) }),
    });

    const updated = await getHousehold(id);
    return NextResponse.json(updated);
  } catch (error) {
    return householdErrorResponse(error, "Failed to update preferences");
  }
}
