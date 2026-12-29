// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { active_household_id: "h" } }) }) }) }),
  }),
}));

import SignupPage from "../page";

beforeEach(() => router.replace.mockClear());

it.each([
  ["/%2Fevil.com", "/"],
  ["/%09/evil.com", "/"],
  ["/r/abc", "/r/abc"],
])("sends someone already set up from next=%s to %s", async (next, target) => {
  window.history.replaceState(null, "", `/signup?next=${next}`);
  render(<SignupPage />);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(target));
});
