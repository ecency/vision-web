import { afterEach, describe, expect, test, vi } from "vitest";
import { GET } from "@/app/api/wallet/bridge-estimate/route";

const eth = {
  symbol: "ETH", chainId: "evm:1", decimals: 18, address: "0x" + "0".repeat(40),
  isNative: true, isVerified: true
};
const sol = {
  symbol: "SOL", chainId: "solana:mainnet", decimals: 9, address: "1".repeat(32),
  isNative: true, isVerified: true
};

function get(query: string) {
  return GET(new Request("https://example.test/api/wallet/bridge-estimate?" + query));
}

function provider(changes = {}) {
  const data = {
    source: eth, destination: sol, amount: "25000000000000000",
    outAmount: "644456137", minOut: "641000000",
    expiresAt: Date.now() + 20000, submitted: false, executable: false,
    reviewUrl: "/bridge/ethereum/eth/solana/sol/",
    fee: {
      chainId: eth.chainId, sourceAsset: eth.address, bps: 40, basis: "source-input",
      state: "quoted", expectedBaseUnits: "100000000000000"
    },
    additionalSourceFee: { symbol: "ETH", decimals: 18, amount: "1000000000000000" },
    ...changes
  };
  const request = vi.fn(async () => Response.json({
    resource: "agent.bridgeQuote", state: "available", data
  }));
  vi.stubGlobal("fetch", request);
  return request;
}

describe("wallet bridge estimates", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("requests an address-free quote and returns only the display fields", async () => {
    const request = provider();
    const response = await get("from=ETH");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      estimate: "0.644456137", minimum: "0.641", fee: "0.0001", extra: "0.001",
      expiresAt: expect.any(Number)
    });
    expect(request).toHaveBeenCalledWith(
      "https://www.bitpont.com/api/v1/agent/bridge/quote",
      expect.objectContaining({
        method: "POST", redirect: "error", cache: "no-store", body: JSON.stringify({
          sourceChain: eth.chainId, destinationChain: sol.chainId,
          from: eth.address, to: sol.address, amount: "25000000000000000", slippageBps: 50
        })
      })
    );
  });

  test("accepts pinned native ETH without optional registry metadata", async () => {
    provider({ source: { ...eth, isVerified: undefined } });
    expect((await get("from=ETH")).status).toBe(200);
  });

  test.each([
    { source: { ...eth, isVerified: false } },
    { source: { ...eth, isVerified: null } },
    { destination: { ...sol, isVerified: false } },
    { destination: { ...sol, isVerified: undefined } },
    { source: { ...eth, chainId: "evm:8453", isVerified: undefined } },
    { source: { ...eth, isNative: false, isVerified: undefined } },
    { source: { ...eth, decimals: 6, isVerified: undefined } }
  ])("rejects a mismatched native asset %j", async changes => {
    provider(changes);
    expect((await get("from=ETH")).status).toBe(502);
  });

  test.each([
    ["Base", "evm:8453", "base"], ["Arbitrum", "evm:42161", "arbitrum"], ["Optimism", "evm:10", "optimism"]
  ])("pins the %s ETH source and Ethereum destination", async (from, chainId, slug) => {
    const source = { ...eth, chainId, isVerified: undefined };
    const quote = {
      source, destination: { ...eth, isVerified: undefined }, amount: "500000000000000000",
      reviewUrl: "/bridge/" + slug + "/eth/ethereum/eth/",
      outAmount: "497559973813556204", minOut: "497559973813556204",
      fee: {
        chainId, sourceAsset: eth.address, bps: 40, basis: "source-input",
        state: "quoted", expectedBaseUnits: "2000000000000000"
      }
    };
    const request = provider(quote);
    const response = await get("from=" + from);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      estimate: "0.497559973813556204", fee: "0.002", extra: "0.001"
    });
    expect(request).toHaveBeenCalledWith(
      "https://www.bitpont.com/api/v1/agent/bridge/quote",
      expect.objectContaining({ body: JSON.stringify({
        sourceChain: chainId, destinationChain: "evm:1", from: eth.address,
        to: eth.address, amount: quote.amount, slippageBps: 50
      }) })
    );
    provider({ ...quote, destination: source });
    expect((await get("from=" + from)).status).toBe(502);
  });

  test("preserves all 18 ETH decimals and distinguishes an unknown extra fee", async () => {
    provider({
      source: sol, destination: eth, amount: "500000000", additionalSourceFee: null,
      reviewUrl: "/bridge/solana/sol/ethereum/eth/",
      outAmount: "18585622229518085", minOut: "18585622229518085",
      fee: {
        chainId: sol.chainId, sourceAsset: sol.address, bps: 40, basis: "source-input",
        state: "quoted", expectedBaseUnits: "2000000"
      }
    });
    const result = await get("from=SOL");
    expect(await result.json()).toMatchObject({
      estimate: "0.018585622229518085", fee: "0.002", extra: null
    });
  });

  test("distinguishes a value loss warning without returning any quote details", async () => {
    provider({ warning: "estimated-value-loss" });
    const result = await get("from=ETH");
    expect(result.status).toBe(422);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ warning: "estimated-value-loss" });
  });

  test("still rejects a mismatched quote with a value loss warning", async () => {
    provider({ warning: "estimated-value-loss", amount: "1" });
    expect((await get("from=ETH")).status).toBe(502);
  });

  test.each(["from=BTC", "from=constructor", "from=__proto__", "from=ETH&address=x", "from=ETH&from=SOL", ""])(
    "rejects unsupported query %s before contacting the provider",
    async query => {
      const request = provider();
      expect((await get(query)).status).toBe(400);
      expect(request).not.toHaveBeenCalled();
    }
  );

  test.each([
    { destination: { ...sol, isNative: false } }, { expiresAt: 1 },
    { source: { ...eth, address: sol.address } }, { minOut: "999999999" },
    { amount: "1" }, { fee: null }, { additionalSourceFee: { symbol: "USD" } },
    { reviewUrl: "https://example.org/" }, { executable: true }, { warning: "unavailable" }
  ])("rejects inconsistent responses %j", async changes => {
    provider(changes);
    expect((await get("from=ETH")).status).toBe(502);
  });
});
