import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileString, Logger } from "sass";
import { describe, expect, it } from "vitest";

/**
 * render-helper writes the direction of a list, a table and a quote, the number a list starts at and
 * the alignment of a column. jsdom applies no stylesheet, so the compiled CSS is asserted: a rule for
 * the left side, or one that names a side for every cell, would undo them.
 */
const src = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function declarationsIn(sheets: string[]) {
  const { css } = compileString(sheets.map((sheet) => `@import "${sheet}";`).join("\n"), {
    loadPaths: [src],
    logger: Logger.silent
  });
  const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({
    selectors: m[1].split(",").map((s) => s.trim()),
    body: m[2]
  }));
  return (selector: string) =>
    rules
      .filter((rule) => rule.selectors.some((s) => s.endsWith(`.markdown-view ${selector}`)))
      .map((rule) => rule.body)
      .join(";");
}

describe.each([
  ["the renderer's sheet", ["features/post-renderer/ecency-renderer"]],
  ["the page's sheet", ["styles/variables", "styles/mixins", "styles/bootstrap_vars", "styles/markdown"]]
])(
  "%s",
  (_, sheets) => {
    const declarations = declarationsIn(sheets);

    it("has the bar of a quote on the side its text starts", () => {
      const quote = declarations("blockquote");
      expect(quote).toMatch(/padding-inline-start: 10px/);
      expect(quote).toMatch(/border-inline-start-width: 4px/);
      expect(quote).toMatch(/border-inline-start-style: solid/);
      expect(quote).not.toMatch(/-left|border-l-/);
    });

    it("has room for the bullets and numbers on the side the list starts", () => {
      expect(declarations("ol")).toMatch(/padding-inline-start: 40px/);
      expect(declarations("ul")).toMatch(/padding-inline-start: 40px/);
      expect(declarations("ol") + declarations("ul")).not.toMatch(/padding-left/);
      // An item of the other direction has its bullet beside its text, not outside of the list.
      expect(declarations("li[dir]")).toMatch(/list-style-position: inside/);
    });

    it("numbers the steps of a numbered list, and not the bullets in it", () => {
      expect(declarations("ol")).toMatch(/list-style: decimal/);
      expect(declarations("ul")).toMatch(/list-style: disc/);
    });

    it("leaves a cell on the side of its column", () => {
      expect(declarations("table th")).not.toMatch(/text-left|text-align/);
      expect(declarations("table th:not([align])")).toMatch(/text-align: start/);
      expect(declarations("table td") + declarations("table th")).not.toMatch(/border-r\b/);
    });

    it("has a table that starts from the right on the right", () => {
      expect(declarations("table[dir=rtl]")).toMatch(/margin-left: auto/);
    });
  }
);
