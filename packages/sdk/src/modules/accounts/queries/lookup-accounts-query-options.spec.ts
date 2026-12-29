import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { lookupAccountsQueryOptions } from "./lookup-accounts-query-options";
import { getSearchAccountsByUsernameQueryOptions } from "./search-accounts-by-username-query-options";
import { getSearchAccountQueryOptions } from "@/modules/search/queries/get-search-account-query-options";
import { getAccountReputationsQueryOptions } from "./get-account-reputations-query-options";

const mockCallRPC = vi.hoisted(() => vi.fn());

vi.mock("@/modules/core/hive-tx", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/core/hive-tx")>();
  return {
    ...actual,
    callRPC: mockCallRPC
  };
});

const runQuery = (options: any) =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } }).fetchQuery(options);

describe("account prefix lookups", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("looks up a normal prefix", async () => {
    mockCallRPC.mockResolvedValue(["good-karma"]);

    await expect(runQuery(lookupAccountsQueryOptions("good", 5))).resolves.toEqual([
      "good-karma"
    ]);
    expect(mockCallRPC).toHaveBeenCalledWith("condenser_api.lookup_accounts", ["good", 5]);
  });

  // Regression: #1403. lower_bound_name is an account_name_type, so hived asserts on
  // the byte length while parsing the argument. The editor's `@` autocomplete feeds
  // this whatever follows the `@`, so `@aliveandthriving,` in prose arrives intact.
  it("answers with no matches instead of asking the node about an unqueryable prefix", async () => {
    for (const token of [
      "aliveandthriving,",
      "minismallholding!",
      "isaacmartiubeda(64)",
      "вцпк33ппп43"
    ]) {
      await expect(runQuery(lookupAccountsQueryOptions(token, 5))).resolves.toEqual([]);
    }

    expect(mockCallRPC).not.toHaveBeenCalled();
  });

  it("applies the same guard to reputations", async () => {
    await expect(
      runQuery(getAccountReputationsQueryOptions("aliveandthriving,", 20))
    ).resolves.toEqual([]);
    expect(mockCallRPC).not.toHaveBeenCalled();

    mockCallRPC.mockResolvedValue([{ account: "good-karma", reputation: 1 }]);
    await runQuery(getAccountReputationsQueryOptions("good", 20));
    expect(mockCallRPC).toHaveBeenCalledWith("condenser_api.get_account_reputations", [
      "good",
      20
    ]);
  });

  describe.each([
    ["lookupAccountsQueryOptions", lookupAccountsQueryOptions],
    ["getSearchAccountsByUsernameQueryOptions", getSearchAccountsByUsernameQueryOptions],
    ["getSearchAccountQueryOptions", getSearchAccountQueryOptions]
  ])("%s", (_name, search: (query: string, limit?: number) => any) => {
    it.each(["Good", "@good", " good "])("looks for the names that begin with good for %j", async (typed) => {
      mockCallRPC.mockResolvedValue([]);
      await runQuery(search(typed, 5));
      expect(mockCallRPC).toHaveBeenCalledWith("condenser_api.lookup_accounts", ["good", 5]);
    });

    it("answers a text that is no beginning of a name without asking a node", async () => {
      await expect(runQuery(search("sebasti\u00e1n.bilbao", 5))).resolves.toEqual([]);
      await expect(runQuery(search("@", 5))).resolves.toEqual([]);
      expect(mockCallRPC).not.toHaveBeenCalled();
    });

    it("keeps a short and a long list apart", () => {
      expect(search("good", 5).queryKey).not.toEqual(search("good", 20).queryKey);
    });
  });

  it("finds an excluded name no more", async () => {
    mockCallRPC.mockResolvedValue(["good", "good-karma"]);
    await expect(runQuery(getSearchAccountsByUsernameQueryOptions("good", 5, ["good"]))).resolves.toEqual(["good-karma"]);
  });
});
