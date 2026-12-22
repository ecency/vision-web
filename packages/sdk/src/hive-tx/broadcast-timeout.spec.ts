import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, PrivateKey, Transaction } from "./index";
import { broadcastOperationsWithKeys } from "../modules/core/hive-tx";

// A node that times out on a broadcast may still have the transaction. Reporting that as a plain
// failure makes the user send it, and pay, a second time.

const key = PrivateKey.fromSeed("timeout spec");
const transfer = [["transfer", { from: "alice", to: "bob", amount: "1.000 HIVE", memo: "" }]] as any;
const nodes = [...config.nodes];
let status: (lookup: number) => string;
let lookups: number;
let broadcasts: string[];
let answerBroadcast: (node: string) => unknown;

const timeout = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

beforeEach(() => {
  vi.useFakeTimers();
  config.nodes = ["https://one.test"];
  lookups = 0;
  broadcasts = [];
  answerBroadcast = () => {
    throw timeout();
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
    const { id, method } = JSON.parse(String(init.body));
    let result: unknown;
    if (method.includes("broadcast_transaction")) {
      broadcasts.push(String(input));
      const answer: any = answerBroadcast(String(input));
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...answer }), { status: 200 });
    }
    if (method.includes("find_transaction")) result = { status: status(++lookups) };
    else
      result = {
        head_block_number: 100,
        head_block_id: "0000006400000001000000000000000000000000",
        time: new Date().toISOString().slice(0, -5),
        maximum_block_size: 65536
      };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200 });
  });
});

afterEach(() => {
  config.nodes = [...nodes];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Settles the promise while the fake clock runs. */
async function run<T>(promise: Promise<T>) {
  const settled = promise.then((value) => ({ value }), (error: Error) => ({ error }));
  await vi.advanceTimersByTimeAsync(120_000);
  return (await settled) as { value?: T; error?: Error };
}

describe("a broadcast that timed out", () => {
  it("is accepted when the chain has it", async () => {
    status = (n) => (n < 3 ? "within_mempool" : "within_reversible_block");
    const { value, error } = await run(broadcastOperationsWithKeys(transfer, [key]));
    expect(error).toBeUndefined();
    expect(value?.id).toMatch(/^[0-9a-f]{40}$/);
    expect(broadcasts).toHaveLength(1);
  });

  it("asks the next node, whose duplicate answer means it went through", async () => {
    status = () => "unknown";
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw timeout();
      return { error: { code: -32003, message: "Duplicate transaction check failed" } };
    };
    const { value } = await run(broadcastOperationsWithKeys(transfer, [key]));
    expect(value?.id).toMatch(/^[0-9a-f]{40}$/);
    expect(lookups).toBe(0);
  });

  it.each([
    [-32603, "Internal error"],
    [-32003, "Assert Exception:now < trx.expiration: "]
  ])("is looked up when the next node's error says nothing about it: %s %s", async (code, message) => {
    status = () => "within_reversible_block";
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw timeout();
      return { error: { code, message } };
    };
    const { value } = await run(broadcastOperationsWithKeys(transfer, [key]));
    expect(value?.id).toMatch(/^[0-9a-f]{40}$/);
    expect(lookups).toBe(1);
  });

  it("fails at once when the chain itself refuses it on the next node", async () => {
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw timeout();
      return { error: { code: -32003, message: "missing required active authority" } };
    };
    const { error } = await run(broadcastOperationsWithKeys(transfer, [key]));
    expect(error?.message).toMatch(/active authority/);
    expect(lookups).toBe(0);
  });

  it("fails once the transaction has expired", async () => {
    status = () => "expired_reversible";
    const { error } = await run(broadcastOperationsWithKeys(transfer, [key]));
    expect(error?.message).toMatch(/timed out and expired/i);
  });

  it("does not call it failed when the chain cannot say, and asks to check the history", async () => {
    status = () => "unknown";
    const started = Date.now();
    const settled = broadcastOperationsWithKeys(transfer, [key]).catch((e) => ({ e, at: Date.now() - started }));
    await vi.advanceTimersByTimeAsync(120_000);
    const { e, at } = (await settled) as unknown as { e: Error; at: number };
    expect(e.message).toMatch(/check your history/i);
    // Not before it can no longer be included.
    expect(at).toBeGreaterThanOrEqual(60_000);
  });

  it("is looked up for the default broadcast as well", async () => {
    status = () => "within_irreversible_block";
    const tx = new Transaction();
    await tx.addOperation("transfer" as any, transfer[0][1]);
    tx.sign(key);
    const { value } = await run(tx.broadcast());
    expect(value).toMatchObject({ status: "unknown" });
    expect(lookups).toBe(1);
  });
});
