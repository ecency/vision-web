// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #2259: a POINTS tip is entered in POINTS (Ecency Points carry no fiat value); HIVE and HBD stay in USD.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => ({ executeTip: vi.fn() }));

vi.mock('@/core', () => ({ t: (k: string) => k }));
vi.mock('@/features/auth/hooks', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('@/features/auth', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('../utils/tip-transaction', () => ({ executeTip: state.executeTip }));
vi.mock('./tipping-wallet-qr', () => ({ TippingWalletQr: () => null }));
vi.mock('./tipping-currency-cards', () => ({
  TippingCurrencyCards: ({ onAssetSelect }: { onAssetSelect: (a: string) => void }) => (
    <div>
      {['HIVE', 'HBD', 'POINTS'].map((a) => (
        <button key={a} type="button" data-asset={a} onClick={() => onAssetSelect(a)}>
          {a}
        </button>
      ))}
    </div>
  ),
}));

import { TippingPopover } from './tipping-popover';

let root: Root;
let container: HTMLDivElement;

const refs = {
  setReference: () => {},
  setFloating: () => {},
  reference: { current: null },
  floating: { current: null },
};

function dialog() {
  return document.querySelector('[role="dialog"]') as HTMLElement;
}
function button(text: string) {
  const b = Array.from(dialog().querySelectorAll('button')).find((el) => el.textContent === text);
  if (!b) throw new Error(`no button ${text}`);
  return b as HTMLButtonElement;
}
function asset(symbol: string) {
  return dialog().querySelector(`[data-asset="${symbol}"]`) as HTMLButtonElement;
}
function input() {
  return dialog().querySelector('input[type="number"]') as HTMLInputElement;
}
function unit() {
  return dialog().querySelector('[data-testid="tip-amount-unit"]')?.textContent;
}
async function click(el: HTMLElement) {
  await act(async () => {
    el.click();
  });
}

async function openAtCurrencyStep() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <TippingPopover
          to="bob"
          memo=""
          presetAmounts={[5]}
          onClose={() => {}}
          refs={refs}
          floatingStyles={{}}
        />
      </QueryClientProvider>,
    );
  });
  await click(button('$5'));
}

describe('TippingPopover POINTS amounts', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    state.executeTip.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('keeps the USD preset for HIVE', async () => {
    await openAtCurrencyStep();
    await click(asset('HIVE'));
    expect(input().value).toBe('5');
    expect(unit()).toBe('USD');
  });

  it('clears the USD amount when POINTS is picked and offers POINTS presets', async () => {
    await openAtCurrencyStep();
    await click(asset('POINTS'));
    expect(input().value).toBe('');
    expect(unit()).toBe('POINTS');
    await click(button('500'));
    expect(input().value).toBe('500');
  });

  it('clears the POINTS amount when switching back to a USD asset', async () => {
    await openAtCurrencyStep();
    await click(asset('POINTS'));
    await click(button('1000'));
    await click(asset('HBD'));
    expect(input().value).toBe('');
    expect(unit()).toBe('USD');
  });

  it('keeps the amount when switching between USD assets', async () => {
    await openAtCurrencyStep();
    await click(asset('HIVE'));
    await click(asset('HBD'));
    expect(input().value).toBe('5');
  });

  it('names the amount unit for assistive technology', async () => {
    await openAtCurrencyStep();
    await click(asset('POINTS'));
    expect(input().getAttribute('aria-label')).toBe('tip_amount');
    const described = input().getAttribute('aria-describedby');
    expect(described).toBeTruthy();
    expect(document.getElementById(described!)?.textContent).toBe('POINTS');
  });

  it('sends the POINTS amount as entered', async () => {
    await openAtCurrencyStep();
    await click(asset('POINTS'));
    await click(button('100'));
    await click(button('tip_send'));
    expect(state.executeTip).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'bob', amount: '100', asset: 'POINTS' }),
    );
  });
});
