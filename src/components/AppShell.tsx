"use client";

import { useRef, type ReactNode } from "react";
import { useViewportRecovery } from "@/hooks/useViewportRecovery";

/**
 * Full-height page for phones: <main> scrolls and the tab bar (<Nav docked />)
 * sits below it as a normal row, so it can never cover the content. Styles
 * live under `.app-shell` in globals.css. From `sm` up it has no effect.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useViewportRecovery(ref);
  return (
    <div ref={ref} className="app-shell">
      {children}
    </div>
  );
}
