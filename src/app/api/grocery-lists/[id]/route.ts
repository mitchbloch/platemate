import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { deleteGroceryList, updateGroceryList } from "@/lib/groceryList";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json();
    await updateGroceryList(id, {
      status: body.status,
      completedAt: body.completedAt,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to update grocery list");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    await deleteGroceryList(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to delete grocery list");
  }
}
