"use client";

import PageError from "@/components/PageError";

export default function GlobalError({ reset }: { reset: () => void }) {
  return <PageError title="Something went wrong" reset={reset} />;
}
