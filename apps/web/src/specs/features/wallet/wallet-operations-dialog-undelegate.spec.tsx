import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { renderWithQueryClient } from "@/specs/test-utils";
import { WalletOperationsDialog } from "@/features/wallet/wallet-operations-dialog";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" }, username: "alice" })
}));
vi.mock("@/features/wallet/hooks", () => ({ useGetTokenLogoImage: () => null }));
vi.mock("@/features/market", () => ({ MarketSwapForm: () => null }));
const signed = vi.hoisted(() => vi.fn());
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
    })
  };
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))));

it("tokens delegated to somebody can be taken back, up to what is delegated", async () => {
  renderWithQueryClient(
    <WalletOperationsDialog
      asset="LEO"
      operation={AssetOperation.Undelegate}
      to="bob"
      controlled={{ show: true, onHide: vi.fn() }}
    />
  );
  await settle();
  const amount = screen.getByRole("spinbutton");
  const go = () => fireEvent.click(screen.getByText("g.continue"));

  fireEvent.change(amount, { target: { value: "41" } });
  go();
  await settle();
  expect(signed).not.toHaveBeenCalled();

  fireEvent.change(amount, { target: { value: "15" } });
  go();
  await waitFor(() =>
    expect(signed).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: AssetOperation.Undelegate,
        data: expect.objectContaining({ from: "alice", to: "bob", amount: "15.000 LEO" })
      })
    )
  );
});
