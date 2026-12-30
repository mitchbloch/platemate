import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getHousehold } from "@/lib/household";
import { getUserProfile, updateUserProfile } from "@/lib/userProfile";
import { getUserId } from "@/lib/supabase/auth";

/** GET /api/user/profile — Get current user's profile */
export async function GET() {
  try {
    const userId = await getUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const profile = await getUserProfile(userId);
    if (!profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }

    return NextResponse.json(profile);
  } catch (error) {
    return apiError(error, "Failed to fetch profile");
  }
}

/** PATCH /api/user/profile — Update current user's profile */
export async function PATCH(request: NextRequest) {
  try {
    const userId = await getUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const body = await request.json();
    // Row security shows a household only to its members
    if (body.activeHouseholdId !== undefined && !(await getHousehold(String(body.activeHouseholdId)))) {
      return NextResponse.json({ error: "You're not in that household" }, { status: 403 });
    }
    await updateUserProfile(userId, {
      displayName: body.displayName,
      activeHouseholdId: body.activeHouseholdId,
      onboardingCompleted: body.onboardingCompleted,
      onboardingSkipped: body.onboardingSkipped,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to update profile");
  }
}
