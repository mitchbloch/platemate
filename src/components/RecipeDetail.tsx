"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import RecipeEditor, { toEditableRecipe, fromEditableRecipe, type EditableRecipe } from "./RecipeEditor";
import type { Recipe, RecipeShare } from "@/lib/types";
import { apiFetch } from "@/lib/apiFetch";
import { deleteWarning, type RecipeUsage } from "@/lib/deleteWarning";
import ShareRecipeButton from "./ShareRecipeButton";
import AddToPlanButton from "./AddToPlanButton";
import CookedToday from "./CookedToday";
import CookMode from "./CookMode";
import RecipeContent from "./RecipeContent";
import RecipeRating from "./RecipeRating";
import EstimateNutritionButton from "./EstimateNutritionButton";
import ServingsStepper from "./ServingsStepper";
import type { RecipeRatings } from "@/lib/ratings";
import { nutritionWarnings } from "@/lib/nutritionChecks";

const secondaryButton =
  "inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm text-text-secondary transition-colors hover:bg-border-light";

const SAVE_TIMEOUT_MS = 20_000;

export default function RecipeDetail({
  recipe,
  back = { href: "/recipes", label: "Back to recipes" },
  share = null,
  ratings,
  initialServings,
  cooked,
  plan,
}: {
  recipe: Recipe;
  back?: { href: string; label: string };
  share?: RecipeShare | null;
  ratings: RecipeRatings;
  /** Show amounts for this many servings, e.g. what the plan says */
  initialServings?: number;
  /** Whether it was cooked today, and the last date before that */
  cooked: { today: boolean; last: string | null };
  /** The week "Add to plan" is for */
  plan: { weekStart: string; weekName: string; planned: boolean };
}) {
  // The page keys this component on recipe.updatedAt, so after a save +
  // router.refresh() it remounts with the fresh row — no stale local copy.
  const [draft, setDraft] = useState<EditableRecipe | null>(null);
  const [saving, setSaving] = useState(false);
  // Display only: nothing about the saved recipe changes
  const [servings, setServings] = useState(initialServings ?? recipe.servings);
  const [cooking, setCooking] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [cookedToday, setCookedToday] = useState(cooked.today);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Someone saved another version while this one was being edited
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** The question to confirm, with what else goes; null while not asking */
  const [deletePrompt, setDeletePrompt] = useState<string | null>(null);
  const [checkingUsage, setCheckingUsage] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const router = useRouter();

  function stopEditing() {
    setDraft(null);
    setSaveError(null);
    setConflict(false);
  }

  async function handleSave({ overwrite = false } = {}) {
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    setConflict(false);
    const { ok, data, status, error } = await apiFetch<{ success: true }>(`/api/recipes/${recipe.id}`, {
      method: "PATCH",
      body: { ...fromEditableRecipe(draft), ...(!overwrite && { expectedUpdatedAt: recipe.updatedAt }) },
      timeoutMs: SAVE_TIMEOUT_MS,
    });
    setSaving(false);
    if (ok && data) {
      stopEditing();
      router.refresh();
    } else {
      setSaveError(error ?? "Failed to save changes");
      setConflict(status === 409);
    }
  }

  async function askToDelete() {
    setCheckingUsage(true);
    setDeleteError(null);
    const { data } = await apiFetch<RecipeUsage>(`/api/recipes/${recipe.id}/usage`);
    setCheckingUsage(false);
    setDeletePrompt(
      data ? deleteWarning(data) : "Also removes it from any planned weeks, along with its cook history, ratings and shared link.",
    );
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    const { ok } = await apiFetch(`/api/recipes/${recipe.id}`, { method: "DELETE", timeoutMs: SAVE_TIMEOUT_MS });
    if (ok) {
      router.push("/recipes");
      router.refresh();
    } else {
      setDeleteError("Couldn't delete the recipe. Try again.");
      setDeleting(false);
    }
  }

  // ── Edit mode ──
  if (draft) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Link href={back.href} className="inline-flex min-h-11 items-center text-sm text-text-muted transition-colors hover:text-text-secondary">
            &larr; {back.label}
          </Link>
          <div className="flex gap-2">
            <button type="button" onClick={stopEditing} className={secondaryButton}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>

        {saveError && (
          <div role="alert" className="rounded-xl border border-danger-light bg-danger-light/50 p-3 text-sm text-danger">
            <p>{saveError}{conflict && ". Your edits are still here."}</p>
            {conflict && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopEditing();
                    router.refresh();
                  }}
                  className={`${secondaryButton} bg-surface`}
                >
                  Drop mine, show theirs
                </button>
                <button type="button" onClick={() => handleSave({ overwrite: true })} className={`${secondaryButton} bg-surface`}>
                  Save mine anyway
                </button>
              </div>
            )}
          </div>
        )}

        <RecipeEditor value={draft} onChange={setDraft} />
      </div>
    );
  }

  function showCookMode(on: boolean) {
    setCooking(on);
    window.scrollTo(0, 0);
  }

  function toggleTick(key: string) {
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const servingsControl = (
    <ServingsStepper title={recipe.title} servings={servings} recipeServings={recipe.servings} onChange={setServings} />
  );
  const cookedButton = (
    <CookedToday recipeId={recipe.id} cookedToday={cookedToday} lastCooked={cooked.last} onChange={setCookedToday} />
  );

  // ── Cook mode ──
  if (cooking) {
    return (
      <CookMode recipe={recipe} servings={servings} servingsControl={servingsControl} ticked={ticked} onTick={toggleTick} onExit={() => showCookMode(false)}>
        {cookedButton}
      </CookMode>
    );
  }

  // ── View mode ──
  return (
    <div className="animate-fade-in">
      <div className="mb-4 flex items-center justify-between">
        <Link href={back.href} className="inline-flex min-h-11 items-center text-sm text-text-muted transition-colors hover:text-text-secondary">
          &larr; {back.label}
        </Link>
        <div className="flex flex-wrap justify-end gap-2">
          <ShareRecipeButton recipe={recipe} initialShare={share} />
          <button type="button" onClick={() => setDraft(toEditableRecipe(recipe))} className={secondaryButton}>
            Edit
          </button>
          <button
            type="button"
            onClick={askToDelete}
            disabled={checkingUsage || deletePrompt !== null}
            className="inline-flex min-h-11 items-center rounded-lg border border-danger-light px-4 text-sm text-danger transition-colors hover:bg-danger-light/50 disabled:opacity-50"
          >
            {checkingUsage ? "Checking..." : "Delete"}
          </button>
        </div>
      </div>

      {deletePrompt !== null && (
        <div role="alertdialog" aria-labelledby="delete-title" aria-describedby="delete-warning" className="mb-4 rounded-2xl border border-danger-light bg-danger-light/50 p-4">
          <h2 id="delete-title" className="font-medium text-text">Delete this recipe?</h2>
          <p id="delete-warning" className="mt-1 text-sm text-text">
            {deletePrompt} This can&apos;t be undone.
          </p>
          {deleteError && <p role="alert" className="mt-2 text-sm font-medium text-danger">{deleteError}</p>}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex min-h-11 items-center rounded-lg bg-danger px-4 text-sm font-medium text-white transition-colors hover:bg-danger/90 disabled:opacity-50"
            >
              {deleting ? "Deleting..." : "Delete recipe"}
            </button>
            <button type="button" autoFocus onClick={() => setDeletePrompt(null)} disabled={deleting} className={`${secondaryButton} bg-surface`}>
              Keep it
            </button>
          </div>
        </div>
      )}

      <RecipeContent
        recipe={recipe}
        servings={servings}
        servingsControl={servingsControl}
        actions={
          <div className="mt-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => showCookMode(true)}
                className="min-h-11 rounded-lg bg-primary px-5 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
              >
                Start cooking
              </button>
              <AddToPlanButton recipeId={recipe.id} mealType={recipe.mealType} {...plan} />
            </div>
            {cookedButton}
          </div>
        }
        rating={<RecipeRating recipeId={recipe.id} ratings={ratings} onDelete={askToDelete} />}
        nutritionAction={
          nutritionWarnings(recipe).length > 0 && (
            <EstimateNutritionButton recipeId={recipe.id} label={recipe.nutrition ? "Re-estimate nutrition" : "Estimate nutrition"} />
          )
        }
      />
    </div>
  );
}
