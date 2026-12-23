import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { AssetOperation } from "@ecency/sdk";
import { makeQueryClient } from "@/core/react-query";
import { WalletOperationsTransfer } from "@/features/wallet/operations/wallet-operations-transfer";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/utils/hive-account-name", async () => ({
  ...(await vi.importActual<object>("@/utils/hive-account-name")),
  accountExists: async () => true
}));
vi.mock("@/features/wallet/hooks", () => ({ useGetTokenLogoImage: () => null }));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getAccountWalletAssetInfoQueryOptions: () => ({
      queryKey: ["spec", "asset"],
      queryFn: () => ({
        name: "HIVE",
        title: "Hive",
        price: 1,
        layer: "hive",
        accountBalance: 50,
        parts: [{ name: "liquid", balance: 50 }]
      })
    }),
    getDynamicPropsQueryOptions: () => ({
      queryKey: ["spec", "props"],
      queryFn: () => actual.DEFAULT_DYNAMIC_PROPS
    }),
    getBadActorsQueryOptions: () => ({
      queryKey: ["spec", "bad"],
      queryFn: () => new Set(["bittrexx"]),
      structuralSharing: false
    }),
    lookupAccountsQueryOptions: (q: string) => ({
      queryKey: ["spec", "lookup", q],
      queryFn: () => ["bittrexx"]
    })
  };
});

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 400))));
const open = async (props: { to?: string; showSubmit?: boolean } = {}) => {
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <WalletOperationsTransfer
        asset="HIVE"
        username="alice"
        operation={AssetOperation.Transfer}
        showSubmit={true}
        onSubmit={vi.fn()}
        {...props}
      />
    </QueryClientProvider>
  );
  await settle();
};
const warnings = () => screen.queryAllByText("transfer.to-bad-actor").length;

it("stays when the name is accepted", async () => {
  await open();
  const box = screen.getByPlaceholderText("g.username");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "bittrexx" } });
  await settle();
  expect(warnings()).toBe(1);
  fireEvent.blur(box);
  await settle();
  expect(screen.queryByPlaceholderText("g.username")).toBeNull();
  expect(warnings()).toBe(1);
});

it("comes for a name picked from the suggestions", async () => {
  await open();
  const box = screen.getByPlaceholderText("g.username");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "bittrex" } });
  await settle();
  fireEvent.mouseDown(await screen.findByText("@bittrexx", {}, { timeout: 3000 }));
  await settle();
  expect(warnings()).toBe(1);
});

it.each([true, false])(
  "comes for a prefilled name, also while signing (%s)",
  async (showSubmit) => {
    await open({ to: "bittrexx", showSubmit });
    expect(warnings()).toBe(1);
  }
);

it("does not come for anybody else", async () => {
  await open({ to: "bob" });
  expect(warnings()).toBe(0);
});
