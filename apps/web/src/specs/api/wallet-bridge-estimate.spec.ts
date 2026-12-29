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

  test.each(["from=BTC", "from=ETH&address=x", "from=ETH&from=SOL", ""])(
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
