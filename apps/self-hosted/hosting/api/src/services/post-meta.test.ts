import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  callRPC: vi.fn(),
  getBlogUrl: vi.fn(() => 'https://alice.blogs.ecency.com'),
}));

vi.mock('@ecency/sdk/hive', () => ({ callRPC: mocks.callRPC }));
vi.mock('./tenant-service', () => ({
  COMMUNITY_NAME: /^hive-\d+$/,
  TenantService: { getBlogUrl: mocks.getBlogUrl },
}));

const { buildMetaForUri, isForeignPost, parsePostPath, resetPostMetaCache } = await import(
  './post-meta'
);

const TENANT = {
  username: 'alice',
  config: {
    configuration: {
      general: {},
      instanceConfiguration: { meta: { title: 'Alice writes' } },
    },
  },
} as any;

describe('parsePostPath', () => {
  it('accepts the two post URL shapes and nothing else', () => {
    expect(parsePostPath('/@alice/my-post')).toEqual({
      author: 'alice',
      permlink: 'my-post',
    });
    expect(parsePostPath('/travel/@alice/my-post/')).toEqual({
      author: 'alice',
      permlink: 'my-post',
    });
    expect(parsePostPath('/@alice/my-post?ref=x#frag')).toEqual({
      author: 'alice',
      permlink: 'my-post',
    });
    // The app takes any category, and a server in front may join the slashes.
    for (const path of [
      '/foo_bar/@alice/my-post',
      '//@alice/my-post',
      '/travel//@alice/my-post',
      '/@alice//my-post//',
      '/@alice/my-post ',
    ]) {
      expect(parsePostPath(path)).toEqual({ author: 'alice', permlink: 'my-post' });
    }
    // Capitals name the same post: the chain knows lower case only.
    expect(parsePostPath('/HIVE-125125/@Alice/My-Post')).toEqual({
      author: 'alice',
      permlink: 'my-post',
    });
    expect(parsePostPath('/blog?filter=hot')).toBeNull();
    expect(parsePostPath('/about')).toBeNull();
    expect(parsePostPath('/')).toBeNull();
    expect(parsePostPath(undefined)).toBeNull();
  });
});

