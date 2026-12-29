import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getPantryItems, addPantryItem, removePantryItem } from "@/lib/pantryItems";

export async function GET() {
  try {
    const items = await getPantryItems();
    return NextResponse.json(items);
  } catch (error) {
    return apiError(error, "Failed to fetch pantry items");
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.name) {
      return NextResponse.json(
        { error: "Missing required field: name" },
        { status: 400 },
      );
    }

    const item = await addPantryItem(body.name);
    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    return apiError(error, "Failed to add pantry item");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.id) {
      return NextResponse.json(
        { error: "Missing required field: id" },
        { status: 400 },
      );
    }

    await removePantryItem(body.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to remove pantry item");
  }
}
