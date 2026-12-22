import { MutationObserver } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { queryClient } from './react-query';

// Every mutation of the app asks a wallet to sign or changes something on a
// server: sent again by itself, a cancelled request comes back.
describe('mutations', () => {
  it('run once, also when they fail', async () => {
    vi.useFakeTimers();
    const mutationFn = vi.fn(async () => {
      throw new Error('cancelled');
    });
    const run = new MutationObserver(queryClient, { mutationFn }).mutate().catch((e) => e.message);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await run).toBe('cancelled');
    expect(mutationFn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
