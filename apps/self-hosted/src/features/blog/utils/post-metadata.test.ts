import type { Entry } from '@ecency/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { postDescription, postLocation, postTags } from './post-metadata';

const entry = (json_metadata: unknown, community?: string) =>
  ({ json_metadata, community }) as unknown as Entry;

// The author writes the metadata, and React throws on an object where it
// expects text: one such post would take the whole blog down.
describe('post metadata', () => {
  it('returns what is text', () => {
    const post = entry({ tags: ['hive-1', 'art'], description: 'About', location: { address: 'Vilnius' } }, 'hive-1');
    expect(postTags(post)).toEqual(['art']);
    expect(postDescription(post)).toBe('About');
    expect(postLocation(post)).toBe('Vilnius');
    expect(postLocation(entry({ location: 'Kaunas' }))).toBe('Kaunas');
  });

  it('leaves out everything else', () => {
    expect(postTags(entry({ tags: [{}, null, 1, ['x'], '', 'art', 'art'] }))).toEqual(['art']);
    expect(postTags(entry({ tags: 'art' }))).toEqual([]);
    for (const value of [{}, [], 1, true, null]) {
      expect(postDescription(entry({ description: value }))).toBeUndefined();
      expect(postLocation(entry({ location: { address: value } }))).toBeUndefined();
      expect(postLocation(entry({ location: value }))).toBeUndefined();
    }
    for (const metadata of [null, undefined, 'text', []]) {
      expect(postTags(entry(metadata))).toEqual([]);
      expect(postDescription(entry(metadata))).toBeUndefined();
      expect(postLocation(entry(metadata))).toBeUndefined();
    }
  });

  it.each([
    'features/blog/components/blog-post-item.tsx',
    'features/blog/components/blog-post-header.tsx',
    'features/blog/components/blog-post-footer.tsx',
    'themes/journal/journal-post-card.tsx',
    'themes/magazine/magazine-archive.tsx',
    'themes/gallery/gallery-post-card.tsx',
  ])('is what %s reads', (file) => {
    const source = readFileSync(join(__dirname, '../../..', file), 'utf8');
    expect(source).not.toMatch(/json_metadata\s*(\?\.|\.)\s*(tags|description|location)/);
  });
});
