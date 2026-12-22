import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/client';
import { noticeRoutes } from '../routes/notices';
import type { Tenant } from '../types';
import { expiryNotice, listExpiryNotices } from './expiry-notices';
import { EXPIRED_BLOGS_ONLINE_UNTIL, isServed } from './subscription';

const NOW = new Date('2027-06-15T12:00:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const tenant = (subscriptionStatus: string, days: number | null) =>
  ({
    username: 'hive-1',
    owner: 'alice',
    subscriptionStatus,
    subscriptionExpiresAt: days === null ? null : at(days),
    customDomain: null,
  }) as unknown as Tenant;

describe('expiryNotice', () => {
  it.each([
    ['active', 8, undefined],
    ['active', 7, 'expiring'],
    ['active', 0.5, 'expiring'],
    // The hourly sweep has not marked it yet.
    ['active', -0.01, 'expired'],
    ['expired', -1, 'expired'],
    ['expired', -10.9, 'expired'],
    ['expired', -11, 'offline_soon'],
    ['expired', -13.9, 'offline_soon'],
    ['expired', -14, undefined],
    ['expired', null, undefined],
    ['suspended', -1, undefined],
    ['inactive', -1, undefined],
    ['abandoned', -1, undefined],
  ])('%s with %s days left: %s', (status, days, stage) => {
    expect(expiryNotice(tenant(status, days), NOW, 14)?.stage).toBe(stage);
  });

  it('goes to the owner, with the moment the blog goes offline', () => {
    expect(expiryNotice(tenant('expired', -1), NOW, 14)).toEqual({
      id: `hive-1-expired-${at(-1).getTime() / 1000}`,
      username: 'hive-1',
      owner: 'alice',
      blogUrl: 'https://hive-1.blogs.ecency.com',
      stage: 'expired',
      expiresAt: at(-1).toISOString(),
      offlineAt: at(13).toISOString(),
    });
  });

  it('keeps its id while it is due and gets a new one for the next term', () => {
    const id = (days: number, now = NOW) => expiryNotice(tenant('active', days), now, 14)!.id;
    expect(id(5, at(1))).toBe(id(5));
    expect(id(6)).not.toBe(id(5));
  });

  it('a term that ended before there were notices is announced, and online until the start date', () => {
    const old = { ...tenant('expired', 0), subscriptionExpiresAt: new Date('2026-08-20T00:00:00Z') };
    const start = EXPIRED_BLOGS_ONLINE_UNTIL.getTime();
    const before = (days: number) => new Date(start - days * 86_400_000);
    expect(expiryNotice(old, before(10), 14)).toMatchObject({ stage: 'expired', offlineAt: new Date(start).toISOString() });
    expect(expiryNotice(old, before(2), 14)?.stage).toBe('offline_soon');
    expect(isServed(old, before(1), 14)).toBe(true);
    expect(isServed(old, new Date(start + 1), 14)).toBe(false);
    expect(expiryNotice(old, new Date(start), 14)).toBeNull();
  });
});

describe('GET /expiry', () => {
  const SECRET = 'n'.repeat(32);
  const row = {
    username: 'alice', owner: 'alice', subscription_status: 'active', subscription_plan: 'standard',
    subscription_expires_at: new Date(Date.now() + 86_400_000), config: {},
  };
  const query = vi.spyOn(db, 'query');
  const get = (secret?: string) =>
    noticeRoutes.request('/expiry', { headers: secret ? { 'x-notices-secret': secret } : {} });

  beforeEach(() => {
    vi.stubEnv('HOSTING_NOTICES_SECRET', SECRET);
    vi.stubEnv('HOSTING_INTERNAL_SECRET', 'i'.repeat(32));
    query.mockReset().mockResolvedValue({ rows: [row], rowCount: 1 } as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('lists the notices for the right secret', async () => {
    const res = await get(SECRET);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ notices: [{ username: 'alice', stage: 'expiring' }] });
  });

  it('reads only the terms that can still give a notice', async () => {
    const oldest = async (now: Date) => {
      await listExpiryNotices(now);
      return query.mock.lastCall![1]![1] as Date;
    };
    // Until the start date every ended term is announced; after it, those inside the grace window.
    expect((await oldest(new Date(EXPIRED_BLOGS_ONLINE_UNTIL.getTime() - 1))).getTime()).toBe(0);
    expect(await oldest(NOW)).toEqual(at(-14));
  });

  it('refuses every other caller before the database', async () => {
    for (const secret of [undefined, 'x'.repeat(32), 'i'.repeat(32)]) expect((await get(secret)).status).toBe(403);
    vi.stubEnv('HOSTING_NOTICES_SECRET', '');
    expect((await get(SECRET)).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });
});
