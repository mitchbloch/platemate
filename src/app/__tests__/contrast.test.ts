// Text has to stay readable: 4.5:1 is the WCAG AA minimum for normal text
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8");
const color = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9A-Fa-f]{6});`))?.[1] ?? name;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [dark, light] = [luminance(color(a)), luminance(color(b))].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

describe("text contrast", () => {
  const pages = ["bg", "surface"];
  it.each([
    ["text", [...pages, "border-light", "gold-light", "danger-light", "accent-light"]],
    ["text-secondary", [...pages, "border-light", "gold-light", "danger-light"]],
    ["text-muted", [...pages, "border-light"]],
    ["accent", [...pages, "accent-light"]],
    ["gold", [...pages, "gold-light"]],
    ["danger", [...pages, "border-light", "danger-light"]],
    ["primary", pages],
    ["primary-dark", [...pages, "primary-light"]],
    ["#FFFFFF", ["primary", "danger"]],
  ])("%s is readable on %j", (text, backgrounds) => {
    for (const background of backgrounds) expect(contrast(text, background), background).toBeGreaterThanOrEqual(4.5);
  });

  it("can be zoomed", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).not.toMatch(/maximumScale|userScalable/);
  });
});
