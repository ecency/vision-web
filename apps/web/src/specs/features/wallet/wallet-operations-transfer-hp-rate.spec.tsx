import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";
import { WalletOperationsTransfer } from "@/features/wallet/operations/wallet-operations-transfer";

// A delegation is signed in VESTS worked out from HP: without the chain's rate
// nothing may be submitted, and the running delegation cannot be shown in HP.

const h = vi.hoisted(() => ({ readProps: vi.fn(), callRPC: vi.fn() }));

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    callRPC: h.callRPC,
    getAccountWalletAssetInfoQueryOptions: () => ({
      queryKey: ["spec", "asset-info"],
      queryFn: () => ({
        name: "HP",
        title: "Hive Power",
        price: 1,
        accountBalance: 6000,
        parts: [{ name: "hp_balance", balance: 6000 }]
      })
    }),
    getDynamicPropsQueryOptions: () => ({ queryKey: ["spec", "dynamic-props"], queryFn: h.readProps })
  };
});
vi.mock("@/features/wallet/operations/wallet-opearation-card", () => ({
  WalletOperationCard: ({ label, balance }: { label: string; balance?: number }) => (
    <div>{`${label}:${balance}`}</div>
  )
}));

describe("WalletOperationsTransfer: HP rate", () => {
  beforeEach(() => {
    h.callRPC.mockReset().mockResolvedValue([{ delegatee: "bob", vesting_shares: "20000.000000 VESTS" }]);
  });

  test("a delegation cannot be submitted until the rate is known, then uses it", async () => {
    let answer: (v: unknown) => void = () => {};
    h.readProps.mockImplementation(() => new Promise((r) => (answer = r)));
    const onSubmit = vi.fn();
    renderWithQueryClient(
      <WalletOperationsTransfer
        asset="HP"
        username="alice"
        to="bob"
        operation={AssetOperation.Delegate}
        showSubmit={true}
        onSubmit={onSubmit}
      />
    );
    await screen.findByText("from:6000");
    const submit = screen.getByRole("button", { name: /g.continue/ });
    expect(submit).toBeDisabled();
    const amount = screen.getByRole("spinbutton") as HTMLInputElement;
    await act(async () => {
      fireEvent.submit(amount.closest("form")!);
    });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(h.callRPC).not.toHaveBeenCalled();

    await act(async () => answer({ hivePerMVests: 500 }));
    // 20000 VESTS at 500 HP per MVESTS: the running delegation is 10 HP.
    await waitFor(() => expect(Number(amount.value)).toBe(10));
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.change(amount, { target: { value: "5" } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: "10000.000000 VESTS" }))
    );
  });

  const dialogTo = (to: string) => (
    <WalletOperationsTransfer
      asset="HP"
      username="alice"
      to={to}
      operation={AssetOperation.Delegate}
      showSubmit={true}
      onSubmit={vi.fn()}
    />
  );
  const dialog = dialogTo("bob");
  const amount = () => Number((screen.getByRole("spinbutton") as HTMLInputElement).value);

  test("the running delegation is read again when the dialog is opened again", async () => {
    h.readProps.mockResolvedValue({ hivePerMVests: 500 });
    const { queryClient, unmount } = renderWithQueryClient(dialog, { queryClient: makeQueryClient() });
    await waitFor(() => expect(amount()).toBe(10));
    unmount();

    let answer: (v: unknown) => void = () => {};
    h.callRPC.mockImplementation(() => new Promise((r) => (answer = r)));
    renderWithQueryClient(dialog, { queryClient });
    await screen.findByText("from:6000");
    // What it was a moment ago may be another amount by now, and a delegation replaces the running one.
    expect(screen.getByRole("button", { name: /g.continue/ })).toBeDisabled();
    await act(async () => answer([{ delegatee: "bob", vesting_shares: "60000.000000 VESTS" }]));
    await waitFor(() => expect(amount()).toBe(30));
    expect(screen.getByRole("button", { name: /g.continue/ })).toBeEnabled();
  });

  test("it is read again when another receiver was looked at meanwhile", async () => {
    h.readProps.mockResolvedValue({ hivePerMVests: 500 });
    h.callRPC.mockImplementation(async (_, [, to]) => [{ delegatee: to, vesting_shares: "20000.000000 VESTS" }]);
    const { rerender } = renderWithQueryClient(dialogTo("bob"), { queryClient: makeQueryClient() });
    await waitFor(() => expect(amount()).toBe(10));
    rerender(dialogTo("carol"));
    await waitFor(() => expect(h.callRPC).toHaveBeenCalledTimes(2));
    rerender(dialogTo("bob"));
    await waitFor(() => expect(h.callRPC).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByRole("button", { name: /g.continue/ })).toBeEnabled());
    expect(amount()).toBe(10);
  });

  test("a failed read of it does not count as nothing delegated", async () => {
    h.readProps.mockResolvedValue({ hivePerMVests: 500 });
    const { queryClient } = renderWithQueryClient(dialog, { queryClient: makeQueryClient() });
    await waitFor(() => expect(amount()).toBe(10));

    // The next rate of the chain, and with it the next read.
    h.callRPC.mockRejectedValue(new Error("down"));
    await act(async () => void queryClient.setQueryData(["spec", "dynamic-props"], { hivePerMVests: 500.1 }));
    await waitFor(() => expect(h.callRPC).toHaveBeenCalledTimes(2));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    const submit = screen.getByRole("button", { name: /g.continue/ });
    expect(amount()).toBe(10);
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });
    await waitFor(() => expect(submit).toBeEnabled());
  });

  test("nothing delegated to the account yet is an answer, not a failed read", async () => {
    h.readProps.mockResolvedValue({ hivePerMVests: 500 });
    h.callRPC.mockResolvedValue([{ delegatee: "carol", vesting_shares: "20000.000000 VESTS" }]);
    renderWithQueryClient(dialog, { queryClient: makeQueryClient() });
    await screen.findByText("from:6000");
    await waitFor(() => expect(screen.getByRole("button", { name: /g.continue/ })).toBeEnabled());
    expect(h.callRPC).toHaveBeenCalledTimes(1);
  });
});
