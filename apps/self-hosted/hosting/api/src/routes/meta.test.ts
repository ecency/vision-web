import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getByUsername: vi.fn(),
  buildMetaForUri: vi.fn(),
  isForeignPost: vi.fn(),
}));

vi.mock('../services/tenant-service', () => ({
  TenantService: { getByUsername: mocks.getByUsername },
}));
vi.mock('../services/post-meta', () => ({
  buildMetaForUri: mocks.buildMetaForUri,
  isForeignPost: mocks.isForeignPost,
}));

const { metaRoutes } = await import('./meta');

const get = (path: string) => metaRoutes.request(path, { method: 'GET' });

describe('GET /v1/meta/:username', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.buildMetaForUri.mockResolvedValue('<title>ok</title>');
  });

  it('serves the built snippet for a publishable tenant', async () => {
    mocks.getByUsername.mockResolvedValue({
      username: 'alice',
      subscriptionStatus: 'active',
    });
    const response = await get('/alice?uri=/@alice/my-post');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<title>ok</title>');
    expect(mocks.buildMetaForUri).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'alice' }),
      '/@alice/my-post',
    );
  });

  it('404s the unknown and the unpublishable alike, so nginx serves its fallback', async () => {
    // The same gate the served config has: expired, suspended and
    // never-activated tenants get no generated metadata.
    mocks.getByUsername.mockResolvedValueOnce(null);
    expect((await get('/ghost')).status).toBe(404);

    for (const subscriptionStatus of ['inactive', 'expired', 'suspended']) {
      mocks.getByUsername.mockResolvedValueOnce({
        username: 'alice',
        subscriptionStatus,
      });
      expect((await get('/alice')).status).toBe(404);
    }
    expect(mocks.buildMetaForUri).not.toHaveBeenCalled();
  });
});

describe('GET /v1/meta/:username/home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getByUsername.mockResolvedValue({ username: 'hive-125125', subscriptionStatus: 'active' });
  });

  it('answers 403 for a post that belongs elsewhere and 204 for its own', async () => {
    mocks.isForeignPost.mockResolvedValueOnce(true);
    expect((await get('/hive-125125/home?uri=/@bob/post')).status).toBe(403);
    expect(mocks.isForeignPost).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'hive-125125' }),
      '/@bob/post',
    );
    mocks.isForeignPost.mockResolvedValueOnce(false);
    expect((await get('/hive-125125/home?uri=/@bob/post')).status).toBe(204);
  });

  it('reads an address with an encoded @, as nginx passes it on', async () => {
    mocks.isForeignPost.mockResolvedValueOnce(true);
    expect((await get('/hive-125125/home?uri=/%40bob/post')).status).toBe(403);
    expect(mocks.isForeignPost).toHaveBeenCalledWith(expect.anything(), '/@bob/post');
  });

  it('answers 204 without a lookup when there is no live blog', async () => {
    mocks.getByUsername.mockResolvedValueOnce(null);
    expect((await get('/hive-1/home?uri=/@bob/post')).status).toBe(204);
    mocks.getByUsername.mockResolvedValueOnce({ username: 'hive-1', subscriptionStatus: 'expired' });
    expect((await get('/hive-1/home?uri=/@bob/post')).status).toBe(204);
    expect(mocks.isForeignPost).not.toHaveBeenCalled();
  });
});
