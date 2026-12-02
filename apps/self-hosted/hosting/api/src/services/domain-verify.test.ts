import { beforeEach, describe, expect, it, vi } from 'vitest';

const dns = vi.hoisted(() => ({
  resolveCname: vi.fn(),
  resolve4: vi.fn(),
  resolve6: vi.fn(),
  resolveTxt: vi.fn(),
  resolveMx: vi.fn(),
}));

vi.mock('dns', () => ({ promises: dns }));
vi.mock('../db/client', () => ({ db: {} }));
vi.mock('@ecency/sdk/hive', () => ({ callRPC: vi.fn(), config: { set: vi.fn() } }));

const { DomainService } = await import('./domain-service');

function dnsError(code: string) {
  return Object.assign(new Error(code), { code });
}

/**
 * A failed verify used to come back as a bare `false`, so the owner saw one generic hint (about a
 * Cloudflare proxy) whatever was actually wrong. An owner whose DNS host kept A, AAAA and TXT
 * records beside the CNAME retried for a whole day. The check now says WHY it failed.
 */
describe('DomainService.verifyDomain', () => {
  beforeEach(() => {
    for (const fn of Object.values(dns)) fn.mockReset();
    dns.resolve4.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve6.mockRejectedValue(dnsError('ENODATA'));
    dns.resolveTxt.mockRejectedValue(dnsError('ENODATA'));
    dns.resolveMx.mockRejectedValue(dnsError('ENODATA'));
  });

  it('verifies an exact CNAME to the tenant, in any case and with a trailing dot', async () => {
    dns.resolveCname.mockResolvedValue(['Alice.Blogs.Ecency.com.']);

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: true,
    });
  });

  it('reports a CNAME that points somewhere else, with the target it found', async () => {
    dns.resolveCname.mockResolvedValue(['bob.blogs.ecency.com.']);

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'wrong_target',
      records: [{ type: 'CNAME', value: 'bob.blogs.ecency.com' }],
    });
  });

  it('reports the records that sit on the name instead of a CNAME', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve4.mockResolvedValue(['203.0.113.7']);
    dns.resolve6.mockResolvedValue(['2001:db8::7']);
    dns.resolveTxt.mockResolvedValue([['v=spf1 -all']]);

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'other_records',
      records: [
        { type: 'A', value: '203.0.113.7' },
        { type: 'AAAA', value: '2001:db8::7' },
        { type: 'TXT', value: 'v=spf1 -all' },
      ],
    });
  });

  it('names an MX record, which a CNAME cannot sit beside either', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
    dns.resolveMx.mockResolvedValue([{ exchange: 'mail.example.com', priority: 10 }]);

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'other_records',
      records: [{ type: 'MX', value: 'mail.example.com' }],
    });
  });

  it('caps how many records and how much of each it echoes back', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve4.mockResolvedValue(['192.0.2.1', '192.0.2.2', '192.0.2.3', '192.0.2.4']);
    dns.resolve6.mockResolvedValue(['2001:db8::1', '2001:db8::2']);
    dns.resolveTxt.mockResolvedValue([['x'.repeat(500)]]);

    const result = await DomainService.verifyDomain('blog.example.com', 'alice');

    expect(result.reason).toBe('other_records');
    expect(result.records).toHaveLength(6);
    for (const record of result.records ?? []) {
      expect(record.value.length).toBeLessThanOrEqual(64);
    }
  });

  it('does not wait on a lookup that never answers', async () => {
    // Some DNS servers drop AAAA queries. The verify call sits behind a proxy with its own time
    // limit, so a hung extra lookup must cost only the records it would have found.
    vi.useFakeTimers();
    try {
      dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
      dns.resolve4.mockResolvedValue(['203.0.113.7']);
      dns.resolve6.mockReturnValue(new Promise(() => {}));

      const pending = DomainService.verifyDomain('blog.example.com', 'alice');
      await vi.advanceTimersByTimeAsync(3000);

      expect(await pending).toEqual({
        verified: false,
        reason: 'other_records',
        records: [{ type: 'A', value: '203.0.113.7' }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports no record when the name has no CNAME and nothing else either', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'no_record',
    });
  });

  it('reports no record when the name does not exist at all', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENOTFOUND'));

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'no_record',
    });
    // NXDOMAIN means there is nothing else on the name to look for.
    expect(dns.resolve4).not.toHaveBeenCalled();
  });

  it('reports a lookup failure when the other records could not be looked up', async () => {
    // Not knowing whether anything sits on the name is not the same as nothing being there:
    // "add a CNAME" would be wrong advice for an owner whose A record just did not answer.
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve4.mockRejectedValue(dnsError('ETIMEOUT'));
    dns.resolve6.mockRejectedValue(dnsError('ESERVFAIL'));
    dns.resolveTxt.mockRejectedValue(dnsError('ETIMEOUT'));

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'lookup_failed',
    });
  });

  it('reports no record when the other lookups answer that nothing is there', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve4.mockRejectedValue(dnsError('ENODATA'));
    dns.resolve6.mockRejectedValue(dnsError('ENOTFOUND'));
    dns.resolveTxt.mockRejectedValue(dnsError('ENODATA'));

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'no_record',
    });
  });

  it('reports a lookup failure, not a missing record, when DNS itself fails', async () => {
    dns.resolveCname.mockRejectedValue(dnsError('ESERVFAIL'));

    expect(await DomainService.verifyDomain('blog.example.com', 'alice')).toEqual({
      verified: false,
      reason: 'lookup_failed',
    });
  });
});
