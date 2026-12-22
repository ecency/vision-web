import { describe, it, expect, vi, afterEach } from "vitest";

const callRPC = vi.hoisted(() => vi.fn());
vi.mock("./helpers/call", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./helpers/call")>()),
  callRPC,
}));

import { Transaction, TransactionTooLargeError, getTransactionReference } from "./Transaction";
import { config } from "./config";
import { PrivateKey } from "./helpers/PrivateKey";

// Minimal serializable transaction, as produced externally (e.g. by hive-uri's
// resolveTransaction) WITHOUT a `signatures` field.
const baseTx = {
  ref_block_num: 1234,
  ref_block_prefix: 5678901,
  expiration: "2026-06-20T17:00:00",
  operations: [
    ["vote", { voter: "alice", author: "bob", permlink: "a-post", weight: 10000 }],
  ],
  extensions: [],
} as any;

describe("Transaction constructor – signatures normalization", () => {
  it("adds an empty signatures array when the source tx omits it (hive-uri sign regression)", () => {
    const tx = { ...baseTx }; // no `signatures`
    const t = new Transaction({ transaction: tx });
    expect(Array.isArray(t.transaction?.signatures)).toBe(true);
    expect(t.transaction?.signatures).toEqual([]);
  });

  it("preserves an existing signatures array", () => {
    const tx = { ...baseTx, signatures: ["deadbeef"] };
    const t = new Transaction({ transaction: tx });
    expect(t.transaction?.signatures).toEqual(["deadbeef"]);
  });

  it("replaces a non-array signatures value", () => {
    const tx = { ...baseTx, signatures: null };
    const t = new Transaction({ transaction: tx });
    expect(t.transaction?.signatures).toEqual([]);
  });
});

describe("Transaction size limit", () => {
  const key = PrivateKey.fromSeed("size-limit-spec");
  const comment = (bodyLength: number) => [
    "comment",
    {
      parent_author: "",
      parent_permlink: "test",
      author: "alice",
      permlink: "a-post",
      title: "t",
      body: "x".repeat(bodyLength),
      json_metadata: "{}",
    },
  ];
  const commentTx = (bodyLength: number, maximumBlockSize: number | null = 65536) => {
    const t = new Transaction({
      transaction: { ...baseTx, signatures: [], operations: [comment(bodyLength)] },
    });
    t.maximumBlockSize = maximumBlockSize ?? undefined;
    return t;
  };
  // Body length that makes the unsigned transaction exactly `size` bytes; body
  // lengths here share one 3-byte varint range, so each char adds one byte.
  const bodyFor = (size: number) => 60_000 + (size - commentTx(60_000).size());

  it("counts each signature and the signature count", () => {
    const t = commentTx(10);
    const unsigned = t.size();
    expect(t.size(1)).toBe(unsigned + 65);
    t.sign(key);
    expect(t.size()).toBe(unsigned + 65);
  });

  it("sizes the signature count varint", () => {
    const t = commentTx(10);
    const unsigned = t.size() - 1;
    expect(t.size(127)).toBe(unsigned + 1 + 127 * 65);
    expect(t.size(128)).toBe(unsigned + 2 + 128 * 65);
    expect(t.size(16_384)).toBe(unsigned + 3 + 16_384 * 65);
  });

  it("signs a transaction at exactly maximum_block_size - 256", () => {
    const t = commentTx(bodyFor(65536 - 256 - 65));
    expect(t.size(1)).toBe(65280);
    expect(() => t.sign(key)).not.toThrow();
  });

  it("refuses one byte over and adds no signature", () => {
    const t = commentTx(bodyFor(65536 - 256 - 65 + 1));
    expect(() => t.sign(key)).toThrow(TransactionTooLargeError);
    expect(t.transaction?.signatures).toEqual([]);
  });

  it("refuses when only the signature pushes it over", () => {
    const t = commentTx(bodyFor(65279));
    expect(t.size()).toBeLessThanOrEqual(65280);
    expect(() => t.sign(key)).toThrow(TransactionTooLargeError);
  });

  it("follows a larger witness-voted block size", () => {
    expect(() => commentTx(100_000, 131072).sign(key)).not.toThrow();
    expect(() => commentTx(140_000, 131072).sign(key)).toThrow(TransactionTooLargeError);
  });

  it("only enforces the protocol ceiling when the block size is unknown", () => {
    expect(() => commentTx(100_000, null).sign(key)).not.toThrow();
    expect(() => commentTx(2 * 1024 * 1024, null).sign(key)).toThrow(TransactionTooLargeError);
  });

  it("counts every key when signing with several at once", () => {
    const other = PrivateKey.fromSeed("size-limit-spec-2");
    // Fits with one signature, not with two.
    const t = commentTx(bodyFor(65280 - 65 - 30));
    expect(() => t.sign([key, other])).toThrow(TransactionTooLargeError);
    expect(t.transaction?.signatures).toEqual([]);
  });

  it("keeps the block size when copied from another Transaction", () => {
    const copy = new Transaction({ transaction: commentTx(100_000, 65536) });
    expect(copy.maximumBlockSize).toBe(65536);
    expect(() => copy.sign(key)).toThrow(TransactionTooLargeError);
  });

  it("ignores a block size outside the consensus bounds", () => {
    expect(() => commentTx(100_000, 0).sign(key)).not.toThrow();
    expect(() => commentTx(100_000, 4 * 1024 * 1024).sign(key)).not.toThrow();
    // An out-of-range vote above the ceiling must not lift the ceiling.
    expect(() => commentTx(2 * 1024 * 1024, 4 * 1024 * 1024).sign(key)).toThrow(TransactionTooLargeError);
    expect(() => commentTx(100_000, "65536" as unknown as number).sign(key)).toThrow(
      TransactionTooLargeError
    );
  });

  it("records maximum_block_size from the properties it builds on", async () => {
    callRPC.mockResolvedValueOnce({
      head_block_number: 100,
      head_block_id: "00000064" + "ab".repeat(16),
      maximum_block_size: 131072,
    });
    const t = new Transaction();
    await t.addOperation("comment", comment(100_000)[1] as any);
    expect(t.maximumBlockSize).toBe(131072);
    expect(() => t.sign(key)).not.toThrow();
  });
});

