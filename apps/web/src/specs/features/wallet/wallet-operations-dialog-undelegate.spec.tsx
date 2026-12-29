import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";
import { WalletOperationsDialog } from "@/features/wallet/wallet-operations-dialog";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));
vi.mock("@/features/wallet/hooks", () => ({ useGetTokenLogoImage: () => null }));
vi.mock("@/features/market", () => ({ MarketSwapForm: () => null }));
const signed = vi.hoisted(() => vi.fn());
const delegatedTo = vi.hoisted(() => vi.fn());
vi.mock("@/features/wallet/operations/wallet-operations-sign", () => ({
  WalletOperationSign: (props: object) => {
    signed(props);
    return null;
  }
}));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getAccountWalletAssetInfoQueryOptions: () => ({
      queryKey: ["spec", "asset"],
      queryFn: () => ({
        name: "LEO",
        title: "LEO",
        price: 1,
        layer: "engine",
        accountBalance: 0,
        // All of the stake is delegated.
        parts: [{ name: "staked", balance: 0 }]
      })
    }),
    getDynamicPropsQueryOptions: () => ({
      queryKey: ["spec", "props"],
      queryFn: () => actual.DEFAULT_DYNAMIC_PROPS
    }),
    getHiveEngineBalancesWithUsdQueryOptions: () => ({
      queryKey: ["spec", "engine"],
      queryFn: () => [{ symbol: "LEO", precision: 3, delegationsOut: 40 }]
    }),
    getHiveEngineTokenDelegationQueryOptions: (from: string, to: string, symbol: string) => ({
      queryKey: ["spec", "delegation", from, to, symbol],
      queryFn: () => delegatedTo(from, to, symbol),
      staleTime: 0,
      refetchOnMount: "always",
      retry: false
    })
  };
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))));

const amountField = () => screen.getByRole("spinbutton");
const goOn = () => fireEvent.click(screen.getByText("g.continue"));
const open = async (operation = AssetOperation.Undelegate, queryClient = createTestQueryClient()) => {
  renderWithQueryClient(
    <WalletOperationsDialog
      asset="LEO"
      operation={operation}
      to="bob"
      controlled={{ show: true, onHide: vi.fn() }}
    />,
    { queryClient }
  );
  await settle();
};

beforeEach(() => {
  signed.mockReset();
  delegatedTo.mockReset();
});

it("tokens delegated to somebody can be taken back, up to what this account got", async () => {
  // 40 are delegated in all, to several accounts.
  delegatedTo.mockResolvedValue("15.500");
  await open();

  fireEvent.change(amountField(), { target: { value: "16" } });
  goOn();
  await settle();
  expect(signed).not.toHaveBeenCalled();
  expect(delegatedTo).toHaveBeenCalledWith("alice", "bob", "LEO");

  fireEvent.change(amountField(), { target: { value: "15.5" } });
  goOn();
  await waitFor(() =>
    expect(signed).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: AssetOperation.Undelegate,
        data: expect.objectContaining({ from: "alice", to: "bob", amount: "15.500 LEO" })
      })
    )
  );
});

it("nothing is taken back while it is not known how much this account got", async () => {
  delegatedTo.mockRejectedValue(new Error("down"));
  await open();
  fireEvent.change(amountField(), { target: { value: "1" } });
  goOn();
  await settle();
  expect(signed).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("transfer.token-details-unavailable");
});

it("what this account got before is not offered while it is read again", async () => {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(["spec", "delegation", "alice", "bob", "LEO"], "15.500");
  delegatedTo.mockReturnValue(new Promise(() => {}));
  await open(AssetOperation.Undelegate, queryClient);
  fireEvent.change(amountField(), { target: { value: "1" } });
  goOn();
  await settle();
  expect(signed).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent("transfer.token-details-loading");
});

it("offers no memo for a delegation, which has none on the chain", async () => {
  await open(AssetOperation.Delegate);
  expect(amountField()).toBeInTheDocument();
  expect(screen.queryByPlaceholderText("Memo")).toBeNull();
});
