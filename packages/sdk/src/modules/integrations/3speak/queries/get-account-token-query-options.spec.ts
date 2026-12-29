import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const decode = vi.hoisted(() => vi.fn());
vi.mock("hivesigner", () => ({
  default: {
    Client: class {
      decode = decode;
    },
  },
}));

const memo = vi.hoisted(() => ({ next: "" }));
vi.mock("@/modules/core", async (original) => ({
  ...(await original<typeof import("@/modules/core")>()),
  getBoundFetch: () => async () => ({ ok: true, json: async () => ({ memo: memo.next }) }),
}));

import { ConfigManager } from "@/modules/core";
import { getDecodeMemoQueryOptions } from "../../hivesigner/queries";
import { getAccountTokenQueryOptions } from "./get-account-token-query-options";

let client: QueryClient;
beforeEach(() => {
  // As in the web app: what was read is good for a minute.
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } });
  ConfigManager.setQueryClient(client);
  decode.mockReset();
  decode.mockImplementation(async (text: string) => ({ memoDecoded: `#decoded ${text}` }));
});
afterEach(() => void client.clear());

const token = () => client.fetchQuery({ ...getAccountTokenQueryOptions("alice", "hs"), staleTime: 0 });

it("has the token of the new challenge, not of the last one", async () => {
  memo.next = "first";
  expect(await token()).toBe("decoded first");
  memo.next = "second";
  expect(await token()).toBe("decoded second");
});

it("says what is wrong when the memo could not be decoded", async () => {
  memo.next = "first";
  decode.mockRejectedValue(new Error("refused by HiveSigner"));
  await expect(token()).rejects.toThrow("refused by HiveSigner");
  decode.mockResolvedValue({});
  await expect(token()).rejects.toThrow("[SDK][Integrations][3Speak]");
});

it("does not decode without a token of HiveSigner", async () => {
  await expect(client.fetchQuery(getDecodeMemoQueryOptions("alice", "memo", undefined))).rejects.toThrow(
    "[SDK][Integrations][HiveSigner]"
  );
});
