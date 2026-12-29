"use client";

import { useEffect } from "react";
import { getGroceryQueue } from "@/hooks/useGroceryQueue";

/** Sends check-offs left unsaved when the app was closed, whichever page it
 *  reopens on. */
export default function PendingGroceryChanges() {
  useEffect(() => getGroceryQueue().start(), []);
  return null;
}
