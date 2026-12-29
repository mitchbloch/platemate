import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { deleteGeneration, getGeneration } from "@/lib/recipeGenerations";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const generation = await getGeneration(id);
    if (!generation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    return NextResponse.json(generation);
  } catch (error) {
    return apiError(error, "Couldn't load that conversation");
  }
}

/** DELETE — discard a chat. Saved chats stay (they document a recipe). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const generation = await getGeneration(id);
    if (!generation) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    if (generation.status === "saved") return NextResponse.json({ error: "Saved chats can't be discarded" }, { status: 409 });
    await deleteGeneration(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Couldn't discard that conversation");
  }
}
