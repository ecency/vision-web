import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  callRPCBroadcast: vi.fn(),
  broadcast: vi.fn(),
  checkStatus: vi.fn(),
  sent: [] as any[],
  /** the SDK has no way to write its operations down */
  isUnknown: false,
  id: "trx",
}));

vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  callRPCBroadcast: sdk.callRPCBroadcast,
  HiveTxTransaction: class {
    transaction: any;
    constructor(options?: { transaction: unknown }) {
      if (options && sdk.isUnknown) throw new Error("Unable to serialize transaction");
      if (options) sdk.sent.push((this.transaction = options.transaction));
    }
    // Its time limit is that of the chain's clock, which is not the one of the device.
    addOperation = async (...operation: unknown[]) => {
      this.transaction ??= {
        ref_block_num: 1234,
        ref_block_prefix: 5678,
        expiration: "2031-01-01T00:01:00",
        operations: [],
        extensions: [],
        signatures: []
      };
      this.transaction.operations.push(operation);
    };
    broadcast = sdk.broadcast;
    checkStatus = sdk.checkStatus;
    digest = () => ({ txId: sdk.id });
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
    sdk.id = "trx";
    delete (window as any).ethereum;
  });

  const vote = ["vote", { voter: "alice", author: "bob", permlink: "a-post", weight: 10000 }] as any;
  const send = (ops = [vote]) => {
    const request = vi.fn().mockResolvedValue({ signatures: ["sig"] });
    (window as any).ethereum = { request };
    return { request, result: createWebBroadcastAdapter().broadcastWithKeychain!("alice", ops, "posting") };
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
    expect(signed.expiration).toBe("2031-01-01T00:01:00");
    expect(sdk.broadcast).not.toHaveBeenCalled();
  });

  it("gives the snap every field and the names of extensions, and the chain their numbers", async () => {
    sdk.callRPCBroadcast.mockResolvedValue({ id: "trx", block_num: 1, trx_num: 0, expired: false });
    const beneficiaries = [{ account: "bob", weight: 100 }];
    const ops = [
      [
        "comment_options",
        {
          author: "alice",
          permlink: "a-post",
          max_accepted_payout: "1000000.000 HBD",
          percent_hbd: 10000,
          allow_votes: true,
          allow_curation_rewards: true,
          extensions: [[0, { beneficiaries }]]
        }
      ],
      [
        "recurrent_transfer",
        { from: "alice", to: "bob", amount: "0.000 HIVE", memo: "", recurrence: 24, executions: 2, extensions: [[1, { pair_id: 3 }]] }
      ],
      [
        "recurrent_transfer",
        // The way the SDK writes it.
        { from: "alice", to: "bob", amount: "0.000 HIVE", memo: "", recurrence: 24, executions: 2, extensions: [{ type: 1, value: { pair_id: 4 } }] }
      ]
    ] as any;
    const { request, result } = send(ops);
    await result;

    const signed = JSON.parse(request.mock.calls[0][0].params.request.params.transaction);
    expect(signed.signatures).toEqual([]);
    expect(signed.operations.map((op: any) => op.value.extensions)).toEqual([
      [{ type: "comment_payout_beneficiaries", value: { beneficiaries } }],
      [{ type: "recurrent_transfer_pair_id", value: { pair_id: 3 } }],
      [{ type: "recurrent_transfer_pair_id", value: { pair_id: 4 } }]
    ]);
    expect(sdk.callRPCBroadcast.mock.calls[0][1][0].operations).toEqual(ops);
  });

  // The transaction may be on chain: a failure here makes the user send it again.
  const timeout = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

  it("waits for the block of a transaction whose broadcast timed out", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(timeout());
    sdk.broadcast.mockResolvedValue({ tx_id: "trx", status: "unknown" });
    sdk.checkStatus
      .mockResolvedValueOnce({ status: "within_mempool" })
      .mockResolvedValue({ status: "within_reversible_block" });
    expect(await send().result).toMatchObject({ id: "trx" });
    expect(sdk.sent[0]).toMatchObject({ operations: [vote], signatures: ["sig"] });
    expect(sdk.checkStatus).toHaveBeenCalledTimes(2);
  });

  it("takes a duplicate for sent, and gives the id that the chain has it by", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(new Error("Duplicate transaction check failed"));
    sdk.checkStatus.mockImplementation(async () => {
      sdk.id = "trx-on-chain";
      return { status: "within_mempool" };
    });
    expect(await send().result).toMatchObject({ id: "trx-on-chain" });
    expect(sdk.broadcast).not.toHaveBeenCalled();

    sdk.checkStatus.mockRejectedValue(new Error("Failed to fetch"));
    expect(await send().result).toMatchObject({ id: "trx-on-chain" });
  });

  const refusal = (message: string, code = -32003) => Object.assign(new Error(message), { name: "RPCError", code });

  it.each([
    refusal("transaction expiration exception"),
    refusal("Assert Exception:now < trx.expiration: "),
    refusal("Internal error", -32603),
    // Of one node only, which is busy or behind.
    refusal("Unable to acquire READ lock"),
    refusal("Assert Exception:_db.head_block_num(): transaction tapos exception"),
    refusal("Assert Exception: Could not find API network_broadcast_api"),
    new Error("Failed to fetch")
  ])(
    "looks up a timed out transaction when sending it again fails: $message",
    async (failure) => {
      sdk.callRPCBroadcast.mockRejectedValue(timeout());
      sdk.broadcast.mockRejectedValue(failure);
      sdk.checkStatus.mockResolvedValue({ status: "within_reversible_block" });
      expect(await send().result).toMatchObject({ id: "trx" });
    }
  );

  it("fails when the timed out transaction expired", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(timeout());
    sdk.broadcast.mockRejectedValue(refusal("transaction expiration exception"));
    sdk.checkStatus.mockResolvedValue({ status: "expired_irreversible" });
    await expect(send().result).rejects.toThrow(/did not go through/);
  });

  it("fails at once when the chain refuses it the second time", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(timeout());
    sdk.broadcast.mockRejectedValue(refusal("missing required active authority"));
    await expect(send().result).rejects.toThrow(/active authority/);
    expect(sdk.checkStatus).not.toHaveBeenCalled();
  });

  // The connection may have broken after the transaction was sent.
  it.each(["Load failed", "network error", "The network connection was lost.", "HTTP 503 from one.test"])(
    "looks up a transaction whose connection broke: %s",
    async (message) => {
      sdk.callRPCBroadcast.mockRejectedValue(new TypeError(message));
      sdk.broadcast.mockRejectedValue(new TypeError(message));
      sdk.checkStatus.mockResolvedValue({ status: "within_reversible_block" });
      expect(await send().result).toMatchObject({ id: "trx" });
    }
  );

  it("does not call one failed that it can not look up", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(timeout());
    sdk.isUnknown = true;
    await expect(send().result).rejects.toThrow("Check your history before you send it again.");
    sdk.isUnknown = false;
  });

  it("says to check the history when the connection does not come back", async () => {
    vi.useFakeTimers();
    try {
      sdk.callRPCBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
      sdk.broadcast.mockRejectedValue(new TypeError("Failed to fetch"));
      sdk.checkStatus.mockRejectedValue(new TypeError("Failed to fetch"));
      const settled = send().result.catch((e) => e);
      await vi.advanceTimersByTimeAsync(20_000);
      expect((await settled).message).toBe(
        "The connection was lost. Check your history before you send it again."
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves nothing running when the wallet is not there any more", async () => {
    vi.useFakeTimers();
    try {
      const { result } = send();
      (window as any).ethereum.request.mockImplementation(() => {
        throw new Error("The wallet is gone.");
      });
      await expect(result).rejects.toThrow("The wallet is gone.");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails at once on a device that was offline before", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    sdk.callRPCBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(send().result).rejects.toThrow("Failed to fetch");
    expect(sdk.checkStatus).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("reports a refusal at once", async () => {
    sdk.callRPCBroadcast.mockRejectedValue(new Error("missing required active authority"));
    await expect(send().result).rejects.toThrow(/active authority/);
    expect(sdk.broadcast).not.toHaveBeenCalled();
  });
});
