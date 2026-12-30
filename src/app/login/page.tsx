"use client";

import { createClient } from "@/lib/supabase/client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { AuthCard, AuthError, AuthField, authButtonClass } from "@/components/AuthForm";
import ForgotPassword from "@/components/ForgotPassword";
import { safeInternalPath } from "@/lib/navigation";

function LoginForm() {
  const searchParams = useSearchParams();
  // Where to go after signing in (e.g. a shared recipe you were sent)
  const next = safeInternalPath(searchParams.get("next")) ?? "/";
  const signupHref = next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [forgot, setForgot] = useState(searchParams.get("forgot") === "1");
  const router = useRouter();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    router.push(next);
    router.refresh();
  }

  if (forgot) {
    return <ForgotPassword email={email} onEmailChange={setEmail} onBack={() => { setForgot(false); setError(null); }} />;
  }

  return (
    <AuthCard subtitle="Sign in to plan your meals">
      <form onSubmit={handleLogin} className="space-y-4">
        <AuthField id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <AuthField id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <AuthError>{error}</AuthError>
        <button type="submit" disabled={loading} className={authButtonClass}>
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => setForgot(true)}
        className="mx-auto mt-3 flex min-h-11 items-center px-3 text-sm text-primary hover:text-primary-dark"
      >
        Forgot password?
      </button>

      <p className="mt-3 text-center text-sm text-text-muted">
        Don&apos;t have an account?{" "}
        <Link href={signupHref} className="text-primary hover:text-primary-dark">
          Sign up
        </Link>
      </p>
    </AuthCard>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
