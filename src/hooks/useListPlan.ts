"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/apiFetch";
import type { ListPlan } from "@/lib/listPlan";

/** The plan can change on the other phone, which nothing announces. */
export const LIST_PLAN_REFRESH_MS = 60_000;

/** Whether the week's grocery list matches its plan, kept up to date while the
 *  page is in view. Null until known for this week. */
export function useListPlan(weekStart: string, initial: ListPlan) {
  const [known, setKnown] = useState({ week: weekStart, plan: initial });
  // Answers to a question asked before the last change are ignored
  const asked = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++asked.current;
    const { data } = await apiFetch<ListPlan>(`/api/grocery-lists/plan?week=${weekStart}`);
    if (data?.planned && mine === asked.current) setKnown({ week: weekStart, plan: data });
  }, [weekStart]);

  const setListPlan = useCallback((plan: ListPlan) => {
    asked.current++;
    setKnown({ week: weekStart, plan });
  }, [weekStart]);

  useEffect(() => {
    const refreshInView = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    // Also at first: going back in the browser shows the page as it was
    refreshInView();
    const timer = setInterval(refreshInView, LIST_PLAN_REFRESH_MS);
    document.addEventListener("visibilitychange", refreshInView);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshInView);
    };
  }, [refresh]);

  return { listPlan: known.week === weekStart ? known.plan : null, setListPlan };
}
