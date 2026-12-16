import { describe, expect, test } from "vitest";
import { toChainTokenEntries } from "@/app/wallet/setup-external/_components/chain-token-entries";

describe("toChainTokenEntries", () => {
  test("Watch Wallet entries are saved as watch-only", () => {
    expect(toChainTokenEntries({ BTC: " bc1qexample " }, { watchOnly: true })).toEqual([
      { currency: "BTC", type: "CHAIN", address: "bc1qexample", show: true, watchOnly: true }
    ]);
  });

  // buildTokensPayload deep-merges by symbol, so only an explicit false clears
  // a watch-only flag left by an earlier Watch Wallet entry for the same chain.
  test("MetaMask entries are saved with watchOnly false", () => {
    expect(toChainTokenEntries({ ETH: "0xabc" }, { watchOnly: false })).toEqual([
      { currency: "ETH", type: "CHAIN", address: "0xabc", show: true, watchOnly: false }
    ]);
  });

  test("skips empty addresses", () => {
    expect(toChainTokenEntries({ BTC: "", SOL: "  ", BNB: undefined }, { watchOnly: true })).toEqual([]);
  });
});
