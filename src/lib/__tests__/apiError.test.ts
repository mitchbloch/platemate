import { expect, it, vi } from "vitest";
import { apiError } from "../apiError";

it("logs the cause and answers with the message only", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const cause = new Error('duplicate key value violates unique constraint "recipes_pkey"');
  const res = apiError(cause, "Failed to save recipe");
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "Failed to save recipe" });
  expect(log).toHaveBeenCalledWith(expect.stringContaining("Failed to save recipe"), cause);
});
