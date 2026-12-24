// @vitest-environment jsdom

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/**
 * Moving from one post to another inside the app keeps the page component when the next
 * post is already in the cache. What the reader started on one post (a comment, a tip, a
 * reblog) must not be standing under the next one, where it would go to another author.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => ({
  params: { author: '@alice', permlink: 'one' },
  claimPreview: false,
}));

vi.mock('@tanstack/react-router', () => ({
  useParams: () => state.params,
  useSearch: () => ({}),
}));
vi.mock('@ecency/sdk', () => ({
  getPostQueryOptions: (author: string, permlink: string) => ({ author, permlink }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ author, permlink }: { author: string; permlink: string }) => ({
    data: permlink === 'missing' ? null : { author, permlink, title: permlink, body: '' },
    isEnabled: true,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/core', () => ({
  InstanceConfigManager: {
    useConfig: (select: unknown) =>
      select === 'claim preview' ? state.claimPreview : true,
  },
  t: (k: string) => k,
}));
vi.mock('@/features/claim/claim-preview', () => ({
  isClaimPreviewActive: 'claim preview',
}));
vi.mock('@/utils/use-document-meta', () => ({ useDocumentMeta: vi.fn() }));
vi.mock('../hooks/use-three-speak-orientation', () => ({ useThreeSpeakOrientation: vi.fn() }));
vi.mock('../layout/blog-layout', () => ({
  BlogLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('./blog-post-body', () => ({ BlogPostBody: () => null }));
vi.mock('./blog-post-header', () => ({
  BlogPostHeader: ({ entry }: { entry: { permlink: string } }) => <h1>{entry.permlink}</h1>,
}));
vi.mock('./blog-post-footer', () => ({ BlogPostFooter: () => null }));
vi.mock('./blog-post-discussion', () => ({
  BlogPostDiscussion: () => {
    const [draft, setDraft] = useState('');
    return (
      <button type="button" onClick={() => setDraft('half a comment')}>
        {draft}
      </button>
    );
  },
}));

import { BlogPostPage } from './blog-post-page';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  vi.unstubAllGlobals();
  state.claimPreview = false;
  act(() => root.unmount());
  container.remove();
});

const show = (author: string, permlink: string) => {
  state.params = { author, permlink };
  act(() => root.render(<BlogPostPage key="route" />));
};
const button = () => container.querySelector('button') as HTMLButtonElement;

it.each([
  ['another post', '@alice', 'two'],
  ['a post of the same name by another author', '@bob', 'one'],
])('leaves what was started behind when the reader opens %s', (_, author, permlink) => {
  show('@alice', 'one');
  act(() => button().click());
  expect(button().textContent).toBe('half a comment');

  show('@alice', 'one');
  expect(button().textContent).toBe('half a comment');

  show(author, permlink);
  expect(container.querySelector('h1')?.textContent).toBe(permlink);
  expect(button().textContent).toBe('');
});

it('moves a post opened without the @ to its own address, by loading it', () => {
  const replace = vi.fn();
  vi.stubGlobal('location', { replace, search: '?raw=1&filter=blog' });

  show('@alice', 'one');
  show('bob', 'missing');
  expect(replace).not.toHaveBeenCalled();
  expect(container.textContent).toBe('postNotFound');

  // A preview lives in memory only, so loading the page would end it.
  state.claimPreview = true;
  show('bob', 'one');
  expect(replace).not.toHaveBeenCalled();
  expect(container.querySelector('h1')?.textContent).toBe('one');

  state.claimPreview = false;
  show('bob', 'one');
  expect(replace.mock.calls).toEqual([['/@bob/one?raw=1&filter=blog']]);
  expect(container.querySelector('h1')).toBeNull();
});