describe("optional fields", () => {
  const update = (extra: Record<string, unknown>) =>
    new Transaction({
      transaction: {
        ...baseTx,
        signatures: [],
        operations: [
          [
            "account_update2",
            { account: "alice", json_metadata: "", posting_json_metadata: "{}", extensions: [], ...extra },
          ],
        ],
      },
    }).digest().txId;

  it("serializes a null optional like an absent one, as hived reads it", () => {
    expect(update({ memo_key: null, posting: null })).toBe(update({}));
  });
});

describe("key_auths order", () => {
  const pub = (seed: string) => PrivateKey.fromLogin("alice", seed, "owner").createPublic();
  const authority = (keys: ReturnType<typeof pub>[], names: string[] = []) => ({
    weight_threshold: 1,
    account_auths: names.map((name) => [name, 1]),
    key_auths: keys.map((k) => [k.toString(), 1]),
  });
  const update = (keys: ReturnType<typeof pub>[], names: string[] = []) =>
    new Transaction({
      transaction: {
        ...baseTx,
        signatures: [],
        operations: [
          [
            "account_update",
            {
              account: "alice",
              owner: authority(keys),
              active: authority(keys),
              posting: authority(keys, names),
              memo_key: pub("memo").toString(),
              json_metadata: "",
            },
          ],
        ],
      },
    }).digest().txId;

  // hived re-sorts key_auths by key bytes before hashing, so the signed digest
  // must not depend on the order the caller listed them in. Found on a key
  // rotation where a base58 sort made the node reject the owner signature.
  it("signs the same digest whatever order the keys arrive in", () => {
    const keys = ["a", "b", "c", "d", "e"].map(pub);
    const byBytes = [...keys].sort((x, y) => {
      for (let i = 0; i < 33; i++) if (x.key[i] !== y.key[i]) return x.key[i] - y.key[i];
      return 0;
    });
    const byString = [...keys].sort((x, y) => x.toString().localeCompare(y.toString()));
    expect(byString.map(String)).not.toEqual(byBytes.map(String));
    expect(update(byString)).toBe(update(byBytes));
    expect(update([...keys].reverse())).toBe(update(byBytes));
  });

  it("matches the txid hived computes for the same transaction", () => {
    // Expected value from condenser_api.get_transaction_hex on a live node, so
    // this pins hived's order rather than only order independence.
    const keys = ["a", "b", "c", "d", "e"].map(pub);
    const auth = {
      weight_threshold: 1,
      account_auths: [["peakd.app", 1], ["ecency", 1]],
      key_auths: keys.map((k) => [k.toString(), 1]),
    };
    const txId = new Transaction({
      transaction: {
        ...baseTx,
        signatures: [],
        operations: [
          [
            "account_update",
            { account: "alice", owner: auth, active: auth, posting: auth, memo_key: keys[0].toString(), json_metadata: "" },
          ],
        ],
      },
    }).digest().txId;
    expect(txId).toBe("b9117a2bf9c740d3da58abee44704a66dd19c925");
  });

  it("sorts account_auths by name bytes, shorter prefix first", () => {
    const keys = [pub("a")];
    const sorted = ["demo", "ecency", "ecency.app", "peakd.app"];
    expect(update(keys, ["peakd.app", "ecency.app", "demo", "ecency"])).toBe(update(keys, sorted));
  });
});

