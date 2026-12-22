import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getRedisClient: vi.fn(),
  eval: vi.fn(),
}));

vi.mock('../utils/redis', () => ({
  getRedisClient: mocks.getRedisClient,
}));

const { rateLimit } = await import('./rate-limit');

function makeCtx(ip = '1.2.3.4') {
  const headers: Record<string, string> = { 'x-forwarded-for': ip };
  const resHeaders: Record<string, string> = {};
  return {
    req: { header: (k: string) => headers[k.toLowerCase()] },
    header: (k: string, v: string) => {
      resHeaders[k] = v;
    },
    json: (body: unknown, status?: number) => ({ body, status: status ?? 200 }),
    _resHeaders: resHeaders,
  } as any;
}

describe('rateLimit', () => {
  beforeEach(() => {
    mocks.getRedisClient.mockReset().mockResolvedValue({ eval: mocks.eval });
    mocks.eval.mockReset();
  });

  it('allows requests under the limit and blocks over it with 429', async () => {
    const mw = rateLimit({ name: 'test', limit: 3, windowMs: 60_000 });
    const next = vi.fn();

    mocks.eval.mockResolvedValueOnce(1);
    await mw(makeCtx(), next);
    expect(next).toHaveBeenCalledTimes(1);

    mocks.eval.mockResolvedValueOnce(4); // over limit
    const ctx = makeCtx();
    const res = (await mw(ctx, next)) as { status: number };
    expect(next).toHaveBeenCalledTimes(1); // not called again
    expect(res.status).toBe(429);
    expect(ctx._resHeaders['Retry-After']).toBe('60');
  });

  it('allows exactly at the limit boundary', async () => {
    const mw = rateLimit({ name: 'test', limit: 3, windowMs: 60_000 });
    const next = vi.fn();
    mocks.eval.mockResolvedValueOnce(3);
    await mw(makeCtx(), next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['2001:db8:1:2::1', '2001:0DB8:0001:0002:ffff:1:2:3', true],
    ['2001:db8:1:2::1', '2001:db8:1:3::1', false],
    ['2001:db8::1', '2001:db8:0:0:5::', true],
    ['::ffff:1.2.3.4', '1.2.3.4', true],
    ['::ffff:1.2.3.4', '::ffff:1.2.3.5', false],
    ['::ffff:102:304', '1.2.3.4', true],
    ['0:0:0:0:0:FFFF:0102:0304', '1.2.3.4', true],
    ['::ffff:102:304', '::ffff:102:305', false],
    ['1.2.3.4', '1.2.3.5', false],
  ])('counts %s and %s together: %s', async (one, two, together) => {
    const mw = rateLimit({ name: 'test', limit: 3, windowMs: 60_000 });
    mocks.eval.mockResolvedValue(1);
    await mw(makeCtx(one), vi.fn());
    await mw(makeCtx(two), vi.fn());
    const [first, second] = mocks.eval.mock.calls.map(([, options]) => options.keys[0]);
    expect(first === second).toBe(together);
  });

  it('fails OPEN when Redis is unavailable', async () => {
    const mw = rateLimit({ name: 'test', limit: 1, windowMs: 60_000 });
    const next = vi.fn();
    mocks.getRedisClient.mockRejectedValueOnce(new Error('redis down'));
    await mw(makeCtx(), next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keys by the trusted LAST x-forwarded-for entry, not the spoofable leftmost', async () => {
    const mw = rateLimit({ name: 'test', limit: 5, windowMs: 60_000 });
    mocks.eval.mockResolvedValue(1);
    // Attacker sets 9.9.9.9; the trusted proxy appends the real peer 10.0.0.1 on the right.
    await mw(makeCtx('9.9.9.9, 10.0.0.1'), vi.fn());
    const call = mocks.eval.mock.calls[0][1];
    expect(call.keys[0]).toBe('rl:test:10.0.0.1');
  });

  it('skips limiting (fails open) when there is no proxy IP header', async () => {
    const mw = rateLimit({ name: 'test', limit: 1, windowMs: 60_000 });
    const next = vi.fn();
    const ctx = {
      req: { header: () => undefined },
      header: () => {},
      json: (b: unknown, s?: number) => ({ body: b, status: s ?? 200 }),
    } as any;
    await mw(ctx, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(mocks.eval).not.toHaveBeenCalled();
  });
});
