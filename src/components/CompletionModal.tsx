"use client";

import { useDialog } from "@/hooks/useDialog";

interface CompletionModalProps {
  onGoBack: () => void;
  onComplete: () => void;
}

export default function CompletionModal({
  onGoBack,
  onComplete,
}: CompletionModalProps) {
  const dialogRef = useDialog(onGoBack);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="completion-title"
        aria-describedby="completion-text"
        tabIndex={-1}
        className="mx-4 w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-warm-lg focus:outline-none"
      >
        <h2 id="completion-title" className="font-display text-lg font-semibold text-text">
          All done!
        </h2>
        <p id="completion-text" className="mt-2 text-sm text-text-secondary">
          You&apos;ve checked off everything on your list. Nice work!
        </p>
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onGoBack}
            className="min-h-11 flex-1 rounded-lg border border-border px-4 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-border-light"
          >
            Go Back
          </button>
          <button
            type="button"
            onClick={onComplete}
            className="min-h-11 flex-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
          >
            Complete &amp; Next Week
          </button>
        </div>
      </div>
    </div>
  );
}
