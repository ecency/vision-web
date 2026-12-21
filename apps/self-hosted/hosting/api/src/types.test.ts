import { describe, it, expect } from 'vitest';
import {
  parseMemo,
  mapTenantFromDb,
  mapTenantToDb,
  type TenantRow,
  type Tenant,
} from './types';

// =============================================================================
// parseMemo
// =============================================================================

describe('parseMemo', () => {
  it.each(['blog:ab', 'blog:this-name-is-too-long', 'blog:al ice', 'upgrade:Al!ce', 'blog:@alice'])(
    'treats %s as unknown: not a Hive account name',
    (memo) => {
      expect(parseMemo(memo)).toMatchObject({ action: 'unknown', username: '' });
    }
  );

  it('accepts dotted, dashed and community names', () => {
    expect(parseMemo('blog:alice.dev').username).toBe('alice.dev');
    expect(parseMemo('upgrade:hive-125125').username).toBe('hive-125125');
  });

  it('parses "blog:username" as 1-month subscription', () => {
    const result = parseMemo('blog:alice');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: false });
  });

  it('parses "blog:username:months" with explicit months', () => {
    const result = parseMemo('blog:bob:6');
    expect(result).toEqual({ action: 'blog', username: 'bob', months: 6, customDomain: false });
  });

  it('parses "blog:username:12" for a yearly subscription', () => {
    const result = parseMemo('blog:charlie:12');
    expect(result).toEqual({ action: 'blog', username: 'charlie', months: 12, customDomain: false });
  });

  it('parses "blog:username:domain" as 1-month with the custom-domain tier', () => {
    const result = parseMemo('blog:alice:domain');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: true });
  });

  it('parses "blog:username:months:domain" as N-month with the custom-domain tier', () => {
    const result = parseMemo('blog:bob:6:domain');
    expect(result).toEqual({ action: 'blog', username: 'bob', months: 6, customDomain: true });
  });

  it('lowercases and trims a :domain memo', () => {
    expect(parseMemo('  BLOG:Alice:12:DOMAIN ')).toEqual({
      action: 'blog',
      username: 'alice',
      months: 12,
      customDomain: true
    });
  });

  it('defaults months to 1 when the months segment is non-numeric', () => {
    const result = parseMemo('blog:dave:abc');
    expect(result).toEqual({ action: 'blog', username: 'dave', months: 1, customDomain: false });
  });

  it('handles uppercase memos by lowercasing', () => {
    const result = parseMemo('BLOG:Alice');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: false });
  });

  it('trims whitespace around the memo', () => {
    const result = parseMemo('  blog:alice  ');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: false });
  });

  it('parses "upgrade:username"', () => {
    const result = parseMemo('upgrade:alice');
    expect(result).toEqual({ action: 'upgrade', username: 'alice', months: 1, customDomain: false });
  });

  it('returns unknown for empty string', () => {
    const result = parseMemo('');
    expect(result).toEqual({ action: 'unknown', username: '', months: 0, customDomain: false });
  });

  it('returns unknown for random text', () => {
    const result = parseMemo('hello world');
    expect(result).toEqual({ action: 'unknown', username: '', months: 0, customDomain: false });
  });

  it('returns unknown when action is "blog" but username is missing', () => {
    const result = parseMemo('blog:');
    expect(result).toEqual({ action: 'unknown', username: '', months: 0, customDomain: false });
  });

  it('returns unknown when action is "upgrade" but username is missing', () => {
    const result = parseMemo('upgrade:');
    expect(result).toEqual({ action: 'unknown', username: '', months: 0, customDomain: false });
  });

  it('returns unknown for unrecognized action', () => {
    const result = parseMemo('refund:alice');
    expect(result).toEqual({ action: 'unknown', username: '', months: 0, customDomain: false });
  });

  it('defaults months to 1 when months is 0', () => {
    const result = parseMemo('blog:alice:0');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: false });
  });

  it('defaults negative months to 1', () => {
    const result = parseMemo('blog:alice:-1');
    expect(result).toEqual({ action: 'blog', username: 'alice', months: 1, customDomain: false });
  });
});

// =============================================================================
// mapTenantFromDb
// =============================================================================

describe('mapTenantFromDb', () => {
  const baseRow: TenantRow = {
    id: '123',
    username: 'alice',
    owner: 'alice',
    subscription_status: 'active',
    subscription_plan: 'standard',
    subscription_started_at: '2025-01-01T00:00:00Z',
    subscription_expires_at: '2025-02-01T00:00:00Z',
    custom_domain: 'alice.blog',
    custom_domain_verified: true,
    custom_domain_verified_at: '2025-01-05T00:00:00Z',
    config: { version: 1 },
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  };

  it('maps snake_case fields to camelCase', () => {
    const tenant = mapTenantFromDb(baseRow);
    expect(tenant.id).toBe('123');
    expect(tenant.username).toBe('alice');
    expect(tenant.owner).toBe('alice');
    expect(tenant.subscriptionStatus).toBe('active');
    expect(tenant.subscriptionPlan).toBe('standard');
    expect(tenant.customDomain).toBe('alice.blog');
    expect(tenant.customDomainVerified).toBe(true);
  });

  it('converts date strings to Date objects', () => {
    const tenant = mapTenantFromDb(baseRow);
    expect(tenant.subscriptionStartedAt).toBeInstanceOf(Date);
    expect(tenant.subscriptionExpiresAt).toBeInstanceOf(Date);
    expect(tenant.customDomainVerifiedAt).toBeInstanceOf(Date);
    expect(tenant.createdAt).toBeInstanceOf(Date);
    expect(tenant.updatedAt).toBeInstanceOf(Date);
  });

  it('handles null date fields', () => {
    const row: TenantRow = {
      ...baseRow,
      subscription_started_at: null,
      subscription_expires_at: null,
      custom_domain: null,
      custom_domain_verified: false,
      custom_domain_verified_at: null,
    };
    const tenant = mapTenantFromDb(row);
    expect(tenant.subscriptionStartedAt).toBeNull();
    expect(tenant.subscriptionExpiresAt).toBeNull();
    expect(tenant.customDomain).toBeNull();
    expect(tenant.customDomainVerifiedAt).toBeNull();
  });

  it('preserves the config object as-is', () => {
    const tenant = mapTenantFromDb(baseRow);
    expect(tenant.config).toEqual({ version: 1 });
  });
});

// =============================================================================
// mapTenantToDb
// =============================================================================

describe('mapTenantToDb', () => {
  it('maps camelCase to snake_case for all fields', () => {
    const partial: Partial<Tenant> = {
      username: 'bob',
      owner: 'bob',
      subscriptionStatus: 'active',
      subscriptionPlan: 'pro',
    };
    const dbFields = mapTenantToDb(partial);
    expect(dbFields).toEqual({
      username: 'bob',
      owner: 'bob',
      subscription_status: 'active',
      subscription_plan: 'pro',
    });
  });

  it('only includes fields that are defined', () => {
    const dbFields = mapTenantToDb({ username: 'bob' });
    expect(Object.keys(dbFields)).toEqual(['username']);
  });

  it('JSON.stringifies the config field', () => {
    const partial: Partial<Tenant> = {
      config: { version: 1 } as any,
    };
    const dbFields = mapTenantToDb(partial);
    expect(dbFields.config).toBe(JSON.stringify({ version: 1 }));
  });

  it('returns empty object when nothing is set', () => {
    const dbFields = mapTenantToDb({});
    expect(dbFields).toEqual({});
  });
});
