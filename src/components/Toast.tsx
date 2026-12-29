"use client";

import { useState, useCallback, useRef } from "react";

export type ToastType = "success" | "error";

interface ToastMessage {
  id: number;
  text: string;
  type: ToastType;
}

/** Errors stay longer: they say what to do next. */
const SHOWN_MS: Record<ToastType, number> = { success: 3000, error: 6000 };

export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const nextId = useRef(0);

  const showToast = useCallback((text: string, type: ToastType = "error") => {
    const id = nextId.current++;
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, SHOWN_MS[type]);
  }, []);

  return { toasts, showToast };
}

/** `raised`: leaves room for a bar at the bottom of the page. */
export function ToastContainer({ toasts, raised = false }: { toasts: ToastMessage[]; raised?: boolean }) {
  return (
    // bottom-24 clears the mobile tab bar
    <div aria-live="polite" className={`pointer-events-none fixed left-4 right-4 z-50 flex flex-col items-end gap-2 ${raised ? "bottom-52 sm:bottom-36" : "bottom-24 sm:bottom-4"}`}>
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`animate-fade-in-up rounded-xl px-4 py-2.5 text-sm font-medium shadow-warm-lg ${
            toast.type === "error"
              ? "bg-danger text-white"
              : "bg-accent text-white"
          }`}
        >
          {toast.text}
        </div>
      ))}
    </div>
  );
}
