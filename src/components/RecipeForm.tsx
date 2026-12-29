"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/apiFetch";
import { sameRecipeName } from "@/lib/recipeSearch";
import { nutritionEdits } from "@/lib/nutrition";
import { withNutrientFlags } from "@/lib/nutritionChecks";
import type { ImportedRecipe } from "@/lib/recipeParser";
import type { ParsedRecipe, SavedRecipeRef } from "@/lib/types";
import { DIETARY_FLAG_LABELS } from "@/lib/types";
import { isVideoSource } from "@/lib/import/platforms";
import { MAX_IMPORT_SCREENSHOTS } from "@/lib/imageInput";
import { SCREENSHOT_MAX_EDGE_PX } from "@/lib/imageDownscale";
import { usePhotoAttachments } from "@/hooks/usePhotoAttachments";
import AttachedPhotos from "./AttachedPhotos";
import NutritionBadge from "./NutritionBadge";
import RecipeEditor, { toEditableRecipe, fromEditableRecipe, type EditableRecipe } from "./RecipeEditor";

type InputMode = "url" | "text";

const FALLBACK_HINT = "Paste the recipe text or add screenshots below instead.";
const PASTED_HINT = "Check the text and screenshots below, or import a smaller part.";
/** The server answers within 60 s, or its host ends the request */
const IMPORT_TIMEOUT_MS = 65_000;
const SAVE_TIMEOUT_MS = 20_000;

type FormState =
  | { step: "input" }
  | { step: "parsing" }
  | { step: "duplicate"; recipe: SavedRecipeRef }
  | { step: "review"; parsed: ParsedRecipe; sameName: SavedRecipeRef | null; warnings: string[] }
  | { step: "saving" }
  // "warning": something the user can do next (paste, add screenshots);
  // "error": something went wrong on our side
  | { step: "error"; message: string; tone: "warning" | "error" };

/** The import with the user's edits, and the nutrition that follows from them */
function withEdits(parsed: ParsedRecipe, edited: EditableRecipe): ParsedRecipe & { nutritionStale?: boolean } {
  const updates = fromEditableRecipe(edited);
  const recipe = { ...parsed, ...updates, ...nutritionEdits(parsed, updates) };
  return { ...recipe, dietaryFlags: withNutrientFlags(parsed.dietaryFlags, recipe) };
}

/** “Lentil Soup” from Budget Bytes */
function SavedRecipeName({ recipe }: { recipe: SavedRecipeRef }) {
  return (
    <>
      &ldquo;{recipe.title}&rdquo;{recipe.sourceName && ` from ${recipe.sourceName}`}
    </>
  );
}

