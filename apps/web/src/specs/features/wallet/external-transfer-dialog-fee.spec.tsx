import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const LINKED = "0x00000000000000000000000000000000000000a1";
const RECIPIENT = "0x00000000000000000000000000000000000000b2";
const estimate = vi.hoisted(() => vi.fn());

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({
    queryKey: ["account"],
    queryFn: () => ({
      name: "alice",
      profile: { tokens: [{ symbol: "ETH", type: "CHAIN", meta: { address: LINKED } }] }
    })
  })
}));
vi.mock("@ecency/sdk/wallets", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk/wallets")),
  useGetExternalWalletBalanceQuery: () => ({
    data: { chain: "eth", unit: "wei", balanceString: "5000000000000000000", balanceBigInt: 5000000000000000000n }
  }),
  getTokenPriceQueryOptions: () => ({ queryKey: ["price"], queryFn: () => 100 }),
  useExternalTransfer: () => ({ mutateAsync: vi.fn() }),
  estimateEvmGas: estimate
}));

const { EcencyWalletCurrency } = await import("@ecency/sdk/wallets");
const { ExternalTransferDialog } = await import(
  "@/features/wallet/external-transfer/external-transfer-dialog"
);

const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const type = (amount: string) =>
  fireEvent.change(screen.getByPlaceholderText("0.0"), { target: { value: amount } });

beforeEach(async () => {
  estimate.mockReset();
  renderWithQueryClient(
    <ExternalTransferDialog currency={EcencyWalletCurrency.ETH} username="alice" show={true} onHide={() => {}} />
  );
  await screen.findByRole("button", { name: /^external-transfer\.balance/ });
  fireEvent.change(screen.getByPlaceholderText("0x..."), { target: { value: RECIPIENT } });
});

it("estimates the fee once the amount is typed, not for every digit", async () => {
  estimate.mockResolvedValue({ estimatedFeeWei: 2000000000000000n });
  ["1", "1.2", "1.25"].forEach(type);
  await waitFor(() => expect(screen.getByText(/~0\.002/)).toBeInTheDocument());
  expect(estimate).toHaveBeenCalledTimes(1);
  expect(estimate).toHaveBeenCalledWith(LINKED, RECIPIENT, `0x${(1250000000000000000n).toString(16)}`, "ETH");
});

it("does not show the late fee of an amount that was typed before", async () => {
  let answerFirst = (_: object) => {};
  estimate.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
  type("1");
  await waitFor(() => expect(estimate).toHaveBeenCalledTimes(1));
  estimate.mockResolvedValueOnce({ estimatedFeeWei: 3000000000000000n });
  type("2");
  await waitFor(() => expect(screen.getByText(/~0\.003/)).toBeInTheDocument());
  answerFirst({ estimatedFeeWei: 2000000000000000n });
  await pause(20);
  expect(screen.getByText(/~0\.003/)).toBeInTheDocument();
});
