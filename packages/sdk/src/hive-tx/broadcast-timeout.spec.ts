import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callRPCBroadcast, config, PrivateKey, Transaction } from "./index";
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
      const { httpStatus = 200, ...answer }: any = answerBroadcast(String(input));
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...answer }), { status: httpStatus });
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
    [-32003, "Assert Exception:now < trx.expiration: "],
    [-32003, "Unable to acquire READ lock"],
    [-32003, "Assert Exception:_db.head_block_num(): transaction tapos exception"],
    [-32003, "Assert Exception:api_itr != data._registered_apis.end(): Could not find API network_broadcast_api"]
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

describe("a broadcast whose connection broke", () => {
  const lost = (message = "Failed to fetch") => new TypeError(message);
  const send = () => broadcastOperationsWithKeys(transfer, [key]);

  it.each([
    ["Chromium", "Failed to fetch"],
    ["Firefox", "NetworkError when attempting to fetch resource."],
    ["Safari", "Load failed"],
    ["React Native", "Network request failed"],
    ["Chromium, in the middle of the answer", "network error"],
    ["Safari, in the middle of the answer", "The network connection was lost."],
  ])("is not called failed, and says to check the history: %s", async (_browser, message) => {
    status = () => "unknown";
    answerBroadcast = () => {
      throw lost(message);
    };
    const started = Date.now();
    const settled = send().catch((e) => ({ e, at: Date.now() - started }));
    await vi.advanceTimersByTimeAsync(120_000);
    const { e, at } = (await settled) as unknown as { e: Error; at: number };
    expect(e.message).toBe("The connection was lost. Check your history before you send it again.");
    // Asked for a while in case it comes back, but nobody waits out a minute without a connection.
    expect(lookups).toBeGreaterThan(2);
    expect(at).toBeLessThan(20_000);
  });

  it("is accepted when the chain has it", async () => {
    status = (n) => (n < 3 ? "within_mempool" : "within_reversible_block");
    answerBroadcast = () => {
      throw lost();
    };
    expect((await run(send())).value?.id).toMatch(/^[0-9a-f]{40}$/);
  });

  // The server in front of a node gave up on it, or lost it: the node may have the transaction.
  it.each([
    [504, "is busy", () => ({ error: { code: -32003, message: "Unable to acquire READ lock" } })],
    [503, "is busy", () => ({ error: { code: -32003, message: "Unable to acquire database lock" } })],
    [504, "is as slow", () => ({ httpStatus: 504 })],
  ])("is looked up after an answer %s when the next node %s", async (httpStatus, _name, second) => {
    status = () => "within_reversible_block";
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => (broadcasts.length === 1 ? { httpStatus } : second());
    expect((await run(send())).value?.id).toMatch(/^[0-9a-f]{40}$/);
    expect(lookups).toBe(1);
  });

  it("fails at once on a device that was offline before", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    answerBroadcast = () => {
      throw lost();
    };
    await expect(send()).rejects.toThrow("Failed to fetch");
    expect(lookups).toBe(0);
    vi.unstubAllGlobals();
  });

  it("fails at once when no node was reached", async () => {
    answerBroadcast = () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    };
    await expect(send()).rejects.toThrow("fetch failed");
    expect(lookups).toBe(0);
  });

  // The first node may have it, whatever the second one is good for.
  it.each([
    ["is out of order", () => ({ error: { code: -32603, message: "Internal error" } })],
    ["answers with a page", () => { throw new SyntaxError("Unexpected token <"); }],
    ["is busy", () => ({ error: { code: -32003, message: "Unable to acquire WRITE lock" } })],
  ])("is looked up when the next node %s", async (_name, second) => {
    status = () => "within_reversible_block";
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw lost();
      return second();
    };
    expect((await run(send())).value?.id).toMatch(/^[0-9a-f]{40}$/);
    expect(lookups).toBe(1);
  });

  // A node that took it slowly can still answer: that is waited out, as after any timeout.
  it.each([
    ["the last node timed out", ["https://one.test", "https://two.test"]],
    ["a node after that is out of order", ["https://one.test", "https://two.test", "https://three.test"]],
  ])("is waited out when another node timed out: %s", async (_name, list) => {
    status = () => "unknown";
    config.nodes = list;
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw lost();
      if (broadcasts.length === 2) throw timeout();
      return { error: { code: -32603, message: "Internal error" } };
    };
    const started = Date.now();
    const settled = send().catch((e) => ({ e, at: Date.now() - started }));
    await vi.advanceTimersByTimeAsync(120_000);
    const { e, at } = (await settled) as unknown as { e: Error; at: number };
    expect(e.message).toMatch(/^Broadcast timed out/);
    expect(at).toBeGreaterThanOrEqual(60_000);
  });

  it("reports the timeout to a caller that does not fail over on one", async () => {
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      throw broadcasts.length === 1 ? lost() : timeout();
    };
    await expect(callRPCBroadcast("condenser_api.broadcast_transaction", [{}])).rejects.toThrow("signal timed out");
  });

  it("fails at once when the chain refuses it on the next node", async () => {
    config.nodes = ["https://one.test", "https://two.test"];
    answerBroadcast = () => {
      if (broadcasts.length === 1) throw lost();
      return { error: { code: -32003, message: "missing required active authority" } };
    };
    await expect(send()).rejects.toThrow(/active authority/);
    expect(lookups).toBe(0);
  });
});
