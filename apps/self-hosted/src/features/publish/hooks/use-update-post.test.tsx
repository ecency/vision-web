// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  chain: vi.fn(),
  broadcast: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@ecency/sdk', async () => {
  const actual = await vi.importActual<Record<string, any>>('@ecency/sdk');
  return {
    ...actual,
    useComment: () => ({ mutateAsync: h.broadcast }),
    getPostQueryOptions: (author: string, permlink: string) => ({
      queryKey: actual.QueryKeys.posts.entry(`/@${author}/${permlink}`),
      queryFn: () => h.chain(author, permlink),
    }),
  };
});
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => h.navigate }));
vi.mock('@/providers/sdk', () => ({ createBroadcastAdapter: () => ({}) }));
vi.mock('@/features/auth/hooks', () => ({
  useAuth: () => ({ user: { username: 'alice' } }),
}));

import { postQueryOptions } from '@/features/blog/queries/post-query';
import { useUpdatePost } from './use-update-post';

let client: QueryClient;
let root: Root;
let update: ReturnType<typeof useUpdatePost>;

const post = (
  permlink: string,
  body: string,
  updated = '2026-01-01T00:00:00',
) => ({
  author: 'alice',
  permlink,
  title: 'Tea',
  body,
  json_metadata: { tags: ['tea'], image: ['https://example.com/a.png'] },
  payout: 3,
  updated,
});
const read = (permlink: string): Promise<any> => {
  const { queryKey, queryFn } = postQueryOptions('alice', permlink);
  return client.fetchQuery({ queryKey, queryFn: queryFn as any, staleTime: 0 });
};
const save = (permlink: string, body: string) =>
  act(async () => {
    await update
      .mutateAsync({
        permlink,
        parentPermlink: 'tea',
        title: 'Tea 2',
        body,
        tags: ['tea', 'green'],
        jsonMetadata: { image: ['https://example.com/a.png'] },
      })
      .catch(() => {});
  });

function Probe() {
  update = useUpdatePost();
  return null;
}

beforeEach(async () => {
  vi.clearAllMocks();
  h.broadcast.mockResolvedValue({});
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe('a post after its update', () => {
  it('shows the new text before the page is opened', async () => {
    h.chain.mockResolvedValue(post('shown', 'old'));
    await read('shown');
    let atNavigation: any;
    h.navigate.mockImplementation(() => {
      atNavigation = client.getQueryData(
        postQueryOptions('alice', 'shown').queryKey,
      );
    });

    await save('shown', 'new');

    expect(atNavigation).toMatchObject({
      title: 'Tea 2',
      body: 'new',
      json_metadata: {
        tags: ['tea', 'green'],
        image: ['https://example.com/a.png'],
      },
      payout: 3,
    });
  });

  it('keeps the new text while the node still answers with the old one', async () => {
    h.chain.mockResolvedValue(post('waiting', 'old'));
    await read('waiting');
    await save('waiting', 'new');
    h.chain.mockResolvedValue({ ...post('waiting', 'old'), payout: 4 });

    // What the edit page asks for when Edit is clicked again at once.
    expect(await read('waiting')).toMatchObject({
      title: 'Tea 2',
      body: 'new',
      payout: 4,
    });
  });

  it('keeps the last of two updates while the node answers with one before it', async () => {
    h.chain.mockResolvedValue(post('twice', 'old'));
    await read('twice');
    await save('twice', 'first');
    await save('twice', 'second');

    expect((await read('twice')).body).toBe('second');
    h.chain.mockResolvedValue({ ...post('twice', 'first'), title: 'Tea 2' });
    expect((await read('twice')).body).toBe('second');
  });

  it('opens the page also when the post was not kept', async () => {
    await save('unknown', 'new');
    expect(h.navigate).toHaveBeenCalledTimes(1);
  });

  it('takes a later version over its own', async () => {
    h.chain.mockResolvedValue(post('later', 'old'));
    await read('later');
    await save('later', 'new');
    h.chain.mockResolvedValue(
      post('later', 'from another device', '2026-01-01T00:01:00'),
    );

    expect(await read('later')).toMatchObject({
      title: 'Tea',
      body: 'from another device',
    });
  });

  it('believes the node again after a while, when the update did not get into a block', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    h.chain.mockResolvedValue(post('lost', 'old'));
    await read('lost');
    await save('lost', 'new');
    vi.setSystemTime(Date.now() + 2 * 60_000);

    expect((await read('lost')).body).toBe('old');
  });

  it('keeps the old text when the update was refused', async () => {
    h.chain.mockResolvedValue(post('refused', 'old'));
    await read('refused');
    h.broadcast.mockRejectedValue(new Error('refused'));
    await save('refused', 'new');

    expect(
      client.getQueryData<any>(postQueryOptions('alice', 'refused').queryKey)
        .body,
    ).toBe('old');
    expect((await read('refused')).body).toBe('old');
    expect(h.navigate).not.toHaveBeenCalled();
  });
});
