import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";
import { EcencyWalletCurrency } from "@ecency/sdk/wallets";

const mocks = vi.hoisted(() => ({ sign: vi.fn(), create: vi.fn(), keys: vi.fn(), error: vi.fn(), record: vi.fn() }));

vi.mock("@ecency/sdk/wallets", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk/wallets")>("@ecency/sdk/wallets");
  return {
    ...actual,
    installHiveSnap: vi.fn(async () => {}),
    getHivePublicKeys: mocks.keys,
    buildWalletSignupMessage: (...args: unknown[]) => JSON.stringify(args),
    signWalletMessage: mocks.sign,
    EcencyWalletsPrivateApi: {
      ...actual.EcencyWalletsPrivateApi,
      useCreateAccountWithWallets: () => ({ mutateAsync: mocks.create })
    }
  };
});
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  EcencyAnalytics: { useRecordActivity: () => ({ mutateAsync: mocks.record }) }
}));
vi.mock("@/features/shared", () => ({ error: mocks.error, success: vi.fn() }));
vi.mock("@/features/shared/login/hooks/use-login-by-metamask", () => ({
  useLoginByMetaMask: () => ({ mutateAsync: vi.fn() })
}));

const { MetamaskAccountCreating } = await import("@/app/signup/wallet/_components/steps/metamask-account-creating");

const ROLES = ["owner", "active", "posting", "memo"];
const HIVE_KEYS = {
  ownerPublicKey: "STMowner",
  activePublicKey: "STMactive",
  postingPublicKey: "STMposting",
  memoPublicKey: "STMmemo"
};
const wallet = { currency: EcencyWalletCurrency.BTC, address: "bc1qme", addresses: { BTC: "bc1qme", ETH: "0x1" } };
const renderStep = () => renderWithQueryClient(<MetamaskAccountCreating username="alice" verifiedWallet={wallet} />);

describe("MetamaskAccountCreating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.keys.mockResolvedValue(ROLES.map((role) => ({ role, publicKey: `STM${role}` })));
    mocks.sign.mockResolvedValue("signed");
    mocks.create.mockReturnValue(new Promise(() => {}));
  });

  test("signs the username, wallet and Hive keys with the chosen wallet and sends the signature", async () => {
    renderStep();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.sign).toHaveBeenCalledWith("BTC", "bc1qme", JSON.stringify(["alice", "BTC", "bc1qme", HIVE_KEYS]));
    expect(mocks.create.mock.calls[0][0]).toMatchObject({
      currency: "BTC",
      address: "bc1qme",
      hiveKeys: HIVE_KEYS,
      signature: "signed"
    });
  });

  test.each([
    ["ETH", Object.assign(new Error("denied"), { code: 4001 })],
    ["BTC", new Error("User canceled the confirmation")]
  ])("creates nothing when the %s prompt is closed, and signs again on retry", async (_, closed) => {
    mocks.sign.mockRejectedValueOnce(closed);
    renderStep();
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("signup-wallets.metamask.sign-rejected"));
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button"));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  });

  test("says which account to use when MetaMask is on another one", async () => {
    mocks.sign.mockRejectedValueOnce(new Error("ACCOUNT_MISMATCH"));
    renderStep();
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("signup-wallets.metamask.account-mismatch"));
    expect(mocks.create).not.toHaveBeenCalled();
  });

  test("does not ask for a signature when a Hive key is missing", async () => {
    mocks.keys.mockResolvedValue([{ role: "owner", publicKey: "STMowner" }]);
    renderStep();
    await waitFor(() => expect(mocks.error).toHaveBeenCalled());
    expect(mocks.sign).not.toHaveBeenCalled();
  });

  test("leads back to the name and the wallet when the signup is refused", async () => {
    mocks.create.mockRejectedValueOnce(new Error("This username already has a wallet signup in progress"));
    const startOver = vi.fn();
    renderWithQueryClient(
      <MetamaskAccountCreating username="alice" verifiedWallet={wallet} onStartOver={startOver} />
    );
    fireEvent.click(await screen.findByRole("button", { name: "signup-wallets.metamask.change-details" }));
    expect(startOver).toHaveBeenCalledTimes(1);
  });
});
