import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The tab row (Posts, Blog, About) scrolls sideways on a narrow screen, so it is a scroll
 * container, and CSS then makes its other axis scrollable too (overflow-y computes to auto).
 * The tabs used to sit 1px lower than the row (-mb-px, meant to lay the active indicator over
 * the divider). That 1px overflowed the row, so it scrolled vertically and browsers that always
 * show scrollbars drew one beside the tabs. The overlap never showed anyway: a scroll container
 * clips its children at the divider.
 *
 * jsdom applies no CSS, so this pins the source: the divider is drawn INSIDE the row, the tabs
 * do not reach past it, and the vertical axis is closed.
 */
const SOURCE = readFileSync(new URL('./blog-navigation.tsx', import.meta.url), 'utf8');

const navClass = SOURCE.match(/<nav className="([^"]*)"/)?.[1] ?? '';

describe('blog navigation tab row', () => {
  it('is the horizontally scrolling row this is about', () => {
    expect(navClass.split(' ')).toContain('overflow-x-auto');
  });

  it('cannot scroll vertically', () => {
    expect(navClass.split(' ')).toContain('overflow-y-hidden');
  });

  it('has no tab reaching past the bottom of the row', () => {
    expect(SOURCE).not.toMatch(/-mb-px/);
  });

  it('draws its divider inside the row, under the active indicator', () => {
    // A border sits outside the padding box the tabs are clipped to; an inset shadow is
    // painted beneath them, so the 2px active indicator covers the 1px rule.
    expect(navClass.split(' ')).not.toContain('border-b');
    expect(navClass).toContain('shadow-[inset_0_-1px_0_var(--theme-border)]');
  });
});
