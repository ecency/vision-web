import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({ client: undefined as any, chain: undefined as any }));
const sent = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callRPC: async (method: string) => (method === "bridge.get_profile" ? null : [held.chain]),
}));
// A mutation runs as the library does it, without a page around it.
vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useQueryClient: () => held.client,
    useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data: held.client.getQueryData(queryKey) }),
    useMutation: (options: object) => ({
      mutateAsync: (variables: unknown) => new actual.MutationObserver(held.client, options as any).mutate(variables as any),
    }),
  };
});

import { getAccountFullQueryOptions } from "@/modules/accounts";
import { useSaveWalletInformationToMetadata } from "./save-wallet-information-to-metadata";

const wallet = (symbol: string) => ({ symbol, type: "CHAIN", meta: { address: `old-${symbol}`, show: true } });

it("an address that is saved right after another one leaves that one in the list", async () => {
  const metadata = JSON.stringify({ profile: { name: "Alice", tokens: [wallet("SOL")], version: 2 } });
  held.chain = { name: "alice", json_metadata: "", posting_json_metadata: metadata };
  held.client = new QueryClient();
  await held.client.fetchQuery(getAccountFullQueryOptions("alice"));
  const adapter = { broadcast: async (ops: any) => (sent(JSON.parse(ops[0][1].posting_json_metadata).profile), { id: "tx" }) };
  const save = (currency: string) =>
    (useSaveWalletInformationToMetadata("alice", adapter as any).mutateAsync as any)([
      { currency, type: "CHAIN", address: `new-${currency}` },
    ]);

  await save("BTC");
  // The node has not got the first change yet.
  await save("ETH");

  const [first, second] = sent.mock.calls.map(([profile]) => profile);
  expect(first.tokens.map((token: any) => token.symbol)).toEqual(["SOL", "BTC"]);
  expect(second.tokens.map((token: any) => token.symbol)).toEqual(["SOL", "BTC", "ETH"]);
  expect(second.name).toBe("Alice");
});
