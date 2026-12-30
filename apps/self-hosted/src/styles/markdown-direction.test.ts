import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// render-helper writes the direction of a list, a table and a quote; a rule for the left side would
// leave the bullets and the bar of a text that runs from right to left on the wrong one.
const HERE = dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(join(HERE, 'blog-markdown.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

const declarations = (selector: string) =>
  Array.from(CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter((rule) =>
      rule[1].split(',').some((s) => s.trim() === `.markdown-body ${selector}`),
    )
    .map((rule) => rule[2])
    .join(';');

describe('a text that runs from right to left', () => {
  it('has the bar of a quote, the bullets and the numbers on its side', () => {
    expect(declarations('blockquote')).toMatch(
      /padding: 0;\s*padding-inline-start: 29px/,
    );
    expect(declarations('blockquote')).toMatch(
      /border-inline-start: 3px solid/,
    );
    expect(declarations('blockquote')).not.toMatch(/-left/);
    for (const list of ['ul', 'ol']) {
      expect(declarations(list)).toMatch(/padding-inline-start: 2em/);
      expect(declarations(list)).not.toMatch(/padding-left/);
    }
    expect(declarations('li[dir]')).toMatch(/list-style-position: inside/);
  });

  it('has its tables on the right', () => {
    expect(declarations("table[dir='rtl']")).toMatch(/margin-left: auto/);
  });
});
