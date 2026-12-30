import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConfigManager, getAccountFullQueryOptions, getPortfolioQueryOptions } from "../../../../index";
import { getAllTokensListQueryOptions } from "./get-all-tokens-list-query-options";
import { getAccountWalletListQueryOptions } from "./use-get-account-wallet-list-query";

beforeEach(() => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
});
afterEach(() => void vi.unstubAllGlobals());

it("lists the tokens of a profile with odd entries when the portfolio can not be read", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  ConfigManager.setQueryClient(client);
  const { queryKey } = getAccountFullQueryOptions("bob");
  const leo = { symbol: "LEO", type: "ENGINE", meta: { show: true } };
  client.setQueryDefaults(queryKey, { staleTime: Infinity });
  client.setQueryData(queryKey, {
    name: "bob",
    profile: { tokens: [null, { symbol: 5, meta: { show: true } }, leo] }
  } as never);

  const list = await client.fetchQuery(getAccountWalletListQueryOptions("bob", "usd"));
  expect(list).toEqual(["POINTS", "HIVE", "HP", "HBD", "LEO"]);
});

it.each([
  ["keeps the tokens of the side chain when it gave the portfolio none", [], ["LEO"]],
  ["leaves out what the account no longer has when it did", ["POB"], ["POB"]]
])("%s", async (_name, engine, expected) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  ConfigManager.setQueryClient(client);
  const token = (symbol: string, show: boolean) => ({ symbol, type: "ENGINE", meta: { show } });
  client.setQueryData(getAccountFullQueryOptions("bob").queryKey, {
    name: "bob",
    profile: { tokens: [token("LEO", true), token("BEE", false), token("POB", engine.length > 0)] }
  } as never);
  client.setQueryData(getPortfolioQueryOptions("bob", "usd", true).queryKey, {
    username: "bob",
    wallets: [
      { symbol: "HIVE", layer: "hive" },
      ...engine.map((symbol) => ({ symbol, layer: "engine" }))
    ]
  } as never);

  const list = await client.fetchQuery(getAccountWalletListQueryOptions("bob", "usd"));
  expect(list).toEqual(["POINTS", "HIVE", "HP", "HBD", ...expected]);
});

it("says whether the tokens of the side chain were read", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  ConfigManager.setQueryClient(client);
  expect(await client.fetchQuery(getAllTokensListQueryOptions("bob"))).toMatchObject({
    layer2: [],
    isLayer2Known: false
  });
  client.setQueryDefaults(["assets", "hive-engine", "balances"], { staleTime: Infinity });
  client.setQueryData(["assets", "hive-engine", "balances", "bob"], []);
  expect(
    await client.fetchQuery({ ...getAllTokensListQueryOptions("bob"), staleTime: 0 })
  ).toMatchObject({ layer2: [], isLayer2Known: true });
});
