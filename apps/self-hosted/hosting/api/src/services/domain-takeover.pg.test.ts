import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createPgDb } from '../test/pg-db';

const dns = vi.hoisted(() => ({ resolveCname: vi.fn() }));
const audit = vi.hoisted(() => ({ log: vi.fn() }));
vi.mock('./audit-service', () => ({ AuditService: audit }));
vi.mock('dns', () => ({ promises: dns }));
vi.mock('../db/client', async () => {
  const { createPgDb: create } = await import('../test/pg-db');
  return create();
});
vi.mock('@ecency/sdk/hive', () => ({ callRPC: vi.fn(), config: { set: vi.fn() } }));

const { pg } = (await import('../db/client')) as unknown as Awaited<ReturnType<typeof createPgDb>>;
const { DomainService } = await import('./domain-service');
const { TenantService } = await import('./tenant-service');

const add = (username: string) =>
  pg.query(`INSERT INTO tenants (username, owner, subscription_plan) VALUES ($1::varchar, $1::varchar, 'pro')`, [username]);
const domainOf = async (username: string) => (await TenantService.getByUsername(username))?.customDomain ?? null;

// A name is held by one blog at a time, proven or not. The record the domain's
// owner publishes decides between two blogs, as only they can write it.
describe('releaseUnprovenClaim', () => {
  beforeEach(async () => {
    dns.resolveCname.mockReset().mockResolvedValue(['bob.blogs.ecency.com']);
    audit.log.mockReset();
    await pg.exec('DELETE FROM tenants');
    await add('alice');
    await add('bob');
    await DomainService.attachDomain('alice', 'shop.example.com');
  });
  afterAll(() => pg.close());

  it('frees an unverified claim for the blog the record points at', async () => {
    expect(await DomainService.releaseUnprovenClaim('shop.example.com', 'bob')).toBe(true);
    expect(await domainOf('alice')).toBeNull();
    expect(audit.log).toHaveBeenCalledWith({
      tenantId: (await TenantService.getByUsername('alice'))?.id,
      eventType: 'domain.released',
      eventData: { domain: 'shop.example.com', releasedTo: 'bob' },
    });
    const { tenant } = await DomainService.attachDomain('bob', 'shop.example.com');
    expect(tenant.customDomain).toBe('shop.example.com');
    const left = await pg.query(`SELECT 1 FROM domain_verifications v JOIN tenants t ON t.id = v.tenant_id WHERE t.username = 'alice'`);
    expect(left.rows).toHaveLength(0);
  });

  it.each([['another blog', ['alice.blogs.ecency.com']], ['elsewhere', ['shops.example.net']]])(
    'keeps the claim while the record points at %s',
    async (_where, targets) => {
      dns.resolveCname.mockResolvedValue(targets);
      expect(await DomainService.releaseUnprovenClaim('shop.example.com', 'bob')).toBe(false);
      expect(await domainOf('alice')).toBe('shop.example.com');
      expect(audit.log).not.toHaveBeenCalled();
    },
  );

  it('gives up on a DNS server that does not answer', async () => {
    vi.useFakeTimers();
    try {
      dns.resolveCname.mockReturnValue(new Promise(() => {}));
      const answer = DomainService.releaseUnprovenClaim('shop.example.com', 'bob');
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await answer).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  }, 2_000);

  it('never frees a verified domain', async () => {
    await TenantService.verifyCustomDomain('alice', 'shop.example.com');
    expect(await DomainService.releaseUnprovenClaim('shop.example.com', 'bob')).toBe(false);
    expect(await domainOf('alice')).toBe('shop.example.com');
  });
});
