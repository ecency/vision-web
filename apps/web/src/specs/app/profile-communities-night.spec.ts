// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Issue #2282: the night theme overrides `.bg-white`, not `bg-white/80`, so a card with
// only the translucent white stayed white under the night theme's light text.
describe("profile communities cards", () => {
  it("carry a night-theme background next to every translucent white", () => {
    const file = path.join(
      process.cwd(),
      "src/app/(dynamicPages)/profile/[username]/communities/_page.tsx"
    );
    const classNames = fs.readFileSync(file, "utf8").match(/className="[^"]*\bbg-white\/\d+[^"]*"/g) ?? [];
    expect(classNames.length).toBeGreaterThan(0);
    for (const c of classNames) expect(c).toMatch(/\bdark:bg-dark-\d+\b/);
  });
});
