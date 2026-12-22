import type { Context } from 'hono';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createPgDb } from '../test/pg-db';

const h = vi.hoisted(() => ({ settled: 0, meanwhile: async () => {} }));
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
  const settle = async (c: Context, next: () => Promise<void>) => {
    h.settled++;
    await h.meanwhile();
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
  (await pg.query<{ subscription_status: string }>(`SELECT subscription_status FROM tenants WHERE username = 'alice'`)).rows[0].subscription_status;

describe('x402 subscription for a name that is already in the table', () => {
  beforeEach(async () => {
    h.settled = 0;
    h.meanwhile = async () => {};
    await pg.exec('DELETE FROM payments; DELETE FROM tenants');
  });
  afterAll(() => pg.close());

  it("activates the owner's own unpaid reservation", async () => {
    await add('inactive');
    const answer = await subscribe();
    expect(answer.status).toBeLessThan(300);
    expect(await status()).toBe('active');
  });

  // Settling takes seconds, and other payments and the sweep do not wait for it. The money has
  // moved by then, so the blog always gets the month.
  const DAY = 86_400_000;
  it.each([
    ['the free claim', `subscription_status = 'active', subscription_expires_at = NOW() + INTERVAL '12 months'`, 'active', 390],
    ['another payment', `subscription_status = 'active', subscription_expires_at = NOW() + INTERVAL '1 month'`, 'active', 55],
    ['the sweep', `subscription_status = 'abandoned', updated_at = NOW()`, 'active', 27],
    ['a suspension', `subscription_status = 'suspended', subscription_expires_at = NOW() + INTERVAL '1 month'`, 'suspended', 55],
    [
      'a custom-domain payment',
      `subscription_status = 'active', subscription_plan = 'pro', subscription_expires_at = NOW() + INTERVAL '1 month'`,
      'active',
      45,
    ],
  ])('credits a settled payment that %s overtook', async (_what, change, expected, days) => {
    await add('inactive');
    h.meanwhile = async () => {
      await pg.exec(`UPDATE tenants SET ${change} WHERE username = 'alice'`);
    };
    expect((await subscribe()).status).toBeLessThan(300);
    const row = (await pg.query<{ subscription_status: string; subscription_plan: string; subscription_expires_at: Date }>(`SELECT * FROM tenants WHERE username = 'alice'`)).rows[0];
    expect(row.subscription_status).toBe(expected);
    const left = (new Date(row.subscription_expires_at).getTime() - Date.now()) / DAY;
    expect(left).toBeGreaterThan(days);
    expect(left).toBeLessThan(days + 10);
    // On the custom-domain plan the amount is time at that plan's price, not a whole month.
    const months = row.subscription_plan === 'pro' ? 0 : 1;
    expect((await pg.query(`SELECT months_credited FROM payments WHERE trx_id = 'trx-1' AND status = 'processed'`)).rows).toEqual([{ months_credited: months }]);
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
