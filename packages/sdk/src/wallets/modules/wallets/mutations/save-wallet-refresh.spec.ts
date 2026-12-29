import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
  client: undefined as unknown,
  mutation: undefined as unknown as { onSuccess: (r: unknown, v: unknown, c: unknown) => void }
}));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => hooks.client,
  useQuery: () => ({ data: { name: "alice" } }),
  useMutation: (options: typeof hooks.mutation) => (hooks.mutation = options)
}));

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
