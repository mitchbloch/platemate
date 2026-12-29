"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { rememberWeek } from "@/lib/weekDates";

/** Link to Plan or Grocery for a given week. They open on `defaultWeek` by
 *  themselves, so any other week is remembered as picked. */
export default function WeekLink({ href, week, defaultWeek, className, children }: {
  href: "/plan" | "/grocery";
  week: string;
  defaultWeek: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} onClick={() => week !== defaultWeek && rememberWeek(week)} className={className}>
      {children}
    </Link>
  );
}
