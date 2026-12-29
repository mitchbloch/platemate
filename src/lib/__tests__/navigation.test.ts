import { describe, expect, it } from "vitest";
import { backLinkFor, safeInternalPath } from "../navigation";

describe("safeInternalPath", () => {
  it("accepts same-origin paths with query strings", () => {
    expect(safeInternalPath("/plan?add=1&q=chicken")).toBe("/plan?add=1&q=chicken");
  });
  it("rejects anything that could leave the origin", () => {
    expect(safeInternalPath("//evil.com/x")).toBeNull();
    expect(safeInternalPath("https://evil.com")).toBeNull();
    expect(safeInternalPath("/\\evil.com")).toBeNull();
    expect(safeInternalPath(undefined)).toBeNull();
    expect(safeInternalPath(["/plan"])).toBeNull();
  });
  it.each(["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\t/evil.com", "/.//evil.com", "/x/..//evil.com", "/%2e//evil.com", "https:evil.com", "//", "/\\", ""])(
    "rejects %j",
    (value) => expect(safeInternalPath(value)).toBeNull(),
  );
  it("keeps real paths as they are", () => {
    for (const path of ["/", "/ok?x=1#y", "/@evil.com", "/r/abc", "/signup?step=household&next=%2Fr%2Fabc", "/plan?add=1&q=cr%C3%A8me"]) {
      expect(safeInternalPath(path)).toBe(path);
    }
  });
  it("only ever returns a path on this site, whatever the pieces", () => {
    const pieces = ["/", "\\", "\t", ".", "%2e", "@", ":", "evil.com"];
    let accepted = 0;
    const tryAll = (value: string, left: number) => {
      const path = safeInternalPath(value);
      if (path !== null) {
        accepted++;
        const stays = path.startsWith("/") && !/^[/\\]{2}/.test(path) && new URL(path, "https://app.test").origin === "https://app.test";
        if (!stays) throw new Error(`${JSON.stringify(value)} gave ${JSON.stringify(path)}`);
      }
      if (left > 0) for (const piece of pieces) tryAll(value + piece, left - 1);
    };
    tryAll("/", 4);
    expect(accepted).toBeGreaterThan(100);
  });
});

describe("backLinkFor", () => {
  it("returns to the plan page with its picker state when that is where you came from", () => {
    expect(backLinkFor("/plan?add=1&q=tofu")).toEqual({ href: "/plan?add=1&q=tofu", label: "Back to plan" });
  });
  it("returns home", () => {
    expect(backLinkFor("/")).toEqual({ href: "/", label: "Back to home" });
  });
  it("defaults to the recipe library", () => {
    expect(backLinkFor(undefined)).toEqual({ href: "/recipes", label: "Back to recipes" });
    expect(backLinkFor("https://evil.com")).toEqual({ href: "/recipes", label: "Back to recipes" });
  });
});
