import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { EcencyWalletCurrency } from "@ecency/sdk/wallets";
import { EngineOrderForm } from "@/app/market/limit/_engine/order-form";
import { SwapAmountControl } from "@/features/market/market-swap-form/swap-amount-control";
import { HiveMarketAsset } from "@/features/market/market-swap-form/market-pair";
import { ExternalTransferDialog } from "@/features/wallet/external-transfer/external-transfer-dialog";
import { renderWithQueryClient } from "@/specs/test-utils";

const mutateAsync = vi.hoisted(() => vi.fn());
vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  const tokens = [{ symbol: "ETH", type: "CHAIN", meta: { address: `0x${"1".repeat(40)}` } }];
  return {
    ...actual,
    getAccountFullQueryOptions: () => ({
      queryKey: ["spec", "account"],
      queryFn: () => ({ name: "alice", profile: { tokens } })
    })
  };
});
vi.mock("@ecency/sdk/wallets", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk/wallets")),
  useGetExternalWalletBalanceQuery: () => ({
    data: {
      chain: "eth",
      unit: "wei",
      balanceString: "20000000000000000000",
      balanceBigInt: BigInt("20000000000000000000")
    }
  }),
  getTokenPriceQueryOptions: () => ({ queryKey: ["spec", "price"], queryFn: () => 3000 }),
  useExternalTransfer: () => ({ mutateAsync })
}));

const type = (input: HTMLElement, text: string) => {
  for (const sign of text) {
    fireEvent.change(input, { target: { value: (input as HTMLInputElement).value + sign } });
  }
  return (input as HTMLInputElement).value;
};

beforeEach(() => {
  mutateAsync.mockReset();
});

it("a coin transfer", async () => {
  renderWithQueryClient(
    <ExternalTransferDialog
      currency={EcencyWalletCurrency.ETH}
      username="alice"
      show
      onHide={vi.fn()}
    />
  );
  await act(async () => {});
  const input = screen.getByPlaceholderText("0.0");
  fireEvent.change(screen.getByPlaceholderText("0x..."), {
    target: { value: `0x${"2".repeat(40)}` }
  });
  expect(type(input, "0,05")).toBe("0.05");
  const review = screen.getByText("external-transfer.review").closest("button")!;
  expect(review.disabled).toBe(false);
  // The 0 deleted: not an amount the coin libraries accept.
  await act(async () => void fireEvent.change(input, { target: { value: ".05" } }));
  expect(review.disabled).toBe(true);
  fireEvent.change(input, { target: { value: "" } });
  expect(type(input, ",5")).toBe("0.5");
});

it("a Hive Engine order", async () => {
  const onSubmit = vi.fn(async () => {});
  render(
    <EngineOrderForm
      type="buy"
      symbol="BEE"
      quoteSymbol="SWAP.HIVE"
      available="100"
      precision={3}
      onSubmit={onSubmit}
    />
  );
  const [price, quantity] = screen.getAllByPlaceholderText("0.00000000");
  expect(type(price, "0,05")).toBe("0.05");
  expect(type(quantity, "1,5")).toBe("1.5");
  fireEvent.click(screen.getByText("market.buy"));
  await waitFor(() =>
    expect(onSubmit).toHaveBeenCalledWith({ price: "0.05000000", quantity: "1.500" })
  );
});

it("the price of a Hive Engine order can be emptied and typed again", async () => {
  const onSubmit = vi.fn(async () => {});
  const form = (bestPrice?: string) => (
    <EngineOrderForm
      type="buy"
      symbol="BEE"
      quoteSymbol="SWAP.HIVE"
      available="100"
      precision={3}
      bestPrice={bestPrice}
      onSubmit={onSubmit}
    />
  );
  const { rerender } = render(form());
  rerender(form("0.60377967"));
  const [price, quantity] = screen.getAllByPlaceholderText("0.00000000") as HTMLInputElement[];
  expect(price.value).toBe("0.60377967");
  fireEvent.change(price, { target: { value: "" } });
  rerender(form("0.60377968"));
  expect(price.value).toBe("");
  expect(type(price, "0,05")).toBe("0.05");
  type(quantity, "1");
  fireEvent.click(screen.getByText("market.buy"));
  await waitFor(() =>
    expect(onSubmit).toHaveBeenCalledWith({ price: "0.05000000", quantity: "1.000" })
  );
});

it("a number the page itself put into the swap can be edited", () => {
  renderWithQueryClient(<Swap start="5000" />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  expect(input.value).toBe("5,000");
  fireEvent.change(input, { target: { value: "5,00" } });
  expect(input.value).toBe("500");
});

function Swap({ start = "" }) {
  const [value, setValue] = useState(start);
  return (
    <SwapAmountControl
      value={value}
      setValue={setValue}
      labelKey="market.from"
      asset={HiveMarketAsset.HIVE}
      availableAssets={[HiveMarketAsset.HIVE]}
      setAsset={vi.fn()}
      balance=""
      usdRate={1}
      disabled={false}
    />
  );
}

it("a swap, which also groups the thousands", () => {
  renderWithQueryClient(<Swap />);
  const input = screen.getByPlaceholderText("0.000") as HTMLInputElement;
  const clear = () => fireEvent.change(input, { target: { value: "" } });
  expect(type(input, "0,05")).toBe("0.05");
  clear();
  expect(type(input, "12345")).toBe("12,345");
  fireEvent.change(input, { target: { value: "12,34" } });
  expect(input.value).toBe("1,234");
  expect(type(input, ",5")).toBe("1,234.5");
  clear();
  expect(type(input, ",05")).toBe("0.05");
});
