import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const PENDING = { pending: true };
let account: Record<string, unknown> | null = null;
let activeUser: { username: string } | null = null;
let routeToken = "btc";
let loginType = "metamask";

vi.mock("next/navigation", () => ({
  useParams: () => ({ token: routeToken, username: "alice" }),
  usePathname: () => `/@alice/wallet/${routeToken}`
}));

vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getAccountFullQueryOptions: (username: string) => ({
      ...actual.getAccountFullQueryOptions(username),
      queryFn: () => (account === PENDING ? new Promise(() => {}) : Promise.resolve(account))
    })
  };
});

vi.mock("@ecency/sdk/wallets", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk/wallets")>("@ecency/sdk/wallets");
  return {
    ...actual,
    getTokenOperationsQueryOptions: () => ({
      queryKey: ["test", "token-operations"],
      queryFn: async () => []
    })
  };
});

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser })
}));

vi.mock("@/utils/user-token", () => ({
  getLoginType: () => loginType
}));

// The dialog itself is out of scope; render a marker so the test can see it mount.
vi.mock("@/features/wallet", () => ({
  ExternalTransferDialog: () => <div data-testid="external-transfer-dialog" />,
  WalletOperationsDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const { ProfileWalletTokenActions } = await import(
  "@/app/(dynamicPages)/profile/[username]/wallet/(token)/_components/profile-wallet-token-actions"
);

function linkWallet(symbol: string, address: string, meta: Record<string, unknown> = {}) {
  account = {
    name: "alice",
    profile: { tokens: [{ symbol, type: "CHAIN", meta: { address, ...meta } }] }
  };
}

describe("ProfileWalletTokenActions: BTC send", () => {
  beforeEach(() => {
    activeUser = { username: "alice" };
    routeToken = "btc";
    loginType = "metamask";
  });

  test("finds the linked wallet behind an empty entry of the profile", async () => {
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");
    (account as { profile: { tokens: unknown[] } }).profile.tokens.unshift(null, {});
    renderWithQueryClient(<ProfileWalletTokenActions />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /external\.transfer-button/ })).toBeEnabled()
    );
  });

  test("enables Send for a MetaMask user's own linked BTC wallet", async () => {
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");

    renderWithQueryClient(<ProfileWalletTokenActions />);

    // i18n is not initialised in specs, so labels render as their keys.
    // The loading card carries the same label, disabled: wait for the enabled one.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /external\.transfer-button/ })).toBeEnabled()
    );
    expect(await screen.findByTestId("external-transfer-dialog")).toBeInTheDocument();
  });

  test("offers to link MetaMask instead of Send for a watch-only address (flag saved in meta)", async () => {
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", { watchOnly: true });

    renderWithQueryClient(<ProfileWalletTokenActions />);

    const link = await screen.findByRole("link", { name: /external\.link-metamask-to-send/ });
    expect(link).toHaveAttribute("href", "/wallet/setup-external");
    expect(screen.queryByRole("button", { name: /external\.transfer-button/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("external-transfer-dialog")).not.toBeInTheDocument();
  });

  test("keeps Send disabled on someone else's watch-only address, without the link", async () => {
    activeUser = { username: "bob" };
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", { watchOnly: true });

    const { queryClient } = renderWithQueryClient(<ProfileWalletTokenActions />);
    // Assert on the loaded account: the loading card is disabled whoever owns it.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    const send = await screen.findByRole("button", { name: /external\.transfer-button/ });
    expect(send).toBeDisabled();
    expect(screen.queryByRole("link", { name: /external\.link-metamask-to-send/ })).not.toBeInTheDocument();
  });

  test("enables Send for a linked address explicitly marked not watch-only", async () => {
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", { watchOnly: false });

    renderWithQueryClient(<ProfileWalletTokenActions />);

    // The loading card carries the same label, disabled: wait for the enabled one.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /external\.transfer-button/ })).toBeEnabled()
    );
  });

  // The watch-only flag is in the account metadata: until it has loaded, Send
  // must not be offered.
  test("keeps Send disabled while the account metadata is still loading", async () => {
    account = PENDING;

    renderWithQueryClient(<ProfileWalletTokenActions />);

    const send = await screen.findByRole("button", { name: /external\.transfer-button/ });
    expect(send).toBeDisabled();
    expect(screen.queryByTestId("external-transfer-dialog")).not.toBeInTheDocument();
  });

  test("tells a non-MetaMask login on its own wallet how to send", async () => {
    loginType = "keychain";
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");

    renderWithQueryClient(<ProfileWalletTokenActions />);

    const card = await screen.findByRole("button", { name: /external\.login-metamask-to-send/ });
    expect(card).toBeDisabled();
    expect(screen.queryByTestId("external-transfer-dialog")).not.toBeInTheDocument();
  });

  test("shows a disabled Send to another login while the account loads", async () => {
    loginType = "keychain";
    account = PENDING;

    renderWithQueryClient(<ProfileWalletTokenActions />);

    const send = await screen.findByRole("button", { name: /external\.transfer-button/ });
    expect(send).toBeDisabled();
    expect(screen.queryByRole("button", { name: /external\.login-metamask-to-send/ })).not.toBeInTheDocument();
  });

  test("offers the MetaMask link, not a login, to another login's watch-only address", async () => {
    loginType = "keychain";
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", { watchOnly: true });

    renderWithQueryClient(<ProfileWalletTokenActions />);

    const link = await screen.findByRole("link", { name: /external\.link-metamask-to-send/ });
    expect(link).toHaveAttribute("href", "/wallet/setup-external");
    expect(screen.queryByRole("button", { name: /external\.login-metamask-to-send/ })).not.toBeInTheDocument();
  });

  test("keeps Send disabled when viewing someone else's BTC wallet", async () => {
    activeUser = { username: "bob" };
    linkWallet("BTC", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");

    const { queryClient } = renderWithQueryClient(<ProfileWalletTokenActions />);
    // Assert on the loaded account: the loading card is disabled whoever owns it.
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    const send = await screen.findByRole("button", { name: /external\.transfer-button/ });
    expect(send).toBeDisabled();
    expect(screen.queryByTestId("external-transfer-dialog")).not.toBeInTheDocument();
  });
});
