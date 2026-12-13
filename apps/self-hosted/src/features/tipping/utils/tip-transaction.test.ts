import { beforeEach, describe, expect, it, vi } from 'vitest';

// #2259: Ecency Points carry no fiat value, so a POINTS tip is an amount of POINTS and needs no price.
const state = vi.hoisted(() => ({
  broadcast: vi.fn(),
  ensureQueryData: vi.fn(),
}));

vi.mock('@/features/auth', () => ({ broadcast: state.broadcast }));
vi.mock('@ecency/sdk', () => ({
  getQueryClient: () => ({ ensureQueryData: state.ensureQueryData }),
}));
vi.mock('@ecency/sdk/wallets', () => ({
  getAccountWalletAssetInfoQueryOptions: (to: string, asset: string) => ({ queryKey: ['info', to, asset] }),
}));

import { executeTip } from './tip-transaction';

describe('executeTip', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.broadcast.mockResolvedValue(undefined);
  });

  it('sends a POINTS tip as that many POINTS, with no price lookup', async () => {
    await executeTip({ from: 'alice', to: 'bob', amount: '250', asset: 'POINTS', memo: 'thanks' });

    expect(state.ensureQueryData).not.toHaveBeenCalled();
    const [[ops]] = state.broadcast.mock.calls;
    expect(ops[0][0]).toBe('custom_json');
    expect(ops[0][1].id).toBe('ecency_point_transfer');
    expect(JSON.parse(ops[0][1].json)).toEqual({
      sender: 'alice',
      receiver: 'bob',
      amount: '250.000 POINT',
      memo: 'thanks',
    });
  });

  it('converts a HIVE tip from USD through the price', async () => {
    state.ensureQueryData.mockResolvedValue({ price: 0.025 });
    await executeTip({ from: 'alice', to: 'bob', amount: '5', asset: 'HIVE', memo: '' });

    const [[ops]] = state.broadcast.mock.calls;
    expect(ops[0]).toEqual(['transfer', { from: 'alice', to: 'bob', amount: '200.000 HIVE', memo: '' }]);
  });

  it('still refuses a HIVE or HBD tip without a price', async () => {
    state.ensureQueryData.mockResolvedValue({ price: 0 });
    await expect(
      executeTip({ from: 'alice', to: 'bob', amount: '5', asset: 'HBD', memo: '' }),
    ).rejects.toThrow('Missing USD price for HBD');
    expect(state.broadcast).not.toHaveBeenCalled();
  });

  it('rejects an amount that rounds to nothing', async () => {
    await expect(
      executeTip({ from: 'alice', to: 'bob', amount: '0.0001', asset: 'POINTS', memo: '' }),
    ).rejects.toThrow('Invalid amount');
    state.ensureQueryData.mockResolvedValue({ price: 1000 });
    await expect(
      executeTip({ from: 'alice', to: 'bob', amount: '0.1', asset: 'HIVE', memo: '' }),
    ).rejects.toThrow('Invalid amount');
    expect(state.broadcast).not.toHaveBeenCalled();
  });

  it('rejects an amount too large for a fixed three-decimal transfer', async () => {
    await expect(
      executeTip({ from: 'alice', to: 'bob', amount: '1e21', asset: 'POINTS', memo: '' }),
    ).rejects.toThrow('Invalid amount');
    expect(state.broadcast).not.toHaveBeenCalled();
  });

  it('rejects an invalid POINTS amount', async () => {
    await expect(
      executeTip({ from: 'alice', to: 'bob', amount: '0', asset: 'POINTS', memo: '' }),
    ).rejects.toThrow('Invalid amount');
  });
});
