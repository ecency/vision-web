import "@testing-library/jest-dom";
import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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

describe("ProfileWalletTokenActions: cross-chain Receive", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function receive(symbol: string, watchOnly = false, owner = "alice") {
    activeUser = { username: owner };
    loginType = "metamask";
    routeToken = symbol.toLowerCase();
    linkWallet(symbol, "linked-address", { watchOnly });
    const { queryClient } = renderWithQueryClient(<ProfileWalletTokenActions />);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    fireEvent.click(await screen.findByRole("button", { name: /external\.receive-button/ }));
    await screen.findByText("profile-wallet.external.address-label");
  }

  test.each([
    ["SOL", "ETH", "ethereum/eth/solana/sol"],
    ["ETH", "SOL", "solana/sol/ethereum/eth"]
  ])("quotes %s only on request without sharing the address", async (destination, source, route) => {
    const request = vi.fn(async () => Response.json({
      estimate: "0.65", minimum: "0.64", fee: "0.0001", extra: "0.001",
      expiresAt: Date.now() + 20000
    }));
    vi.stubGlobal("fetch", request);
    await receive(destination);
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByText("profile-wallet.external.bridge-review")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /external\.bridge-quote/ }));
    const link = await screen.findByRole("link", { name: /external\.bridge-review/ });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/api/wallet/bridge-estimate?from=" + source,
      expect.objectContaining({ credentials: "omit" })
    );
    expect(link).toHaveAttribute("href", "https://www.bitpont.com/bridge/" + route + "/");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("profile-wallet.external.bridge-extra")).toBeInTheDocument();
    expect(screen.getByText("0.65 " + destination)).toBeInTheDocument();
    expect(screen.getByText("0.64 " + destination)).toBeInTheDocument();
  });

  test.each([
    ["ETH", true, "alice"], ["SOL", false, "bob"], ["BTC", false, "alice"]
  ] as const)("keeps ordinary Receive for %s watch=%s viewer=%s", async (symbol, watchOnly, viewer) => {
    await receive(symbol, watchOnly, viewer);
    expect(screen.queryByText("profile-wallet.external.bridge-quote")).not.toBeInTheDocument();
  });

  test("switching ETH sources clears the old quote and requests nothing until a click", async () => {
    const request = vi.fn(async () => Response.json({
      estimate: "0.497", minimum: "0.496", fee: "0.002", extra: "0.001",
      expiresAt: Date.now() + 20000
    }));
    vi.stubGlobal("fetch", request);
    await receive("ETH");
    const picker = screen.getByRole("combobox", { name: /external\.bridge-source/ });
    for (const [index, source] of ["Base", "Optimism", "Arbitrum"].entries()) {
      fireEvent.change(picker, { target: { value: source } });
      expect(request).toHaveBeenCalledTimes(index);
      expect(screen.queryByRole("link", { name: /external\.bridge-review/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /external\.bridge-quote/ }));
      const link = await screen.findByRole("link", { name: /external\.bridge-review/ });
      expect(request).toHaveBeenLastCalledWith(
        "/api/wallet/bridge-estimate?from=" + source, expect.objectContaining({ credentials: "omit" })
      );
      expect(link).toHaveAttribute("href", "https://www.bitpont.com/bridge/" + source.toLowerCase() + "/eth/ethereum/eth/");
      expect(screen.getByText("0.002 ETH")).toBeInTheDocument();
      expect(screen.getByText("0.001 ETH")).toBeInTheDocument();
    }
  });

  test("changing the ETH source cancels a pending estimate", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((_: string, options: RequestInit) => {
      signal = options.signal ?? undefined;
      return new Promise<Response>((_, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("cancelled")));
      });
    }));
    await receive("ETH");
    fireEvent.click(screen.getByRole("button", { name: /external\.bridge-quote/ }));
    await waitFor(() => expect(signal?.aborted).toBe(false));
    fireEvent.change(screen.getByRole("combobox", { name: /external\.bridge-source/ }), { target: { value: "Base" } });
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(screen.queryByRole("link", { name: /external\.bridge-review/ })).not.toBeInTheDocument();
  });

  test("requires another click after an offline quote request", async () => {
    const request = vi.fn(async () => Response.json({
      estimate: "0.65", minimum: "0.64", fee: "0.0001", extra: null,
      expiresAt: Date.now() + 20000
    }));
    vi.stubGlobal("fetch", request);
    await receive("SOL");
    const quote = () => screen.findByRole("button", { name: /external\.bridge-quote/ });
    const wasOnline = onlineManager.isOnline();
    try {
      act(() => onlineManager.setOnline(false));
      fireEvent.click(await quote());
      await screen.findByText("profile-wallet.external.bridge-unavailable");
      expect(screen.getByText("profile-wallet.external.address-label")).toBeInTheDocument();
      act(() => onlineManager.setOnline(true));
      expect(await quote()).toBeEnabled();
      expect(request).not.toHaveBeenCalled();

      fireEvent.click(await quote());
      await screen.findByRole("link", { name: /external\.bridge-review/ });
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      act(() => onlineManager.setOnline(wasOnline));
    }
  });

  test("requests an estimate in browsers without AbortSignal.timeout", async () => {
    vi.stubGlobal("AbortSignal", { timeout: undefined });
    const request = vi.fn(async () => Response.json({
      estimate: "0.65", minimum: "0.64", fee: "0.0001", extra: null,
      expiresAt: Date.now() + 20000
    }));
    vi.stubGlobal("fetch", request);
    await receive("SOL");
    fireEvent.click(await screen.findByRole("button", { name: /external\.bridge-quote/ }));
    await screen.findByRole("link", { name: /external\.bridge-review/ });
    expect(request).toHaveBeenCalledWith(
      "/api/wallet/bridge-estimate?from=ETH",
      expect.objectContaining({ signal: expect.objectContaining({ aborted: false }) })
    );
  });

  test("removes the review link at expiry and allows a new quote", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      estimate: "0.65", minimum: "0.64", fee: "0.0001", extra: null,
      expiresAt: Date.now() + 300
    })));
    await receive("SOL");
    fireEvent.click(await screen.findByRole("button", { name: /external\.bridge-quote/ }));
    await screen.findByRole("link", { name: /external\.bridge-review/ });
    await screen.findByRole("button", { name: /external\.bridge-quote/ });
    expect(screen.queryByText("profile-wallet.external.bridge-review")).not.toBeInTheDocument();
  });

  test("explains a flagged quote and only offers review after a fresh, clean estimate", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ warning: "estimated-value-loss" }, { status: 422 }))
      .mockResolvedValueOnce(Response.json({
        estimate: "0.018", minimum: "0.017", fee: "0.002", extra: null,
        expiresAt: Date.now() + 20000
      }));
    vi.stubGlobal("fetch", request);
    await receive("ETH");
    const quote = () => screen.findByRole("button", { name: /external\.bridge-quote/ });
    fireEvent.click(await quote());
    await screen.findByText("profile-wallet.external.bridge-value-loss");
    expect(screen.getByText("profile-wallet.external.address-label")).toBeInTheDocument();
    expect(screen.queryByText("profile-wallet.external.bridge-review")).not.toBeInTheDocument();
    expect(screen.queryByText("profile-wallet.external.bridge-minimum")).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);

    fireEvent.click(await quote());
    await screen.findByRole("link", { name: /external\.bridge-review/ });
    expect(screen.queryByText("profile-wallet.external.bridge-value-loss")).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
  });

  test.each([502, 422])("keeps the receive address available on an unexpected %s", async status => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ warning: "unknown" }, { status })));
    await receive("SOL");
    fireEvent.click(await screen.findByRole("button", { name: /external\.bridge-quote/ }));
    await screen.findByText("profile-wallet.external.bridge-unavailable");
    expect(screen.getByText("profile-wallet.external.address-label")).toBeInTheDocument();
    expect(screen.queryByText("profile-wallet.external.bridge-review")).not.toBeInTheDocument();
  });
});
