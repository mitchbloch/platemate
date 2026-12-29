import { NextResponse } from "next/server";
import { regenerateInviteCode } from "@/lib/household";
import { getUser } from "@/lib/supabase/auth";
import { householdErrorResponse } from "../../errors";

/** POST /api/households/[id]/invite-code — Replace the invite code (admins) */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { id } = await params;
    return NextResponse.json({ inviteCode: await regenerateInviteCode(id) });
  } catch (error) {
    return householdErrorResponse(error, "POST /api/households/invite-code", "Failed to change the invite code");
  }
}
