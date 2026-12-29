"use client";

import { useState } from "react";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { AuthCard, AuthError, AuthField, authButtonClass } from "./AuthForm";

interface Props {
  email: string;
  onEmailChange: (email: string) => void;
  onBack: () => void;
}

/** Asks for an email with a link to `/reset-password`. */
export default function ForgotPassword({ email, onEmailChange, onBack }: Props) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSending(true);
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim());
    setSending(false);
    if (isAuthRetryableFetchError(error)) {
      setError("Couldn't reach the server. Check your connection and try again.");
      return;
    }
    // Some other errors only happen when the email has an account, so showing
    // them would tell a stranger who uses the app. They are in Supabase's logs.
    setSent(true);
  }

  return (
    <AuthCard subtitle="Set a new password">
      {sent ? (
        <div role="status" className="space-y-3 text-center text-text">
          <p>If there&rsquo;s an account for <strong className="break-words">{email.trim()}</strong>, a link to set a new password is on its way.</p>
          <p className="text-sm text-text-muted">It can take a few minutes. Look in your spam folder too.</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <AuthField id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => onEmailChange(e.target.value)} />
          <AuthError>{error}</AuthError>
          <button type="submit" disabled={sending} className={authButtonClass}>
            {sending ? "Sending..." : "Email me a link"}
          </button>
        </form>
      )}
      <button type="button" onClick={onBack} className="mx-auto mt-3 flex min-h-11 items-center px-3 text-sm text-primary hover:text-primary-dark">
        Back to sign in
      </button>
    </AuthCard>
  );
}
