import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createPgDb } from '../test/pg-db';

const h = vi.hoisted(() => ({ settled: 0 }));
vi.mock('../db/client', async () => {
  const { createPgDb: create } = await import('../test/pg-db');
  return create();
});
// Every account exists; the paywall settles at once and counts it.
vi.mock('@ecency/sdk/hive', () => ({
  callRPC: vi.fn(async () => [{ name: 'alice' }]),
  config: { set: vi.fn() },
}));
vi.mock('../middleware/x402-paywall', async () => {
  const settle = async (c: any, next: () => Promise<void>) => {
    h.settled++;
    c.set('payer', 'alice');
    c.set('txId', `trx-${h.settled}`);
    await next();
  };
  return { subscriptionPaywall: settle, upgradePaywall: settle, proUpgradePaywall: settle };
});
vi.mock('../middleware/payment-target-lock', () => ({
  withPaymentTargetLock: (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../services/config-service', () => ({
  ConfigService: { publishConfigFile: vi.fn(), generateConfigFile: vi.fn() },
  isPublishableTenant: () => true,
}));
vi.mock('../services/audit-service', async (original) => ({
  ...(await original<typeof import('../services/audit-service')>()),
  AuditService: { log: vi.fn() },
}));

const { pg } = (await import('../db/client')) as unknown as Awaited<ReturnType<typeof createPgDb>>;
const { tenantRoutes } = await import('./tenants');

const subscribe = () =>
  tenantRoutes.request('/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', owner: 'alice', config: { title: 'Mine' } }),
  });
const add = (status: string, owner = 'alice') =>
  pg.query(`INSERT INTO tenants (username, owner, subscription_status) VALUES ('alice', $2::varchar, $1::varchar)`, [status, owner]);
const status = async () =>
  (await pg.query<any>(`SELECT subscription_status FROM tenants WHERE username = 'alice'`)).rows[0].subscription_status;

describe('x402 subscription for a name that is already in the table', () => {
  beforeEach(async () => {
    h.settled = 0;
    await pg.exec('DELETE FROM payments; DELETE FROM tenants');
  });
  afterAll(() => pg.close());

  it("activates the owner's own unpaid reservation", async () => {
    await add('inactive');
    const answer = await subscribe();
    expect(answer.status).toBeLessThan(300);
    expect(await status()).toBe('active');
  });

  it.each([['active', 'alice'], ['expired', 'alice'], ['inactive', 'carol']])(
    'takes no payment for a blog that is %s and owned by %s',
    async (state, owner) => {
      await add(state, owner);
      expect((await subscribe()).status).toBe(409);
      expect(h.settled).toBe(0);
      expect(await status()).toBe(state);
    },
  );
});
