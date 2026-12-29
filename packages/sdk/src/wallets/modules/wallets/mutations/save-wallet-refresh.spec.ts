import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  client: undefined as unknown,
  account: { name: "alice" } as object,
  mutation: undefined as unknown as {
    mutationFn: (tokens: object[]) => Promise<unknown>;
    onSuccess: (r: unknown, v: unknown, c: unknown) => void;
  }
}));
const callRPC = vi.hoisted(() => vi.fn());
const updateProfile = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core/hive-tx")>()),
  callRPC
}));
vi.mock("@/modules/accounts/mutations/use-account-update", () => ({
  useAccountUpdate: () => ({ mutateAsync: updateProfile })
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => hooks.client,
  useQuery: () => ({ data: hooks.account }),
  useMutation: (options: typeof hooks.mutation) => (hooks.mutation = options)
}));

import { QueryKeys } from "@/modules/core";
import { useSaveWalletInformationToMetadata } from "./save-wallet-information-to-metadata";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// The portfolio only has the tokens the account shows, so a new one is on it after the change is in a block.
it("reads the tokens again in the currency of the user, and the portfolio they come from", () => {
  const client = new QueryClient();
  hooks.client = client;
  const portfolio = ["wallet", "portfolio", "v2", "alice", "eur", true];
  const list = ["ecency-wallets", "list", "alice", "eur"];
  const other = ["ecency-wallets", "list", "bob", "eur"];
  [portfolio, list, other].forEach((queryKey) => client.setQueryData(queryKey, []));
  const isOld = (queryKey: unknown[]) => client.getQueryState(queryKey)!.isInvalidated;

  useSaveWalletInformationToMetadata("alice");
  hooks.mutation.onSuccess({}, [], undefined);
  expect([isOld(portfolio), isOld(list)]).toEqual([false, true]);

  client.setQueryData(list, []);
  vi.advanceTimersByTime(4000);
  expect([isOld(portfolio), isOld(list), isOld(other)]).toEqual([true, true, false]);
});

const wallet = (symbol: string, address: string) => ({ symbol, type: "CHAIN", meta: { address, show: true } });
const row = (...tokens: object[]) => {
  const metadata = JSON.stringify({ profile: { version: 2, tokens } });
  return { name: "alice", posting_json_metadata: metadata, json_metadata: "" };
};
const rendered = (...tokens: object[]) => ({ ...row(...tokens), profile: { tokens } });
const saveEth = async (client = new QueryClient()) => {
  hooks.client = client;
  useSaveWalletInformationToMetadata("alice");
  await hooks.mutation.mutationFn([{ currency: "ETH", type: "CHAIN", address: "0xnew" }]);
  return updateProfile.mock.calls[0][0].tokens.map(({ symbol }: { symbol: string }) => symbol);
};

describe("what was saved elsewhere while this page was open", () => {
  beforeEach(() => {
    updateProfile.mockReset();
    callRPC.mockReset();
    hooks.account = rendered(wallet("BTC", "old"));
  });
  const answer = (account: object) =>
    callRPC.mockImplementation(async (method: string) => (method === "bridge.get_profile" ? {} : [account]));

  it("is still there after another address is saved", async () => {
    answer(row(wallet("BTC", "old"), wallet("SOL", "phone")));
    expect(await saveEth()).toEqual(["BTC", "SOL", "ETH"]);
  });

  it("is not guessed: nothing is saved when the account could not be read", async () => {
    callRPC.mockRejectedValue(new Error("down"));
    await expect(saveEth()).rejects.toThrow("down");
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("is not given up for an account that came without its profile", async () => {
    answer({ name: "alice", posting_json_metadata: "", json_metadata: "" });
    expect(await saveEth()).toEqual(["BTC", "ETH"]);
  });

  it("stays in the page when an account comes without its profile, the rest of it is written back from there", async () => {
    answer({ name: "alice", posting_json_metadata: "", json_metadata: "" });
    const client = new QueryClient();
    client.setQueryData(QueryKeys.accounts.full("alice"), hooks.account);
    await saveEth(client);
    const { posting_json_metadata, profile } = client.getQueryData<any>(QueryKeys.accounts.full("alice"));
    expect(posting_json_metadata).toBe((hooks.account as any).posting_json_metadata);
    expect(profile.tokens).toEqual((hooks.account as any).profile.tokens);
  });
});
