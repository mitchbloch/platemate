import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Anthropic retires model ids: a hard-coded one that was missed took every
// import down in 2026. Keep them all in src/lib/models.ts.
const ROOT = path.resolve(__dirname, "../../..");
const MODEL_ID = /claude-(?:[a-z]+-)?\d[\w.-]*/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f))
    .map((f) => path.join(dir, f));
}

describe("Claude model ids", () => {
  it("are written only in src/lib/models.ts", () => {
    const files = [...sourceFiles("src"), ...sourceFiles("scripts")];
    expect(files).toContain(path.join("src", "lib", "models.ts"));

    const strays = files
      .filter((f) => f !== path.join("src", "lib", "models.ts"))
      .flatMap((f) => (readFileSync(path.join(ROOT, f), "utf8").match(MODEL_ID) ?? []).map((id) => `${f}: ${id}`));
    expect(strays).toEqual([]);
  });
});
