import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ row: {} as Record<string, unknown>, saved: [] as string[] }));
vi.mock('../db/client', () => {
  const query = vi.fn(async (sql: string, params: string[]) => {
    if (/^\s*UPDATE/.test(sql)) {
      h.saved.push(params[1]);
      h.row = { ...h.row, config: JSON.parse(params[1]) };
    }
    return { rows: [h.row], rowCount: 1 };
  });
  return { db: { query, queryOne: async (sql: string, params: string[]) => (await query(sql, params)).rows[0] } };
});
vi.mock('@ecency/sdk/hive', () => ({ callRPC: vi.fn(), config: { set: vi.fn() } }));

const { TenantService } = await import('./tenant-service');
const { MAX_CONFIG_BYTES } = await import('../types');
const doc = (general: object) => ({ version: 1, configuration: { general } });
const refusal = { name: 'ApiError', status: 413 };

// The whole document is read for every request of the blog, so its size is what counts.
describe('size of a stored configuration', () => {
  beforeEach(() => {
    h.saved = [];
    h.row = { id: 't', username: 'alice', owner: 'alice', config: doc({ theme: 'system' }), created_at: 0, updated_at: 0 };
  });

  it('is limited across saves', async () => {
    const part = 'x'.repeat(MAX_CONFIG_BYTES / 2);
    await TenantService.applyConfigDocument('alice', doc({ first: part }));
    await expect(TenantService.applyConfigDocument('alice', doc({ second: part }))).rejects.toMatchObject(refusal);
    expect(h.saved).toHaveLength(1);
    await expect(TenantService.updateConfig('alice', { description: 'x'.repeat(MAX_CONFIG_BYTES) })).rejects.toMatchObject(refusal);
  });

  it('lets a document that is already too large shrink', async () => {
    h.row.config = doc({ theme: 'system', first: 'x'.repeat(MAX_CONFIG_BYTES * 2) });
    await TenantService.applyConfigDocument('alice', doc({ first: 'x'.repeat(MAX_CONFIG_BYTES + 10) }));
    expect(h.saved).toHaveLength(1);
  });
});