export default function RecipeForm() {
  const [inputMode, setInputMode] = useState<InputMode>("url");
  const [url, setUrl] = useState("");
  const [recipeText, setRecipeText] = useState("");
  const [formState, setFormState] = useState<FormState>({ step: "input" });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editedRecipe, setEditedRecipe] = useState<EditableRecipe | null>(null);
  const [attachNote, setAttachNote] = useState<string | null>(null);
  const screenshots = usePhotoAttachments(MAX_IMPORT_SCREENSHOTS, SCREENSHOT_MAX_EDGE_PX);
  const fileInput = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function addScreenshots(files: FileList | null) {
    const problem = await screenshots.add(files);
    setAttachNote(
      problem === "too_many"
        ? `Up to ${MAX_IMPORT_SCREENSHOTS} screenshots`
        : problem === "unreadable"
          ? "Couldn't read that image — try a PNG or JPEG screenshot"
          : null,
    );
    if (fileInput.current) fileInput.current.value = "";
  }

  function changeUrl(next: string) {
    setUrl(next);
    // "Import anyway" was about the old link
    if (formState.step === "duplicate") setFormState({ step: "input" });
  }

  async function runImport(allowDuplicate: boolean) {
    if (inputMode === "url" && !url.trim()) return;
    if (inputMode === "text" && !recipeText.trim() && screenshots.photos.length === 0) {
      setFormState({ step: "error", message: "Paste the recipe text or add a screenshot.", tone: "warning" });
      return;
    }

    setFormState({ step: "parsing" });

    const { data, error, reply } = await apiFetch<
      ParsedRecipe & Partial<ImportedRecipe> & { sourceUrl?: string | null; sameName?: SavedRecipeRef | null }
    >(inputMode === "text" ? "/api/recipes/parse-text" : "/api/recipes/parse", {
      method: "POST",
      body: {
        ...(inputMode === "text"
          ? { text: recipeText.trim(), images: screenshots.photos.map((p) => p.base64), sourceUrl: url.trim() || undefined }
          : { url: url.trim() }),
        allowDuplicate: allowDuplicate || undefined,
      },
      timeoutMs: IMPORT_TIMEOUT_MS,
    });

    if (data) {
      // The server returns the link to save: short links resolved to the
      // canonical post, tracking params stripped
      const { sourceUrl, sameName, importWarnings, ...parsed } = data;
      if (sourceUrl !== undefined) setUrl(sourceUrl ?? "");
      setEditedRecipe(toEditableRecipe(parsed));
      setFormState({ step: "review", parsed, sameName: sameName ?? null, warnings: importWarnings ?? [] });
    } else if (reply?.reason === "duplicate") {
      setFormState({ step: "duplicate", recipe: reply.duplicate as SavedRecipeRef });
    } else if (reply?.canPaste) {
      // Import failed for a reason the user can work around (site blocks us,
      // private post, no recipe found): switch to Paste Text and keep the
      // link as the recipe's source
      setInputMode("text");
      if (typeof reply.sourceUrl === "string") setUrl(reply.sourceUrl);
      setFormState({ step: "error", message: `${error} ${inputMode === "text" ? PASTED_HINT : FALLBACK_HINT}`, tone: "warning" });
    } else {
      setFormState({ step: "error", message: error ?? "Failed to import the recipe", tone: "error" });
    }
  }

  async function handleSave() {
    if (!editedRecipe || formState.step !== "review") return;
    const review = formState;
    setFormState({ step: "saving" });

    // Editable fields come from the editor; everything Claude produced
    // that the user can't edit (flags, image, source) is kept.
    const { data, error } = await apiFetch<{ id: string }>("/api/recipes", {
      method: "POST",
      body: { ...withEdits(review.parsed, editedRecipe), sourceUrl: url.trim() || null },
      timeoutMs: SAVE_TIMEOUT_MS,
    });
    if (data) {
      router.push(`/recipes/${data.id}`);
    } else {
      setSaveError(error);
      setFormState(review);
    }
  }

  // ── Input step ──
  if (formState.step === "input" || formState.step === "error" || formState.step === "duplicate") {
    return (
      <div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runImport(false);
          }}
          className="space-y-4"
        >
          {/* First, so a fallback's reason is visible on a phone without scrolling */}
          {formState.step === "error" && (
            <div
              role="status"
              className={`rounded-xl border p-3 text-sm ${
                formState.tone === "warning"
                  ? "border-gold-light bg-gold-light/50 text-gold"
                  : "border-danger-light bg-danger-light/50 text-danger"
              }`}
            >
              {formState.message}
            </div>
          )}
          {formState.step === "duplicate" && (
            <div role="status" className="rounded-xl border border-gold-light bg-gold-light/50 p-3 text-sm text-text">
              <p>
                You already have <SavedRecipeName recipe={formState.recipe} />.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/recipes/${formState.recipe.id}`}
                  className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 font-medium text-white transition-colors hover:bg-primary-dark"
                >
                  View recipe
                </Link>
                <button
                  type="button"
                  onClick={() => runImport(true)}
                  className="min-h-11 rounded-lg border border-border bg-surface px-4 text-text-secondary transition-colors hover:bg-border-light"
                >
                  Import anyway
                </button>
              </div>
            </div>
          )}

          {inputMode === "url" ? (
            <div>
              <label
                htmlFor="url"
                className="mb-1 block text-sm font-medium text-text-secondary"
              >
                Recipe URL
              </label>
              <input
                id="url"
                type="url"
                value={url}
                onChange={(e) => changeUrl(e.target.value)}
                placeholder="Paste any recipe link — websites, TikTok, YouTube..."
                required
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
              />
              <p className="mt-1.5 text-xs text-text-muted">
                Works with recipe sites, TikTok, and YouTube.{" "}
                <button
                  type="button"
                  onClick={() => setInputMode("text")}
                  className="text-primary hover:text-primary-dark"
                >
                  Or paste recipe text instead
                </button>
              </p>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="recipe-text"
                  className="mb-1 block text-sm font-medium text-text-secondary"
                >
                  Recipe Text
                </label>
                <textarea
                  id="recipe-text"
                  value={recipeText}
                  onChange={(e) => setRecipeText(e.target.value)}
                  placeholder="Paste the recipe here — ingredients, instructions, whatever you have. It doesn't need to be perfectly formatted."
                  rows={8}
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
                />
                <div className="mt-2 space-y-2">
                  <AttachedPhotos photos={screenshots.photos} onRemove={screenshots.remove} noun="screenshot" />
                  <label
                    className={`inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-4 text-sm text-text-secondary transition-colors hover:bg-border-light ${screenshots.full ? "pointer-events-none opacity-50" : ""}`}
                  >
                    📷 Add screenshots ({screenshots.photos.length}/{MAX_IMPORT_SCREENSHOTS})
                    <input
                      ref={fileInput}
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => addScreenshots(e.target.files)}
                      disabled={screenshots.full}
                    />
                  </label>
                  {attachNote && <p role="alert" className="text-xs text-danger">{attachNote}</p>}
                </div>
                <p className="mt-1.5 text-xs text-text-muted">
                  For captions, screenshots of a post or recipe card, or anything that couldn&apos;t be auto-imported.{" "}
                  <button
                    type="button"
                    onClick={() => setInputMode("url")}
                    className="text-primary hover:text-primary-dark"
                  >
                    Or paste a URL instead
                  </button>
                </p>
              </div>
              {/* Optional source URL for text mode */}
              <div>
                <label
                  htmlFor="source-url"
                  className="mb-1 block text-sm font-medium text-text-secondary"
                >
                  Source URL <span className="text-text-muted">(optional)</span>
                </label>
                <input
                  id="source-url"
                  type="url"
                  value={url}
                  onChange={(e) => changeUrl(e.target.value)}
                  placeholder="https://www.instagram.com/..."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
                />
              </div>
            </>
          )}

          <button
            type="submit"
            className="rounded-lg bg-primary px-6 py-2 font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
          >
            Import Recipe
          </button>
        </form>
      </div>
    );
  }

  // ── Parsing step ──
  if (formState.step === "parsing") {
    const isVideo = isVideoSource(url);
    return (
      <div className="py-12 text-center">
        <div className="spinner mx-auto mb-4 h-8 w-8" />
        <p className="text-text-secondary">
          {inputMode === "text"
            ? screenshots.photos.length
              ? "Reading screenshots..."
              : "Analyzing recipe text..."
            : isVideo
              ? "Extracting recipe from video..."
              : "Fetching recipe and analyzing nutrition..."}
        </p>
        <p className="mt-1 text-sm text-text-muted">This may take a few seconds</p>
      </div>
    );
  }

  // ── Saving step ──
  if (formState.step === "saving") {
    return (
      <div className="py-12 text-center">
        <div className="spinner mx-auto mb-4 h-8 w-8" />
        <p className="text-text-secondary">Saving recipe...</p>
      </div>
    );
  }

  // ── Review step ──
  if (!editedRecipe || formState.step !== "review") return null;
  const { parsed, sameName, warnings } = formState;
  const reviewed = withEdits(parsed, editedRecipe);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-accent-light bg-accent-light/50 p-3 text-sm text-accent">
        Review the extracted recipe below. Edit any fields before saving.
      </div>

      {warnings.length > 0 && (
        <div role="note" aria-labelledby="import-warnings" className="rounded-xl border border-gold-light bg-gold-light/50 p-3 text-sm text-text">
          <h2 id="import-warnings" className="font-medium">Check before saving</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {sameName && sameRecipeName(sameName.title, editedRecipe.title) && (
        <div role="status" className="rounded-xl border border-gold-light bg-gold-light/50 p-3 text-sm text-text">
          You already have <SavedRecipeName recipe={sameName} />.{" "}
          {/* A new tab, so this import isn't lost */}
          <Link href={`/recipes/${sameName.id}`} target="_blank" className="font-medium text-primary underline">
            View it
          </Link>{" "}
          or save this one as well.
        </div>
      )}

      {reviewed.dietaryFlags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {reviewed.dietaryFlags.map((flag) => (
            <span key={flag} className="rounded-md bg-accent-light px-2 py-0.5 text-xs text-accent">
              {DIETARY_FLAG_LABELS[flag]}
            </span>
          ))}
        </div>
      )}

      <RecipeEditor value={editedRecipe} onChange={setEditedRecipe} />

      <NutritionBadge recipe={reviewed} />

      {saveError && (
        <div role="alert" className="rounded-xl border border-danger-light bg-danger-light/50 p-3 text-sm text-danger">
          {saveError}
        </div>
      )}

      <div className="flex gap-3 border-t border-border pt-4">
        <button
          type="button"
          onClick={handleSave}
          className="min-h-11 rounded-lg bg-primary px-6 py-2 font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
        >
          Save Recipe
        </button>
        <button
          type="button"
          onClick={() => {
            setFormState({ step: "input" });
            setEditedRecipe(null);
            setSaveError(null);
          }}
          className="min-h-11 rounded-lg border border-border px-6 py-2 text-text-secondary transition-colors hover:bg-border-light hover:text-text"
        >
          Start Over
        </button>
      </div>
    </div>
  );
}
