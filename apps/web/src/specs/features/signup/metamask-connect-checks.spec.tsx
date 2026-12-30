import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const checks = vi.hoisted(() => ({
  isFree: vi.fn(),
  balance: {} as { data?: object; isError?: boolean }
}));

vi.mock("@ecency/sdk/wallets", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk/wallets")>("@ecency/sdk/wallets");
  const refetch = vi.fn();
  return {
    ...actual,
    fetchMultichainAddresses: async () => ({}),
    useGetExternalWalletBalanceQuery: () => ({ isLoading: false, isError: false, refetch, ...checks.balance }),
    getTokenPriceQueryOptions: () => ({ queryKey: ["test", "price"], queryFn: async () => 100 }),
    EcencyWalletsPrivateApi: {
      ...actual.EcencyWalletsPrivateApi,
      useCheckWalletExistence: () => ({ mutateAsync: checks.isFree })
    }
  };
});
vi.mock("@/features/shared", () => ({ error: vi.fn(), success: vi.fn() }));

const { MetamaskConnect } = await import("@/app/signup/wallet/_components/steps/metamask-connect");

const ONE_ETH = { unit: "wei", balanceString: "1000000000000000000", balanceBigInt: 1000000000000000000n };
const goOn = () => screen.getByRole("button", { name: "g.continue" });
const connect = async () => {
  renderWithQueryClient(<MetamaskConnect onVerified={vi.fn()} onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "signup-wallets.metamask.connect-button" }));
  await screen.findByRole("button", { name: /Ethereum/ });
};

beforeEach(() => {
  (window as any).ethereum = {
    isMetaMask: true,
    request: async () => ["0x742d35Cc6634C0532925a3b844Bc454e4438f44e"]
  };
  checks.isFree.mockReset().mockResolvedValue(true);
  checks.balance = { data: ONE_ETH };
});
afterEach(() => void delete (window as any).ethereum);

it("keeps saying that an address is used after another click on its chain", async () => {
  checks.isFree.mockResolvedValue(false);
  await connect();
  await screen.findByText("signup-wallets.metamask.address-in-use");
  fireEvent.click(screen.getByRole("button", { name: /Ethereum/ }));
  expect(screen.getByText("signup-wallets.metamask.address-in-use")).toBeInTheDocument();
  expect(goOn()).toBeDisabled();
});

it("lets the visitor go on when nobody could say whether the address is used", async () => {
  checks.isFree.mockRejectedValue(new Error("down"));
  await connect();
  await waitFor(() => expect(goOn()).toBeEnabled());
  expect(screen.queryByText("signup-wallets.metamask.address-in-use")).toBeNull();
});

it("does not call a wallet too empty when its balance could not be read", async () => {
  checks.balance = { isError: true };
  await connect();
  await screen.findByText("signup-wallets.validate-funds.balance-fetch-error");
  expect(screen.queryByText("signup-wallets.validate-funds.minimum-required")).toBeNull();
  expect(screen.queryByText("signup-wallets.validate-funds.estimated-value")).toBeNull();
  expect(goOn()).toBeDisabled();
});

it("says what is needed when the wallet is empty", async () => {
  checks.balance = { data: { ...ONE_ETH, balanceString: "0", balanceBigInt: 0n } };
  await connect();
  await screen.findByText("signup-wallets.validate-funds.minimum-required");
  expect(screen.queryByText("signup-wallets.validate-funds.balance-fetch-error")).toBeNull();
});
