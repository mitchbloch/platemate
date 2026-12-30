"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { AuthCard, AuthError, AuthField, authButtonClass } from "@/components/AuthForm";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";
import { createClient } from "@/lib/supabase/client";

const OFFLINE = "Couldn't reach the server. Check your connection and try again.";
const noChanges = () => () => {};

/** Where the link in the password email leads. The token is in the part of
 *  the address after "#", which browsers don't send to any server. */
export default function ResetPasswordPage() {
  const hash = useSyncExternalStore<string | null>(noChanges, () => window.location.hash, () => null);
  const token = hash === null ? null : new URLSearchParams(hash.slice(1)).get("token_hash");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [state, setState] = useState<"form" | "expired" | "done">("form");
  // The token works once; after that, a retry only needs to save
  const verified = useRef(false);

  async function save(): Promise<string | null> {
    const { auth } = createClient();
    if (!verified.current) {
      const { error } = await auth.verifyOtp({ type: "recovery", token_hash: token! });
      if (isAuthRetryableFetchError(error)) return OFFLINE;
      if (error) {
        setState("expired");
        return null;
      }
      verified.current = true;
    }
    const { error } = await auth.updateUser({ password });
    if (error) return isAuthRetryableFetchError(error) ? OFFLINE : error.message;
    setState("done");
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (password !== repeat) return setError("The passwords don't match.");
    setError(null);
    setSaving(true);
    setError(await save());
    setSaving(false);
  }

  if (hash === null) return <AuthCard subtitle="Set a new password">{null}</AuthCard>;

  if (state === "done") {
    return (
      <AuthCard subtitle="Your password is changed">
        <p className="mb-4 text-center text-text">If you use Platemate from your Home Screen, open it there and sign in with the new password.</p>
        <Link href="/" className={authButtonClass}>Continue here</Link>
      </AuthCard>
    );
  }

  if (state === "expired" || !token) {
    return (
      <AuthCard subtitle="This link doesn't work anymore">
        <p className="mb-4 text-center text-text">Links work once and expire after a while. Ask for a new one.</p>
        <Link href="/login?forgot=1" className={authButtonClass}>Get a new link</Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard subtitle="Set a new password">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <AuthField id="password" label={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <AuthField id="repeat" label="Type it again" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        <AuthError>{error}</AuthError>
        <button type="submit" disabled={saving} className={authButtonClass}>
          {saving ? "Saving..." : "Save password"}
        </button>
      </form>
    </AuthCard>
  );
}
