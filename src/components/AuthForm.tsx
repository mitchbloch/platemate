import type { ComponentProps, ReactNode } from "react";

/** The page around the signed-out forms. */
export function AuthCard({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm animate-fade-in-up">
        <h1 className="mb-2 text-center font-display text-3xl font-semibold tracking-tight text-text">Platemate</h1>
        <p className="mb-8 text-center text-text-secondary">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}

export function AuthField({ id, label, ...input }: { id: string; label: string } & ComponentProps<"input">) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-text-secondary">{label}</label>
      <input
        id={id}
        required
        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-text focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-light"
        {...input}
      />
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm text-danger">{children}</p> : null;
}

export const authButtonClass =
  "block w-full rounded-lg bg-primary py-2 text-center font-medium text-white shadow-warm transition-colors hover:bg-primary-dark disabled:opacity-50";
