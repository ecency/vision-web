// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ thread: vi.fn(), broadcast: vi.fn() }));

vi.mock('@ecency/sdk', async () => ({
  ...(await vi.importActual<object>('@ecency/sdk')),
  bridgeV2Call: () => h.thread(),
  useComment: () => ({ mutateAsync: h.broadcast, isPending: false }),
}));
vi.mock('@tanstack/react-router', () => ({ Link: () => null }));
vi.mock('@/providers/sdk', () => ({ createBroadcastAdapter: () => ({}) }));
vi.mock('@/core', () => ({
  t: (key: string) => key,
  formatRelativeTime: () => 'now',
  InstanceConfigManager: { useConfig: () => true },
}));
vi.mock(
  '@/features/auth',
  async () => await import('@/features/auth/components/comment-form'),
);
vi.mock('@/features/auth/hooks', () => ({
  useAuth: () => ({ user: { username: 'alice' } }),
  useIsAuthenticated: () => true,
  useIsAuthEnabled: () => true,
}));
vi.mock('@/features/shared/hive-disclosure', () => ({
  CommentDisclosure: () => null,
}));
vi.mock('@/features/shared/user-avatar', () => ({ UserAvatar: () => null }));

import { BlogPostDiscussion } from './blog-post-discussion';

const post = { author: 'bob', permlink: 'tea', body: 'Tea' };
const comment = (author: string, permlink: string, body: string) => ({
  author,
  permlink,
  body,
  parent_author: 'bob',
  parent_permlink: 'tea',
  created: '2026-01-01T00:00:00',
  net_rshares: 0,
  json_metadata: {},
});
/** What a node answers: the thread by address, with the post itself in it. */
const threadOf = (...comments: ReturnType<typeof comment>[]) =>
  Object.fromEntries(
    [post, ...comments].map((e) => [`${e.author}/${e.permlink}`, e]),
  );

let client: QueryClient;
let root: Root;
let container: HTMLDivElement;

const settle = () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
const type = async (text: string) => {
  const field = container.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const send = async (text: string) => {
  await type(text);
  await act(async () => container.querySelector('button')!.click());
  await settle();
};
const reread = async () => {
  await act(async () => client.invalidateQueries());
  await settle();
};
const count = (text: string) => container.textContent!.split(text).length - 1;

beforeEach(async () => {
  vi.clearAllMocks();
  h.broadcast.mockResolvedValue({});
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => act(async () => root.unmount()));

const open = async () => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <BlogPostDiscussion entry={post as never} />
      </QueryClientProvider>,
    );
  });
  await settle();
};

describe('a comment that was sent', () => {
  it('is on the page at once, and stays there until the node has it too', async () => {
    h.thread.mockResolvedValue(threadOf());
    await open();
    expect(container.textContent).toContain('comments_empty');

    await send(' Good tea ');
    expect(count('Good tea')).toBe(1);
    expect(container.textContent).not.toContain('comments_empty');
    expect(container.textContent).toContain('comment_sent');

    // The first read comes too early.
    await reread();
    expect(h.thread).toHaveBeenCalledTimes(2);
    expect(count('Good tea')).toBe(1);

    const { permlink } = h.broadcast.mock.calls[0][0];
    h.thread.mockResolvedValue(
      threadOf(comment('alice', permlink, 'Good tea')),
    );
    await reread();
    expect(h.thread).toHaveBeenCalledTimes(3);
    expect(count('Good tea')).toBe(1);
  });

  it('stays there when a node knows of no thread at all', async () => {
    h.thread.mockResolvedValue(threadOf());
    await open();
    await send('Good tea');
    h.thread.mockResolvedValue(null);
    await reread();
    expect(h.thread).toHaveBeenCalledTimes(2);
    expect(count('Good tea')).toBe(1);
  });

  it('is there in every order', async () => {
    h.thread.mockResolvedValue(threadOf(comment('carol', 're-tea', 'First')));
    await open();
    await send('Good tea');
    await act(async () => {
      const order = container.querySelector('select')!;
      order.value = 'votes';
      order.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(count('Good tea')).toBe(1);
    expect(count('First')).toBe(1);
  });

  it('is said to be sent also when the comments could not be loaded', async () => {
    h.thread.mockRejectedValue(new Error('no node'));
    await open();
    await send('Good tea');
    expect(container.textContent).toContain('comment_sent');
    expect(container.textContent).toContain('comments_load_failed');

    await type('One more');
    expect(container.textContent).not.toContain('comment_sent');
  });

  it('is neither shown nor called sent when it was refused', async () => {
    h.thread.mockResolvedValue(threadOf());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.broadcast.mockRejectedValue(new Error('refused'));
    await open();
    await send('Good tea');
    expect(container.textContent).toContain('refused');
    expect(container.textContent).toContain('comments_empty');
    expect(container.textContent).not.toContain('comment_sent');
    // The text is still in the field.
    expect(container.querySelector('textarea')!.value).toBe('Good tea');
  });
});
