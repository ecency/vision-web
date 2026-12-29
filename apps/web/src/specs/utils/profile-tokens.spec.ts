import { expect, it } from "vitest";
import { getProfileTokens } from "@/utils/profile-tokens";

const btc = { symbol: "BTC", type: "CHAIN", meta: { address: "bc1" } };

it.each([
  ["no profile", undefined, []],
  ["no list", { tokens: { chain: btc } }, []],
  ["a text", { tokens: "BTC" }, []],
  ["entries without a name", { tokens: [null, 5, {}, { symbol: 5 }, btc] }, [btc]]
])("a profile with %s", (_, profile, tokens) => {
  expect(getProfileTokens(profile)).toEqual(tokens);
});
