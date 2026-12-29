import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getHiveEngineMetrics,
  getHiveEngineOpenOrders,
  getHiveEngineOrderBook,
  getHiveEngineTokenDelegation,
  getHiveEngineTokensBalances,
  getHiveEngineTokensMarket,
  getHiveEngineTokensMetadata,
  getHiveEngineTradeHistory
} from "./requests";

// getBoundFetch() caches the bound fetch on first call, so reuse one stable mock and
// reset it per test rather than recreating it.
const fetchMock = vi.fn();

const okResponse = (result: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({ result }),
});

const lastPayload = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body as string);

describe("getHiveEngineMetrics", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(okResponse([]));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("queries a single symbol by equality", async () => {
    await getHiveEngineMetrics("LEO");

    expect(lastPayload().params.query).toEqual({ symbol: "LEO" });
  });

  // The node caps `find` at 1000 rows. Asking for the held symbols keeps every one of
  // them in the answer; scanning the unfiltered page dropped the overflow.
  it("queries a list of symbols with $in", async () => {
    await getHiveEngineMetrics(["LEO", "COFFEE", "BEE"]);

    expect(lastPayload().params.query).toEqual({
      symbol: { $in: ["LEO", "COFFEE", "BEE"] },
    });
  });

  it("does not fall back to an unfiltered scan for an empty symbol list", async () => {
    await expect(getHiveEngineMetrics([])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still supports an unfiltered call when no symbol is given", async () => {
    await getHiveEngineMetrics();

    expect(lastPayload().params.query).toEqual({});
  });

  it("keeps the account filter alongside a symbol list", async () => {
    await getHiveEngineMetrics(["LEO"], "alice");

    expect(lastPayload().params.query).toEqual({
      symbol: { $in: ["LEO"] },
      account: "alice",
    });
  });

  it("passes a symbol list through the market alias", async () => {
    await getHiveEngineTokensMarket(undefined, ["LEO", "BEE"]);

    expect(lastPayload().params.query).toEqual({ symbol: { $in: ["LEO", "BEE"] } });
  });

});

const payloads = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body as string).params);

// A node orders `find` only by an index it has, and answers in the order of storage for any other
// name without an error: the first page is then made of the oldest orders.
describe("the order a node is asked for", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(okResponse([]));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is the best price first for the order book", async () => {
    await getHiveEngineOrderBook("LEO");

    expect(payloads().map(({ table, indexes }) => [table, indexes])).toEqual([
      ["buyBook", [{ index: "priceDec", descending: true }]],
      ["sellBook", [{ index: "priceDec", descending: false }]]
    ]);
  });

  it("is the newest first for trades and open orders", async () => {
    await getHiveEngineTradeHistory("LEO");
    await getHiveEngineOpenOrders("alice", "LEO");

    expect(payloads().map(({ table, indexes }) => [table, indexes])).toEqual([
      ["tradesHistory", [{ index: "_id", descending: true }]],
      ["buyBook", [{ index: "_id", descending: true }]],
      ["sellBook", [{ index: "_id", descending: true }]]
    ]);
  });
});

describe("a node that fails", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each<[string, () => Promise<unknown>]>([
    ["order book", () => getHiveEngineOrderBook("LEO")],
    ["trades", () => getHiveEngineTradeHistory("LEO")],
    ["open orders", () => getHiveEngineOpenOrders("alice", "LEO")],
    ["balances", () => getHiveEngineTokensBalances("alice")],
    ["token details", () => getHiveEngineTokensMetadata(["LEO"])],
    ["prices", () => getHiveEngineMetrics(["LEO"])]
  ])("is no empty answer: %s", async (_name, read) => {
    await expect(read()).rejects.toThrow("503");
  });

  it("is noticed when it answers with an error in place of the result", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ error: { code: -32603 } }) });
    await expect(getHiveEngineTokensBalances("alice")).rejects.toThrow("without a result");
  });
});

describe("getHiveEngineTokenDelegation", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("gives what one account delegated to another, to the last digit", async () => {
    fetchMock.mockResolvedValue(
      okResponse([{ from: "alice", to: "bob", symbol: "LEO", quantity: "12345678901.12345678" }])
    );
    expect(await getHiveEngineTokenDelegation("alice", "bob", "LEO")).toBe("12345678901.12345678");
    expect(lastPayload().params).toMatchObject({
      contract: "tokens",
      table: "delegations",
      query: { from: "alice", to: "bob", symbol: "LEO" }
    });
  });

  it("gives nothing for an account that got nothing, and no answer when there was none", async () => {
    fetchMock.mockResolvedValue(okResponse([]));
    expect(await getHiveEngineTokenDelegation("alice", "bob", "LEO")).toBe("0");
    fetchMock.mockResolvedValue(okResponse(null));
    await expect(getHiveEngineTokenDelegation("alice", "bob", "LEO")).rejects.toThrow("without a result");
  });
});
