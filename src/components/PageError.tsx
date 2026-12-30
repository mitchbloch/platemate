"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";
import Nav from "./Nav";

/** What a page shows when it failed to load. */
export default function PageError({ title, reset }: { title: string; reset: () => void }) {
  const router = useRouter();

  // `reset` alone shows the same failed answer again: the page has to be
  // asked for anew
  function retry() {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <div role="alert" className="rounded-2xl border border-danger-light bg-danger-light/50 p-8 text-center">
          <h1 className="mb-2 font-display text-lg font-semibold text-text">{title}</h1>
          <p className="mb-4 text-sm text-text-secondary">Check your connection and try again. Nothing you saved is lost.</p>
          <button
            type="button"
            onClick={retry}
            className="min-h-11 rounded-lg bg-primary px-5 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
          >
            Try again
          </button>
        </div>
      </main>
    </>
  );
}
