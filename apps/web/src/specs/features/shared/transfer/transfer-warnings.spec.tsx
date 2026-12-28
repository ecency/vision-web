import React from "react";
import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("next/navigation", async () => ({
  ...(await vi.importActual<object>("next/navigation")),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/"
}));
vi.mock("@ecency/sdk", async () => {
  const pages = (queryKey: unknown[], page: unknown) => ({
    queryKey,
    initialPageParam: null,
    getNextPageParam: () => undefined,
    queryFn: async () => page
  });
  const query = (queryKey: unknown[], data: unknown) => ({ queryKey, queryFn: async () => data });
  return {
    ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
    getPointsQueryOptions: () => query(["points"], { points: "500.000" }),
    getDynamicPropsQueryOptions: () => query(["dynamic-props"], { hivePerMVests: 500 }),
    getHiveEngineBalancesWithUsdQueryOptions: () => query(["engine"], []),
    getBadActorsQueryOptions: () => query(["bad-actors"], new Set()),
    getAccountFullQueryOptions: (name: string) => ({
      ...query(["account", name], ["bob", "bittrex"].includes(name) ? { name } : null),
      enabled: !!name
    }),
    getVestingDelegationsQueryOptions: () => pages(["delegations"], []),
    getTransactionsInfiniteQueryOptions: () =>
      pages(["transactions"], { entries: [], currentPage: 1 })
  };
});
vi.mock("@/api/mutations", () => ({
  useSignTransfer: () => ({ mutateAsync: vi.fn(), isPending: false })
}));

import { Transfer } from "@/features/shared/transfer";

// Made up for this spec, it belongs to no account.
const PRIVATE_KEY = "5JRaypasxMx1L97ZUX7YuC5Psb5EAbF821kkAGtBj7xCJFQcbLg";
const next = () => screen.getByRole("button", { name: "g.next" });
const type = (placeholder: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });

describe("warnings of the transfer form", () => {
  beforeEach(() => {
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
      refetch: async () => {},
      isPending: false
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it("lets go on once a private key is taken out of the memo", async () => {
    renderWithQueryClient(<Transfer mode="transfer" asset="HIVE" to="bob" onHide={() => {}} />);
    await waitFor(() => expect(next()).toBeEnabled(), { timeout: 4000 });

    type("transfer.memo-placeholder", PRIVATE_KEY);
    expect(screen.getByText("TRANSFER.MEMO-ERROR")).toBeInTheDocument();
    expect(next()).toBeDisabled();

    type("transfer.memo-placeholder", "hello");
    expect(screen.queryByText("TRANSFER.MEMO-ERROR")).toBeNull();
    expect(next()).toBeEnabled();
  });

  it("asks for a memo only as long as the recipient is an exchange", async () => {
    renderWithQueryClient(<Transfer mode="transfer" asset="HIVE" to="" onHide={() => {}} />);
    type("transfer.to-placeholder", "bittrex");
    expect(await screen.findByText("transfer.memo-required")).toBeInTheDocument();

    type("transfer.to-placeholder", "bob");
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 700))));
    expect(screen.queryByText("transfer.memo-required")).toBeNull();
    await waitFor(() => expect(next()).toBeEnabled(), { timeout: 4000 });
  });
});
