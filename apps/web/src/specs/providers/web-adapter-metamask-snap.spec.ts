import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  getTransactionReference: vi.fn(),
  callRPCBroadcast: vi.fn(),
  broadcast: vi.fn(),
  sent: [] as any[],
}));

vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getTransactionReference: sdk.getTransactionReference,
  callRPCBroadcast: sdk.callRPCBroadcast,
  HiveTxTransaction: class {
    constructor({ transaction }: { transaction: unknown }) {
      sdk.sent.push(transaction);
    }
    broadcast = sdk.broadcast;
  },
}));

vi.mock("@/utils/user-token", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/user-token")>()),
  getLoginType: () => "metamask",
}));

import { createWebBroadcastAdapter } from "@/providers/sdk/web-broadcast-adapter";

/**
 * The MetaMask Snap path builds its own transaction: the block reference it
 * signs must be the SDK's (a block a few behind head, which a lagging node
 * still accepts), and the transaction it broadcasts must carry the same one.
 */
describe("MetaMask Snap broadcast", () => {
  afterEach(() => {
    vi.clearAllMocks();
    sdk.sent.length = 0;
    delete (window as any).ethereum;
  });

  const vote = ["vote", { voter: "alice", author: "bob", permlink: "a-post", weight: 10000 }] as any;
  const send = () => {
    sdk.getTransactionReference.mockResolvedValue({ ref_block_num: 1234, ref_block_prefix: 5678, maximum_block_size: 65536 });
    const request = vi.fn().mockResolvedValue({ signatures: ["sig"] });
    (window as any).ethereum = { request };
    return { request, result: createWebBroadcastAdapter().broadcastWithKeychain!("alice", [vote], "posting") };
  };

  it("signs and broadcasts the SDK's block reference, and waits for the block", async () => {
    sdk.callRPCBroadcast.mockResolvedValue({ id: "trx", block_num: 1, trx_num: 0, expired: false });
    const { request, result } = send();
    expect(await result).toMatchObject({ id: "trx", block_num: 1 });

    const signed = JSON.parse(request.mock.calls[0][0].params.request.params.transaction);
    expect(signed).toMatchObject({ ref_block_num: 1234, ref_block_prefix: 5678 });

    const [method, [broadcast]] = sdk.callRPCBroadcast.mock.calls[0];
    expect(method).toBe("condenser_api.broadcast_transaction_synchronous");
    expect(broadcast).toMatchObject({ ref_block_num: 1234, ref_block_prefix: 5678, signatures: ["sig"] });
    expect(broadcast.expiration).toBe(signed.expiration);
    expect(sdk.broadcast).not.toHaveBeenCalled();
  });

  // The transaction may be on chain: a failure here makes the user send it again.
  it.each([
    ["timed out", Object.assign(new Error("signal timed out"), { name: "TimeoutError" })],
    ["is a duplicate", new Error("Duplicate transaction check failed")]
  ])("finds out what happened to a transaction whose broadcast %s", async (_name, failure) => {
    sdk.callRPCBroadcast.mockRejectedValue(failure);
    sdk.broadcast.mockResolvedValue({ tx_id: "trx", status: "unknown" });
    expect(await send().result).toMatchObject({ id: "trx" });
    expect(sdk.sent[0]).toMatchObject({ operations: [vote], signatures: ["sig"] });
  });

  it("reports a refusal at once", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(new Error("missing required active authority"));
    await expect(send().result).rejects.toThrow(/active authority/);
    expect(sdk.broadcast).not.toHaveBeenCalled();
  });
});
