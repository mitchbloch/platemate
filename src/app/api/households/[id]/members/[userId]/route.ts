import { NextResponse } from "next/server";
import { removeMember, updateMemberRole } from "@/lib/household";
import { getUser } from "@/lib/supabase/auth";
import { householdErrorResponse } from "../../../errors";

/** PATCH /api/households/[id]/members/[userId] — Update a member's role */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { id, userId } = await params;
    const body = await request.json();
    if (body.role !== "admin" && body.role !== "member") {
      return NextResponse.json(
        { error: "role must be 'admin' or 'member'" },
        { status: 400 },
      );
    }

    await updateMemberRole(id, userId, body.role);
    return NextResponse.json({ success: true });
  } catch (error) {
    return householdErrorResponse(error, "PATCH /api/households/members", "Failed to update member");
  }
}

/** DELETE /api/households/[id]/members/[userId] — Remove a member */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const { id, userId } = await params;
    const inviteCode = await removeMember(id, userId);
    return NextResponse.json({ success: true, inviteCode });
  } catch (error) {
    return householdErrorResponse(error, "DELETE /api/households/members", "Failed to remove member");
  }
}
