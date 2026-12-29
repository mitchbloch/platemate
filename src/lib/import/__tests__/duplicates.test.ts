import { describe, expect, it, vi } from "vitest";

vi.mock("../../recipes", () => ({ listRecipeSources: vi.fn() }));
import { recipeLinkKey } from "../duplicates";

const same = (a: string, b: string) => recipeLinkKey(a) === recipeLinkKey(b);

describe("recipeLinkKey", () => {
  it.each([
    ["http://www.example.com/soup/", "https://example.com/soup"],
    ["https://m.example.com/soup", "https://EXAMPLE.com/soup#comments"],
    ["https://example.com/soup?utm_source=pin&fbclid=1", "https://example.com/soup"],
    ["https://example.com/r?id=1&lang=en", "https://example.com/r?lang=en&id=1"],
    ["https://youtu.be/8j5Z9IHEAj8?si=abc", "https://www.youtube.com/watch?v=8j5Z9IHEAj8&t=30"],
    ["https://www.youtube.com/shorts/8j5Z9IHEAj8", "https://m.youtube.com/watch?v=8j5Z9IHEAj8"],
  ])("%s = %s", (a, b) => expect(same(a, b)).toBe(true));

  it.each([
    ["https://example.com/soup", "https://example.com/stew"],
    ["https://example.com/r?id=1", "https://example.com/r?id=2"],
    ["https://example.com/soup", "https://blog.example.com/soup"],
    // Only YouTube's own `v` parameter is a video id
    ["https://a.com/r?v=8j5Z9IHEAj8", "https://b.com/r?v=8j5Z9IHEAj8"],
  ])("%s ≠ %s", (a, b) => expect(same(a, b)).toBe(false));

  it("has no key for something that isn't a link", () => expect(recipeLinkKey("grandma")).toBeNull());
});
