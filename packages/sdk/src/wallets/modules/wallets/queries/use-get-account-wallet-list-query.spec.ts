import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ConfigManager, getAccountFullQueryOptions } from "../../../../index";
import { getAccountWalletListQueryOptions } from "./use-get-account-wallet-list-query";

afterEach(() => void vi.unstubAllGlobals());

it("lists the tokens of a profile with odd entries when the portfolio can not be read", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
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
