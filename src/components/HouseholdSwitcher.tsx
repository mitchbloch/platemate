"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/apiFetch";
import { openFresh } from "@/lib/navigation";
import FilterSelect from "./FilterSelect";

/** Which household the app shows. Nothing for someone in only one. */
export default function HouseholdSwitcher({ households, activeId }: { households: { id: string; name: string }[]; activeId: string }) {
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (households.length < 2) return null;

  async function switchTo(id: string) {
    if (id === activeId || switching) return;
    setSwitching(true);
    setError(null);
    const { ok, error } = await apiFetch("/api/user/profile", { method: "PATCH", body: { activeHouseholdId: id } });
    if (ok) return openFresh("/settings");
    setSwitching(false);
    setError(`Couldn't switch. ${error}.`);
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-6 shadow-warm">
      <h2 className="mb-2 text-sm font-medium text-text-muted">Household</h2>
      <FilterSelect label="Household" value={activeId} options={households.map(({ id, name }) => [id, name] as const)} onChange={switchTo} />
      {switching && <p role="status" className="mt-2 text-sm text-text-muted">Switching...</p>}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
