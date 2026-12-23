import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { makeQueryClient } from "@/core/react-query";
import { WalletOperationPowerDown } from "@/features/wallet/operations/wallet-operation-power-down";
import { WalletOperationsTransfer } from "@/features/wallet/operations/wallet-operations-transfer";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    callRPC,
    getAccountFullQueryOptions: () => ({
      queryKey: ["spec", "account"],
      queryFn: () => ({
        name: "alice",
        vesting_shares: "50000000.000000 VESTS",
        delegated_vesting_shares: "0.000000 VESTS",
        next_vesting_withdrawal: "1969-12-31T23:59:59"
      })
    }),
    getAccountWalletAssetInfoQueryOptions: () => ({
      queryKey: ["spec", "asset"],
      queryFn: () => ({
        name: "HP",
        title: "Hive Power",
        price: 1,
        accountBalance: 6000,
        parts: [{ name: "hp_balance", balance: 6000 }]
      })
    }),
    getDynamicPropsQueryOptions: () => ({
      queryKey: ["spec", "props"],
      queryFn: () => ({ ...actual.DEFAULT_DYNAMIC_PROPS, hivePerMVests: 600 })
    })
  };
});
vi.mock("@/features/wallet/operations/wallet-opearation-card", () => ({
  WalletOperationCard: ({
    label,
    balance,
    onBalanceClick
  }: {
    label: string;
    balance?: number;
    onBalanceClick?: () => void;
  }) => (
    <button type="button" onClick={onBalanceClick}>
      {`${label}:${balance}`}
    </button>
  )
}));

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 100))));
const amount = () => screen.getByRole("spinbutton") as HTMLInputElement;
let answer: (delegations: object[]) => void;

beforeEach(() => {
  callRPC.mockReset();
  callRPC.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
});

const openDelegate = async () => {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <WalletOperationsTransfer
        asset="HP"
        username="alice"
        to="bob"
        operation={AssetOperation.Delegate}
        showMemo={true}
        showSubmit={true}
        onSubmit={vi.fn()}
      />
    </QueryClientProvider>
  );
  await waitFor(() => expect(callRPC).toHaveBeenCalled());
  await screen.findByText("from:6000");
};
const EXISTING = [{ delegatee: "bob", vesting_shares: "166666.666666 VESTS" }];

it.each([
  ["a delegation", EXISTING],
  ["none", []]
])("an amount typed before the lookup finds %s stays", async (_what, found) => {
  await openDelegate();
  fireEvent.change(amount(), { target: { value: "500" } });
  answer(found);
  await settle();
  expect(amount().value).toBe("500");
});

it("so does the balance that was clicked", async () => {
  await openDelegate();
  fireEvent.click(screen.getByText("from:6000"));
  answer(EXISTING);
  await settle();
  expect(amount().value).toBe("6000");
});

it("an untouched amount shows the delegation there is", async () => {
  await openDelegate();
  answer(EXISTING);
  await waitFor(() => expect(Number(amount().value)).toBeCloseTo(100, 1));
});

it("a memo is not an amount: the delegation there is still comes in, and nothing goes out before", async () => {
  await openDelegate();
  const go = () => screen.getByText("g.continue").closest("button")!;
  fireEvent.change(screen.getByPlaceholderText("Memo"), { target: { value: "hello" } });
  await settle();
  expect(go().disabled).toBe(true);
  answer(EXISTING);
  await waitFor(() => expect(Number(amount().value)).toBeCloseTo(100, 1));
  expect(go().disabled).toBe(false);
});

it("an amount that was typed need not wait for the lookup", async () => {
  await openDelegate();
  fireEvent.change(amount(), { target: { value: "500" } });
  await settle();
  expect(screen.getByText("g.continue").closest("button")!.disabled).toBe(false);
});

it("a typed power down stays when the rate moves, an untouched one follows it", async () => {
  const client = makeQueryClient();
  render(
    <QueryClientProvider client={client}>
      <WalletOperationPowerDown asset="HP" username="alice" showSubmit={true} onSubmit={vi.fn()} />
    </QueryClientProvider>
  );
  const move = async (hivePerMVests: number) => {
    await act(async () => {
      client.setQueryData(["spec", "props"], (props: object) => ({ ...props, hivePerMVests }));
    });
    await settle();
  };
  await settle();
  await move(601);
  expect(Number(amount().value)).toBeCloseTo(30050, 0);
  fireEvent.change(amount(), { target: { value: "100" } });
  await move(602);
  expect(amount().value).toBe("100");
  // Back to all of it, which follows the rate again.
  fireEvent.click(screen.getByText(/^from:/));
  await move(601);
  expect(Number(amount().value)).toBeCloseTo(30050, 0);
});