describe("witness_set_properties props order", () => {
  it("matches the txid hived computes for out-of-order props", () => {
    // Expected value from condenser_api.get_transaction_hex on a live node.
    const props = [
      ["url", "0568747470733a2f2f"],
      ["key", "00".repeat(35)],
      ["hbd_interest_rate", "e803"],
      ["account_creation_fee", "010000000000000003535445454d0000"],
    ];
    const txId = new Transaction({
      transaction: {
        ...baseTx,
        signatures: [],
        operations: [["witness_set_properties", { owner: "alice", props, extensions: [] }]],
      },
    }).digest().txId;
    expect(txId).toBe("de410eb4203f4db584eb85a2596b776c5c705798");
  });
});

describe("Transaction.broadcast", () => {
  const nodes = [...config.nodes];
  afterEach(() => {
    config.nodes = [...nodes];
    vi.restoreAllMocks();
  });

  it("sends the transaction on after a node times out, and takes its duplicate answer as success", async () => {
    config.nodes = ["https://slow.test", "https://fast.test"];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
      if (String(input).includes("slow")) {
        const err = new Error("The operation was aborted due to timeout") as Error & { name: string };
        err.name = "TimeoutError";
        throw err;
      }
      const { id } = JSON.parse(String(init.body));
      // The slow node took it after all, so the next one refuses a duplicate.
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32003, message: "Duplicate transaction check failed" } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    const expiration = new Date(Date.now() + 60_000).toISOString().slice(0, -5);
    const t = new Transaction({ transaction: { ...baseTx, expiration, signatures: [] } });
    t.sign(PrivateKey.fromSeed("broadcast-spec"));
    await expect(t.broadcast()).resolves.toMatchObject({ status: "unknown" });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("stops failing over near the transaction's expiration and reports the timeout", async () => {
    config.nodes = ["https://slow.test", "https://fast.test"];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    });
    // Expires before another full broadcast timeout plus the 5 s margin could finish.
    const expiration = new Date(Date.now() + config.broadcastTimeout).toISOString().slice(0, -5);
    const t = new Transaction({ transaction: { ...baseTx, expiration, signatures: [] } });
    t.sign(PrivateKey.fromSeed("broadcast-spec"));
    callRPC.mockResolvedValue({ status: "expired_reversible" });
    await expect(t.broadcast()).rejects.toMatchObject({ name: "TimeoutError" });
    callRPC.mockReset();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("getTransactionReference", () => {
  // head 110360300; block 110360297 has this id (first 4 bytes = its number).
  const head = 110360300;
  const headId = "0693f6ec" + "11".repeat(16);
  const refId = "0693f6e9" + "a1b2c3d4" + "22".repeat(12);
  const props = { head_block_number: head, head_block_id: headId, maximum_block_size: 65536 };
  const prefixOf = (id: string) => {
    const b = id.slice(8, 16).match(/../g)!.reverse().join("");
    return parseInt(b, 16);
  };
  const answer = (header: unknown) =>
    callRPC.mockImplementation(async (method: string, params: unknown[], timeout?: number, retry?: number) => {
      if (method === "condenser_api.get_dynamic_global_properties") return props;
      if (method === "condenser_api.get_block_header") {
        expect(params).toEqual([head - 2]);
        // A slow header answer only delays the broadcast, so its budget stays short.
        expect([timeout, retry]).toEqual([3000, 1]);
        if (header instanceof Error) throw header;
        return header;
      }
      throw new Error(`unexpected ${method}`);
    });
  afterEach(() => callRPC.mockReset());

  it("references the block three behind head, by the next block's `previous`", async () => {
    answer({ previous: refId });
    const ref = await getTransactionReference();
    expect(ref.ref_block_num).toBe((head - 3) & 0xffff);
    expect(ref.ref_block_prefix).toBe(prefixOf(refId));
    expect(ref.maximum_block_size).toBe(65536);
  });

  it.each([
    ["no header", null],
    ["a header without previous", {}],
    ["the id of another block", { previous: "0693f6e8" + "33".repeat(16) }],
    ["an id that is not 40 hex characters", { previous: refId.slice(0, 38) }],
    ["a node error", new Error("node down")],
  ])("falls back to the head block on %s", async (_label, header) => {
    answer(header);
    const ref = await getTransactionReference();
    expect(ref.ref_block_num).toBe(head & 0xffff);
    expect(ref.ref_block_prefix).toBe(prefixOf(headId));
  });

  it("is what a new Transaction is built on", async () => {
    answer({ previous: refId });
    const t = new Transaction();
    await t.addOperation("vote", { voter: "alice", author: "bob", permlink: "a-post", weight: 10000 });
    expect(t.transaction?.ref_block_num).toBe((head - 3) & 0xffff);
    expect(t.transaction?.ref_block_prefix).toBe(prefixOf(refId));
    expect(t.maximumBlockSize).toBe(65536);
  });
});
