"use client";

import { useState, useEffect } from "react";
import Nav from "@/components/Nav";
import HouseholdSettings from "@/components/HouseholdSettings";
import HouseholdSwitcher from "@/components/HouseholdSwitcher";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";
import { rowToHousehold } from "@/lib/householdRow";
import type { Household } from "@/lib/types";

export default function SettingsPage() {
  const { user, loading, signOut } = useAuth();
  const [households, setHouseholds] = useState<Household[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadingHousehold, setLoadingHousehold] = useState(true);

  useEffect(() => {
    async function fetchHousehold() {
      if (!user) return;
      const supabase = createClient();

      const { data: profile } = await supabase
        .from("user_profiles")
        .select("active_household_id")
        .eq("id", user.id)
        .single();

      if (profile?.active_household_id) {
        // Row security returns only the households they belong to
        const { data } = await supabase.from("households").select("*").order("name");
        setHouseholds((data ?? []).map(rowToHousehold));
        setActiveId(profile.active_household_id);
      }
      setLoadingHousehold(false);
    }

    if (!loading) {
      fetchHousehold();
    }
  }, [user, loading]);

  const household = households.find((h) => h.id === activeId);

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="mb-6 font-display text-2xl font-semibold tracking-tight text-text">Settings</h1>

        {loading ? (
          <div className="h-20 animate-pulse rounded-2xl bg-border-light" />
        ) : (
          <div className="space-y-6">
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-warm">
              <h2 className="mb-2 text-sm font-medium text-text-muted">Account</h2>
              <p className="mb-4 text-text">{user?.email}</p>
              <button
                onClick={signOut}
                className="rounded-lg border border-border px-4 py-2 text-sm text-text-secondary transition-colors hover:bg-border-light hover:text-text"
              >
                Sign out
              </button>
            </div>

            {loadingHousehold ? (
              <div className="h-40 animate-pulse rounded-2xl bg-border-light" />
            ) : household && user ? (
              <>
                <HouseholdSwitcher households={households} activeId={household.id} />
                <HouseholdSettings household={household} currentUserId={user.id} />
              </>
            ) : null}
          </div>
        )}
      </main>
    </>
  );
}
