import { describe, expect, it } from 'vitest';
import { excerptOf } from './excerpt';

describe('excerptOf', () => {
  it('reads as text', () => {
    const body = '# Title\n\n![cover](https://a.example/b.png)\n\nHello **world**, see [my page](https://a.example/(x)) <b>now</b>.\n\n```\ncode\n```\nEnd https://a.example/z';
    expect(excerptOf(body)).toBe('Title Hello world , see my page) now . End');
    expect(excerptOf('word '.repeat(100))).toHaveLength(200);
    expect(excerptOf(undefined)).toBe('');
  });

  it('finds the text after a long gallery', () => {
    expect(excerptOf('![p](https://a.example/p.png)\n'.repeat(200) + 'The story')).toBe('The story');
  });

  it('never shows half an image where a long post is cut', () => {
    for (let pad = 0; pad < 40; pad++) {
      expect(excerptOf('x'.repeat(pad) + '\n' + '![p](https://a.example/p.png)\n'.repeat(700))).toBe('x'.repeat(pad));
    }
  });

  it('keeps a long first paragraph', () => {
    expect(excerptOf('# Title\n' + 'word '.repeat(5000))).toContain('word word');
  });

  it('leaves out a code block that a long post is cut in', () => {
    expect(excerptOf('Story\n```\n' + 'code line\n'.repeat(3000) + '```\nEnd')).toBe('Story');
  });

  it('keeps the text after a fence that is never closed in a short post', () => {
    expect(excerptOf('Story\n```\nmore')).toContain('more');
  });

  it.each(['<', '[', '![', '[a](', '![](', '```', '#', '~'])('stays fast on a long run of %s', (part) => {
    const start = performance.now();
    excerptOf(part.repeat(30_000));
    expect(performance.now() - start).toBeLessThan(500);
  });
});
