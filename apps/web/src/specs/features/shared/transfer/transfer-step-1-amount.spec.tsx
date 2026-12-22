import React, { useState } from "react";
import "@testing-library/jest-dom";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ props: undefined as { hivePerMVests: number } | undefined }));

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getPointsQueryOptions: () => ({ queryKey: ["points"], queryFn: async () => ({ points: "0.000" }) }),
  getDynamicPropsQueryOptions: () => ({
    queryKey: ["dynamic-props"],
    queryFn: () => (h.props ? Promise.resolve(h.props) : new Promise(() => {}))
  }),
  getHiveEngineBalancesWithUsdQueryOptions: () => ({ queryKey: ["engine"], queryFn: async () => [] })
}));
vi.mock("@/features/shared/transfer/use-debounce-transfer-account-data", () => ({
  useDebounceTransferAccountData: () => ({ toData: { name: "bob" }, delegatedAmount: 0, externalWallets: [] })
}));
vi.mock("@/features/shared/transfer/transfer-step-1-to", () => ({ TransferStep1To: () => null }));

import { TransferStep1 } from "@/features/shared/transfer/transfer-step-1";
import { TransferSharedStateContext } from "@/features/shared/transfer/transfer-shared-state";

const noop = () => {};
function Form({ amount, mode, asset }: { amount: string; mode: string; asset: string }) {
  const [amountError, setAmountError] = useState("");
  return (
    <TransferSharedStateContext.Provider
      value={
        {
          step: 1, to: "bob", mode, asset, amount, amountError, setAmountError,
          memo: "", memoError: "", exchangeWarning: "",
          setMemo: noop, setStep: noop, setTo: noop, setAsset: noop, setAmount: noop,
          setMemoError: noop, setExchangeWarning: noop
        } as unknown as React.ContextType<typeof TransferSharedStateContext>
      }
    >
      <TransferStep1 titleLngKey="transfer" />
    </TransferSharedStateContext.Provider>
  );
}

describe("transfer form amount", () => {
  beforeEach(() => {
    h.props = { hivePerMVests: 500 };
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      account: {
        name: "alice",
        balance: "95.000 HIVE",
        hbd_balance: "0.000 HBD",
        savings_balance: "0.000 HIVE",
        savings_hbd_balance: "0.000 HBD",
        vesting_shares: "200000.000000 VESTS",
        delegated_vesting_shares: "0.000000 VESTS",
        received_vesting_shares: "0.000000 VESTS",
        vesting_withdraw_rate: "0.000000 VESTS",
        to_withdraw: 0,
        withdrawn: 0,
        next_vesting_withdrawal: "1969-12-31T23:59:59"
      },
      refetch: noop,
      isPending: false
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it.each([
    ["1000", "trx-common.insufficient-funds"],
    ["0.0001", "transfer.amount-precision-error"],
    ["1,5", "transfer.wrong-amount"]
  ])("says why %s of 95.000 is refused", async (amount, reason) => {
    renderWithQueryClient(<Form amount={amount} mode="transfer" asset="HIVE" />);
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.getByDisplayValue(amount)).toHaveClass("is-invalid");
  });

  it("shows no HP balance worked out from a placeholder rate", async () => {
    h.props = undefined;
    renderWithQueryClient(<Form amount="0.001" mode="delegate" asset="HP" />);
    expect(await screen.findByText("... HP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "g.next" })).toBeDisabled();
    expect(screen.queryByText("trx-common.insufficient-funds")).toBeNull();
  });

  it("shows the HP balance at the chain's rate", async () => {
    renderWithQueryClient(<Form amount="5.000" mode="delegate" asset="HP" />);
    expect(await screen.findByText("100.000 HP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "g.next" })).toBeEnabled();
  });
});
