import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgDb } from '../test/pg-db';

const h = vi.hoisted(() => ({ publish: vi.fn(async () => undefined) }));
vi.mock('../db/client', async () => {
  const { createPgDb: create } = await import('../test/pg-db');
  return create();
});
vi.mock('@ecency/sdk/hive', () => ({ callRPC: vi.fn(async () => []), config: { set: vi.fn() } }));
vi.mock('../services/config-service', () => ({
  ConfigService: { publishConfigFile: h.publish, generateConfigFile: h.publish },
  isPublishableTenant: () => true,
}));
vi.mock('../services/audit-service', async (original) => ({
  ...(await original<typeof import('../services/audit-service')>()),
  AuditService: { log: vi.fn() },
}));

const SECRET = 'test-internal-secret-of-32-chars!!';
process.env.HOSTING_INTERNAL_SECRET = SECRET;
const { pg } = (await import('../db/client')) as unknown as Awaited<ReturnType<typeof createPgDb>>;
const { internalRoutes } = await import('./internal');

const claim = (body: object) =>
  internalRoutes.request('/claim-blog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': SECRET },
    body: JSON.stringify(body),
  });
const add = (status: string, expires: string | null = null, owner = 'alice') =>
  pg.query(
    `INSERT INTO tenants (username, owner, config, subscription_status, subscription_expires_at)
     VALUES ('alice', $3::varchar, '{"configuration":{"instanceConfiguration":{"meta":{"title":"reserved"}}}}', $1::varchar, $2::timestamptz)`,
    [status, expires, owner],
  );
const stored = async () => (await pg.query<{ subscription_status: string; subscription_expires_at: Date; config: Record<string, unknown> } & Record<string, unknown>>(`SELECT * FROM tenants WHERE username = 'alice'`)).rows[0];

// The free blog of a Pro member, for a name that is already in the table.
describe('claim-blog on an existing row', () => {
  beforeEach(async () => {
    h.publish.mockClear();
    await pg.exec('DELETE FROM payments; DELETE FROM tenants');
  });
  afterAll(() => pg.close());

  it('activates an unpaid reservation, with the look the member chose', async () => {
    await add('inactive');
    const answer = await claim({ username: 'alice', title: 'My blog' });
    expect(await answer.json()).toMatchObject({ created: true, tenant: { subscriptionStatus: 'active' } });
    const row = await stored();
    expect(row.subscription_status).toBe('active');
    expect(new Date(row.subscription_expires_at).getTime()).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    expect(JSON.stringify(row.config)).toContain('My blog');
    expect(JSON.stringify(row.config)).not.toContain('reserved');
    expect(h.publish).toHaveBeenCalledWith('alice');
  });

  it.each(['active', 'expired', 'suspended'])('leaves a blog that is %s as it is', async (status) => {
    await add(status, '2027-03-01T00:00:00Z');
    const before = await stored();
    expect(await (await claim({ username: 'alice', title: 'My blog' })).json()).toMatchObject({ created: false });
    expect(await stored()).toEqual(before);
    expect(h.publish).not.toHaveBeenCalled();
  });

  it('grants the year once', async () => {
    await add('inactive');
    await claim({ username: 'alice' });
    const first = await stored();
    expect(await (await claim({ username: 'alice' })).json()).toMatchObject({ created: false });
    expect(await stored()).toEqual(first);
  });
});
