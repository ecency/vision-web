import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, Logger } from "sass";
import { describe, it, expect } from "vitest";

/**
 * The weakness badge and the attack buttons both get their colour from an
 * inline --c set by the game component. jsdom applies no stylesheet, so the
 * compiled CSS is asserted instead: each must paint its background from --c.
 */

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, "../../..");

// Every declaration the compiled sheet applies to one exact selector.
function declarationsFor(selector: string): string[] {
  const { css } = compile(resolve(src, "app/raidstead/raidstead.scss"), { logger: Logger.silent });
  return Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter((m) => m[1].split(",").some((s) => s.trim() === selector))
    .flatMap((m) => m[2].split(";").map((d) => d.trim()))
    .filter(Boolean);
}

// Any background-* declaration counts: an image or gradient would cover the colour.
const background = (selector: string) =>
  declarationsFor(selector).filter((d) => /^background(-\w+)?\s*:/.test(d));

describe("raidstead type colours", () => {
  it("paints an attack button from --c", () => {
    const [rule, ...rest] = background(".raidstead .rs-atk");
    expect(rest).toEqual([]);
    expect(rule).toMatch(/^background:\s*var\(--c\b/);
  });

  it("paints a known weakness badge from --c", () => {
    const [rule, ...rest] = background(".raidstead .rs-weak.known");
    expect(rest).toEqual([]);
    expect(rule).toMatch(/^background:\s*var\(--c\b/);
  });
});

describe("raidstead build card", () => {
  // the scene lays the boss, the wasp and the heroes in the slot: the card stays out of it
  it("takes its own row with the actions, not the field", () => {
    const rules = declarationsFor(".raidstead .rs-nudge");
    expect(rules.filter((d) => /^grid-area\s*:/.test(d))).toEqual([]);
    expect(rules).toContain("grid-column: 1/-1");
  });
});

describe("raidstead attack labels", () => {
  // "Signal attack" fits one line on a 360px phone only when sized by the button itself
  it("sizes the label by the button's own width", () => {
    expect(declarationsFor(".raidstead .rs-atk")).toContain("container-type: inline-size");
    // the last size wins: a font shorthand after it would undo the button sizing
    const sizes = declarationsFor(".raidstead .rs-atk b").filter((d) => /^font(-size)?\s*:/.test(d));
    expect(sizes.at(-1)).toMatch(/^font-size:\s*clamp\(\s*\d+px,\s*[\d.]+cqi,\s*18px\s*\)$/);
  });
});

// The declarations that win for one exact selector on a screen of this size: jsdom has
// no layout, so the compiled sheet is read, later rules over earlier ones.
function onScreen(selector: string, width: number, height: number): Record<string, string> {
  const { css } = compile(resolve(src, "app/raidstead/raidstead.scss"), { logger: Logger.silent });
  const holds = (condition: string) => {
    const [, name, value] = /\(([\w-]+):\s*([^)]+)\)/.exec(condition) ?? [];
    const [a, b = 1] = (value ?? "").split("/").map(parseFloat);
    switch (name) {
      case "min-width": return width >= a;
      case "max-width": return width <= a;
      case "min-height": return height >= a;
      case "max-height": return height <= a;
      case "min-aspect-ratio": return width / height >= a / b;
      case "orientation": return value === (width > height ? "landscape" : "portrait");
      default: return false;
    }
  };
  const applies = (query: string) => query.split(",").some((q) => q.split(" and ").every(holds));
  const won: Record<string, string> = {};
  for (const [, query, block, rule] of css.matchAll(/^@media ([^{]+)\{\n([\s\S]*?)^\}|^([^@{}]+\{[^{}]*\})/gm)) {
    if (query && !applies(query)) continue;
    for (const [, selectors, body] of (block ?? rule).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
      for (const d of body.split(";").map((x) => x.trim()).filter(Boolean)) won[d.slice(0, d.indexOf(":"))] = d.slice(d.indexOf(":") + 1).trim();
    }
  }
  return won;
}

describe("raidstead message line", () => {
  it.each([[360, 640], [390, 844], [800, 360], [932, 430]])("floats over the field on a %ix%i phone, so a message never makes the pest smaller", (width, height) => {
    expect(onScreen(".raidstead .rs-toast", width, height)).toMatchObject({ position: "absolute", "pointer-events": "none" });
  });

  it("keeps its own row on a desktop", () => {
    expect(onScreen(".raidstead .rs-toast", 1280, 800).position).not.toBe("absolute");
  });
});

describe("raidstead raiders board", () => {
  // a phone on its side can be over 900px wide: docked, the board took most of the field's height
  it("docks on a desktop, not on a phone held sideways, however wide", () => {
    expect(onScreen(".raidstead .rs-board", 1280, 800).display).toBe("block");
    for (const [width, height] of [[800, 360], [915, 412], [1000, 500]]) {
      expect(onScreen(".raidstead .rs-board", width, height).display, `${width}x${height}`).toBe("none");
    }
  });
});
