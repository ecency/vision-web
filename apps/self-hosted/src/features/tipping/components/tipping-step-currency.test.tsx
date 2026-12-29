// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ tokens: undefined as unknown }));

vi.mock('@/core', () => ({ t: (k: string) => k }));
vi.mock('@/features/auth', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('@ecency/sdk', () => ({
  getAccountFullQueryOptions: () => ({
    queryKey: ['account'],
    queryFn: () => ({ name: 'bob', profile: { tokens: h.tokens } }),
  }),
}));
vi.mock('./tipping-wallet-qr', () => ({
  TippingWalletQr: ({ address }: { address: string }) => <i>{address}</i>,
}));
vi.mock('./tipping-currency-cards', () => ({ TippingCurrencyCards: () => null }));

import { TippingStepCurrency } from './tipping-step-currency';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function open(tokens: unknown) {
  h.tokens = tokens;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const nothing = () => {};
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TippingStepCurrency
          to="bob"
          amount="1"
          onAmountChange={nothing}
          selectedAsset="BTC"
          onAssetSelect={nothing}
          error={undefined}
          canSubmit={true}
          loading={false}
          onCancel={nothing}
          onSubmit={nothing}
        />
      </QueryClientProvider>,
    );
  });
  await act(() => new Promise((r) => setTimeout(r, 10)));
}

it('finds the wallet of the receiver behind an empty entry of the profile', async () => {
  await open([null, {}, { symbol: 'btc', type: 'CHAIN', meta: { address: 'bc1-bob' } }]);
  expect(container.querySelector('i')?.textContent).toBe('bc1-bob');
});

it('opens for a receiver whose tokens are not a list', async () => {
  await open({ BTC: 'bc1-bob' });
  expect(container.querySelector('i')).toBeNull();
  expect(container.textContent).not.toBe('');
});