describe('buildMetaForUri', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPostMetaCache();
    mocks.getBlogUrl.mockReturnValue('https://alice.blogs.ecency.com');
  });

  it('answers the tenant snippet for non-post URIs without touching the chain', async () => {
    const html = await buildMetaForUri(TENANT, '/blog?filter=hot');
    expect(html).toContain('<title>Alice writes</title>');
    expect(mocks.callRPC).not.toHaveBeenCalled();
  });

  it('builds per-post tags with escaped chain text and a proxied cover', async () => {
    mocks.callRPC.mockResolvedValue({
      title: 'My <script>daring</script> post',
      body: `![cover](https://img.example/raw.png)\n\nSome **words** to read here.`,
      json_metadata: { image: ['https://img.example/meta.png'] },
    });

    const html = await buildMetaForUri(TENANT, '/@alice/my-post');

    expect(mocks.callRPC).toHaveBeenCalledWith('bridge.get_post', {
      author: 'alice',
      permlink: 'my-post',
      observer: '',
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('og:type" content="article"');
    // render-helper's modern proxy path: a hashed /p/ URL with explicit
    // dimensions, not the legacy redirecting /WxH/ route.
    expect(html).toMatch(
      /og:image" content="https:\/\/i\.ecency\.com\/p\/[A-Za-z0-9]+\?format=match&amp;mode=fit&amp;width=1200&amp;height=630"/,
    );
    expect(html).toContain('Some words to read here');
    expect(html).toContain(
      'og:url" content="https://alice.blogs.ecency.com/@alice/my-post"',
    );
    expect(html).toContain('twitter:card" content="summary_large_image"');
  });

  it('looks for the cover in the metadata and the text, without rendering the post', async () => {
    mocks.callRPC.mockResolvedValue({
      title: 'Picture by reference',
      body: 'Some words to read here.\n\n![cover][1]\n\n[1]: https://img.example/raw.png',
      json_metadata: {},
    });

    const html = await buildMetaForUri(TENANT, '/@alice/by-reference');

    expect(html).toContain('<title>Picture by reference</title>');
    expect(html).toContain('twitter:card" content="summary"');
    expect(html).not.toContain('og:image');
    expect(html).not.toContain('twitter:image');
  });

  it("emits the cover on the tenant's configured image proxy", async () => {
    mocks.callRPC.mockResolvedValue({
      title: 'Proxied',
      body: 'Some words to read here.',
      json_metadata: { image: ['https://img.example/meta.png'] },
    });
    const tenant = {
      ...TENANT,
      config: {
        configuration: {
          general: { imageProxy: 'https://images.example.com/' },
          instanceConfiguration: { meta: { title: 'Alice writes' } },
        },
      },
    } as any;

    const html = await buildMetaForUri(tenant, '/@alice/custom-proxy');
    // Same hash and params render-helper emitted, rebased onto the
    // tenant's proxy (trailing slash stripped), never the default host.
    expect(html).toMatch(
      /og:image" content="https:\/\/images\.example\.com\/p\/[A-Za-z0-9]+\?format=match/,
    );
    expect(html).not.toContain('i.ecency.com/p/');
  });

  it('junk imageProxy values stay on the default proxy', async () => {
    mocks.callRPC.mockResolvedValue({
      title: 'Junk proxy',
      body: 'Some words to read here.',
      json_metadata: { image: ['https://img.example/meta.png'] },
    });
    // A protocol prefix alone must not pass: "https://" and "https://?x"
    // would rebase onto a hostless base and emit malformed URLs.
    const junkValues = ['javascript:alert(1)', 'https://', 'https://?invalid', 'not a url'];
    for (const [i, imageProxy] of junkValues.entries()) {
      const tenant = {
        ...TENANT,
        config: {
          configuration: {
            general: { imageProxy },
            instanceConfiguration: { meta: { title: 'Alice writes' } },
          },
        },
      } as any;

      const html = await buildMetaForUri(tenant, `/@alice/junk-proxy-${i}`);
      expect(html).toMatch(/og:image" content="https:\/\/i\.ecency\.com\/p\//);
    }
  });

  it('caches the chain lookup: one RPC serves repeat unfurls', async () => {
    mocks.callRPC.mockResolvedValue({ title: 'T', body: 'words here' });
    await buildMetaForUri(TENANT, '/@alice/my-post');
    await buildMetaForUri(TENANT, '/@alice/my-post');
    expect(mocks.callRPC).toHaveBeenCalledTimes(1);
  });

  it('falls back to the tenant snippet for a missing post or a chain failure', async () => {
    mocks.callRPC.mockResolvedValueOnce(null);
    expect(await buildMetaForUri(TENANT, '/@alice/gone')).toContain(
      '<title>Alice writes</title>',
    );
    mocks.callRPC.mockRejectedValueOnce(new Error('rpc down'));
    expect(await buildMetaForUri(TENANT, '/@alice/erroring')).toContain(
      '<title>Alice writes</title>',
    );
  });
});

describe('isForeignPost', () => {
  const COMMUNITY = {
    username: 'hive-125125',
    config: {
      configuration: {
        instanceConfiguration: { type: 'community', communityId: 'hive-125125' },
      },
    },
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    resetPostMetaCache();
  });

  it('keeps the posts and comments of the community', async () => {
    mocks.callRPC.mockResolvedValue({ category: 'hive-125125', community: 'hive-125125' });
    expect(await isForeignPost(COMMUNITY, '/@bob/post')).toBe(false);
    mocks.callRPC.mockResolvedValue({ category: 'hive-125125' });
    expect(await isForeignPost(COMMUNITY, '/@bob/re-comment')).toBe(false);
  });

  it('names a post from elsewhere foreign, whatever category the path claims', async () => {
    mocks.callRPC.mockResolvedValue({ category: 'hive-999', community: 'hive-999' });
    expect(await isForeignPost(COMMUNITY, '/hive-125125/@bob/post')).toBe(true);
  });

  it('keeps what it can not look up', async () => {
    mocks.callRPC.mockResolvedValueOnce(null);
    expect(await isForeignPost(COMMUNITY, '/@bob/missing')).toBe(false);
    mocks.callRPC.mockResolvedValueOnce({});
    expect(await isForeignPost(COMMUNITY, '/@bob/empty')).toBe(false);
    mocks.callRPC.mockRejectedValueOnce(new Error('node down'));
    expect(await isForeignPost(COMMUNITY, '/@bob/broken')).toBe(false);
    expect(await isForeignPost(COMMUNITY, '/blog')).toBe(false);
  });
});
