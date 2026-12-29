import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, PrivateKey, Transaction } from "./index";

// A wallet may sign the serialization that writes an asset by its number. The chain then knows the
// transaction by the id of that one, and answers "unknown" for the other.

/** As it is on the chain, in block 112920058. */
const ID = "390b80894de429158b7a8596ab2d7c5c2337761a";
const signedElsewhere = () => ({
  ref_block_num: 1529,
  ref_block_prefix: 1474132145,
  expiration: "2026-12-28T13:30:04",
  operations: [
    [
      "transfer",
      {
        from: "liketu",
        to: "nurul-uli",
        amount: "0.001 HIVE",
        memo: "@milagritos invited you to try Liketu \u2014 https://liketu.net"
      }
    ]
  ] as any,
  extensions: [],
  signatures: [
    "205b9fdef3a09650ec354883908d50f6f42e6a0c1eb8d373c9b726949916ebf81610e9696457ef82c779dbe1f000beafbbb3dea85d4a8163120a8786ed7c45466b"
  ]
});

const nodes = [...config.nodes];
let asked: string[];
let otherAnswer: string;
let knownAnswer: string;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-28T13:29:10Z"));
  config.nodes = ["https://one.test"];
  asked = [];
  otherAnswer = "unknown";
  knownAnswer = "within_reversible_block";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_: any, init: any) => {
    const { id, method, params } = JSON.parse(String(init.body));
    if (method.includes("broadcast_transaction")) {
      throw Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
    }
    asked.push(params.transaction_id);
    const status = params.transaction_id === ID ? knownAnswer : otherAnswer;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result: { status } }));
  });
});

afterEach(() => {
  config.nodes = [...nodes];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a transaction that a wallet signed", () => {
  it("is found by the id it has on the chain, which is its id from then on", async () => {
    const tx = new Transaction({ transaction: signedElsewhere() });
    expect(tx.digest().txId).not.toBe(ID);
    await expect(tx.checkStatus()).resolves.toEqual({ status: "within_reversible_block" });
    expect(tx.digest().txId).toBe(ID);
    asked = [];
    await tx.checkStatus();
    expect(asked).toEqual([ID]);
  });

  it("went through when only the answer to its broadcast was lost, also when it has expired by now", async () => {
    otherAnswer = "expired_irreversible";
    const sent = new Transaction({ transaction: signedElsewhere() }).broadcast();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(sent).resolves.toEqual({ tx_id: ID, status: "unknown" });
  });

  it("keeps the answer when the chain has it by neither", async () => {
    otherAnswer = knownAnswer = "expired_irreversible";
    const tx = new Transaction({ transaction: signedElsewhere() });
    const { txId } = tx.digest();
    await expect(tx.checkStatus()).resolves.toEqual({ status: "expired_irreversible" });
    expect(tx.digest().txId).toBe(txId);
  });

  it("has not expired as long as one answer leaves it open", async () => {
    otherAnswer = "expired_reversible";
    knownAnswer = "unknown";
    const tx = new Transaction({ transaction: signedElsewhere() });
    await expect(tx.checkStatus()).resolves.toEqual({ status: "unknown" });
  });

  it("can hold a recurrent transfer with a pair id, in both ways to write it", () => {
    const id = (extension: unknown) => {
      const body = { from: "a", to: "b", amount: "0.001 HIVE", memo: "", recurrence: 24, executions: 2, extensions: [extension] };
      return new Transaction({ transaction: { ...signedElsewhere(), operations: [["recurrent_transfer", body]] as any } }).digest().txId;
    };
    expect(id([1, { pair_id: 7 }])).toBe(id({ type: 1, value: { pair_id: 7 } }));
  });

  it("is asked for once when it holds no asset, or was signed here", async () => {
    const vote = { ...signedElsewhere(), operations: [["vote", { voter: "a", author: "b", permlink: "c", weight: 1 }]] as any };
    await new Transaction({ transaction: vote }).checkStatus();
    expect(asked).toHaveLength(1);

    const own = new Transaction({ transaction: { ...signedElsewhere(), signatures: [] } });
    own.sign(PrivateKey.fromSeed("own"));
    await own.checkStatus();
    expect(asked).toHaveLength(2);
  });
});
