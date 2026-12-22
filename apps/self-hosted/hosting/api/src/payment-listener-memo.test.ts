import { beforeEach, describe, expect, it, vi } from 'vitest';

// A payment is recorded with a memo the database can store and the rest of the
// block is still processed, whatever the memo holds.

const callRPC = vi.fn();
vi.mock('@ecency/sdk/hive', () => ({ callRPC, config: { nodes: [] }, setNodes: vi.fn() }));
const query = vi.fn(async (..._: any[]) => ({ rows: [], rowCount: 0 }));
vi.mock('./db/client', () => ({
  db: { query, queryOne: vi.fn(async () => null), queryAll: vi.fn(async () => []), transaction: vi.fn(async (fn: any) => fn({ query })) },
}));

const { PaymentListener } = await import('./payment-listener');
const { PAYMENT_ACCOUNT } = await import('./pricing');

const block = (memos: string[], amount = '0.001 HBD') => ({
  timestamp: '2026-01-01T00:00:00',
  transaction_ids: memos.map((_, i) => `tx${i}`),
  transactions: memos.map((memo) => ({
    operations: [['transfer', { from: 'payer', to: PAYMENT_ACCOUNT, amount, memo }]],
  })),
});
const storedMemos = () => query.mock.calls.filter(([sql]) => /INSERT INTO payments/.test(sql)).map(([, p]) => p[5]);

describe('PaymentListener memos', () => {
  beforeEach(() => {
    query.mockClear();
    callRPC.mockReset();
  });

  it('stores control characters in a memo as spaces', async () => {
    callRPC.mockResolvedValue(block(['hello\tthere\u0001', 'plain']));
    await (new PaymentListener() as any).processBlock(1);
    expect(storedMemos()).toEqual(['hello there ', 'plain']);
  });

  it('records a memo that names no valid account without looking the account up', async () => {
    callRPC.mockImplementation(async (method: string) => {
      if (method !== 'condenser_api.get_block') throw new Error('invalid parameters');
      return block(['blog:this-name-is-too-long'], '50.000 HBD');
    });
    await (new PaymentListener() as any).processBlock(1);
    expect(storedMemos()).toEqual(['blog:this-name-is-too-long']);
    expect(callRPC).toHaveBeenCalledTimes(1);
  });

  // The route that asked for it records it under the transaction id, which has to stay free.
  it('keeps a note of an x402 transfer under an id of its own', async () => {
    callRPC.mockResolvedValue(block(['x402:abc123', 'x402 is nice'], '2.000 HBD'));
    await (new PaymentListener() as any).processBlock(1);
    const rows = query.mock.calls.filter(([sql]) => /INSERT INTO payments/.test(sql)).map(([, p]) => [p[1], p[5], p[6]]);
    expect(rows).toEqual([
      ['x402:tx0', 'x402:abc123', 'failed'],
      ['tx1', 'x402 is nice', 'failed'],
    ]);
  });
});
