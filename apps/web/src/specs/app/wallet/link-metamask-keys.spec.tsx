import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";

type KeyAuths = { key_auths: Array<[string, number]> };
type AccountUpdate = { memo_key: string; active: KeyAuths; posting: KeyAuths };
const h = vi.hoisted(() => ({
  broadcast: vi.fn(async (_operations: Array<[string, AccountUpdate]>) => undefined),
  client: undefined as QueryClient | undefined
}));
const auth = (key: string) => ({ weight_threshold: 1, account_auths: [], key_auths: [[key, 1]] });
const account = { name: "alice", owner: auth("STMo"), active: auth("STMa"), posting: auth("STMp"), memo_key: "STMmemo", json_metadata: "" };

vi.mock("@/core/react-query", () => ({ getQueryClient: () => h.client }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({ queryKey: ["account", "alice"], queryFn: async () => account, staleTime: 60_000 }),
  checkUsernameWalletsPendingQueryOptions: () => ({ queryKey: ["w"], queryFn: async () => ({ wallets: [] }) }),
  broadcastOperations: h.broadcast
}));
vi.mock("@ecency/sdk/wallets", () => ({
  EcencyWalletCurrency: { ETH: "ETH", BNB: "BNB", BTC: "BTC", SOL: "SOL" },
  EcencyWalletsPrivateApi: { useUpdateAccountWithWallets: () => ({ mutateAsync: vi.fn() }) },
  useSaveWalletInformationToMetadata: () => ({ mutateAsync: vi.fn() }),
  fetchMultichainAddresses: async () => ({}),
  installHiveSnap: async () => undefined,
  getHivePublicKeys: async () => ["owner", "active", "posting", "memo"].map((role) => ({ role, publicKey: `STMsnap-${role}` }))
}));
vi.mock("@/utils", () => ({ getAccessToken: () => "t", getSdkAuthContext: () => ({}), random: vi.fn() }));
vi.mock("@/utils/user-token", () => ({ getLoginType: () => "privateKey", getUser: () => undefined }));
vi.mock("@/features/shared", () => ({ error: vi.fn(), Stepper: () => null }));
vi.mock("@/features/shared/key-or-hot", () => ({
  KeyOrHot: ({ onKey }: { onKey: (key: unknown) => void }) => <button onClick={() => onKey({})}>sign-it</button>
}));

import { SetupExternalMetamask } from "@/app/wallet/setup-external/_components/setup-external-metamask";

describe("linking MetaMask to an account", () => {
  beforeEach(() => {
    h.broadcast.mockClear();
    h.client = createTestQueryClient();
    vi.stubGlobal("ethereum", { isMetaMask: true, request: async () => ["0x1"] });
    vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
  });

  const link = async () => {
    renderWithQueryClient(<SetupExternalMetamask onBack={vi.fn()} />, { queryClient: h.client });
    await act(async () => fireEvent.click(screen.getAllByRole("button").at(-1)!));
    await act(async () => fireEvent.click(await screen.findByText("sign-it")));
    await vi.waitFor(() => expect(h.broadcast).toHaveBeenCalled());
    return h.broadcast.mock.calls[0][0][0][1];
  };

  it("adds keys and keeps the account's memo key", async () => {
    const op = await link();
    expect(op.memo_key).toBe("STMmemo");
    expect(op.active.key_auths).toEqual([["STMa", 1], ["STMsnap-active", 1]]);
  });

  it("builds on the account as it is now, not on a cached copy", async () => {
    h.client!.setQueryData(["account", "alice"], { ...account, posting: auth("STMremoved") });
    const op = await link();
    expect(op.posting.key_auths.map(([key]) => key)).toEqual(["STMp", "STMsnap-posting"]);
  });
});
