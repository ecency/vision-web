// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/core', () => ({
  InstanceConfigManager: { useConfig: () => true },
  formatRelativeTime: () => 'now',
}));
vi.mock('@/features/shared/user-avatar', () => ({ UserAvatar: () => null }));
vi.mock('./blog-discussion-list', () => ({ BlogDiscussionList: () => null }));

import { BlogDiscussionItem } from './blog-discussion-item';
import { BlogPostBody } from './blog-post-body';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const NOTE = 'Text[^1]\n\n[^1]: note';

const entry = (body: string, permlink = 'one') =>
  ({
    author: 'alice',
    permlink,
    body,
    created: '2026-01-01T00:00:00',
  }) as never;

const post = (body: string) => <BlogPostBody entry={entry(body)} />;
const comment = (body: string) => (
  <BlogDiscussionItem
    entry={entry(body, 're-one')}
    discussionList={[]}
    root={entry('')}
  />
);

describe('a Twitch player on a blog', () => {
  // Twitch plays only on the site its address names.
  it.each([
    ['a post', post],
    ['a comment', comment],
  ])('names the blog in %s', (_, view) => {
    act(() => root.render(view('https://www.twitch.tv/somebody')));
    const src = container.querySelector('iframe')?.getAttribute('src') ?? '';
    expect(new URL(src).searchParams.getAll('parent')).toEqual([
      window.location.hostname,
    ]);
    expect(window.location.hostname).not.toBe('ecency.com');
  });
});

describe('a footnote in a comment', () => {
  it('leads to its own text, not to the one of the post or of another comment', () => {
    act(() =>
      root.render(
        <>
          {post(NOTE)}
          {comment(NOTE)}
          <BlogDiscussionItem
            entry={entry(NOTE, 're-two')}
            discussionList={[]}
            root={entry('')}
          />
        </>,
      ),
    );
    const bodies = Array.from(container.querySelectorAll('.markdown-body'));
    expect(bodies).toHaveLength(3);
    for (const body of bodies) {
      const links = Array.from(
        body.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'),
      );
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        const target = document.getElementById(
          link.getAttribute('href')!.slice(1),
        );
        expect(target && body.contains(target)).toBe(true);
      }
    }
  });
});
