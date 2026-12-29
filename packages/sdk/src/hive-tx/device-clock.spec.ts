import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, PrivateKey } from "./index";
import { broadcastOperationsWithKeys } from "../modules/core/hive-tx";

// Whether a transaction has expired is decided by the clock of the chain, not of the device.

const NOW = Date.parse("2026-12-29T12:00:00Z");
const MINUTE = 60_000;
const key = PrivateKey.fromSeed("clock spec");
const vote = [["vote", { voter: "alice", author: "bob", permlink: "p", weight: 10000 }]] as any;
const nodes = [...config.nodes];

/** The chain's clock runs with the fake one, `ahead` of the device. */
let ahead: number;
let lag: number;
/** how long ago a node stopped, by its address */
let stuck: Record<string, number>;
let sent: { expiration: string; at: number }[];
let answerBroadcast: () => unknown;
const chainTime = () => Date.now() + ahead;

beforeEach(() => {
  vi.useFakeTimers();
  config.nodes = ["https://one.test", "https://two.test"];
  sent = [];
  lag = 0;
  stuck = {};
  answerBroadcast = () => ({ result: { id: "tx", block_num: 1, trx_num: 0, expired: false } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url: any, init: any) => {
    const { id, method, params } = JSON.parse(String(init.body));
    const reply = (answer: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id, ...(answer as object) }));
    if (method.includes("broadcast_transaction")) {
      sent.push({ expiration: params[0].expiration, at: chainTime() });
      return reply(answerBroadcast());
    }
    if (method.includes("find_transaction")) {
      const isOver = chainTime() > Date.parse(params.expiration + "Z");
      return reply({ result: { status: isOver ? "expired_reversible" : "unknown" } });
    }
    return reply({
      result: {
        head_block_number: 100,
        head_block_id: "0000006400000001000000000000000000000000",
        time: new Date(chainTime() - (stuck[String(url)] ?? lag)).toISOString().slice(0, 19),
        maximum_block_size: 65536
      }
    });
  });
});

afterEach(() => {
  config.nodes = [...nodes];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const device = (chainIsAhead: number) => {
  ahead = chainIsAhead;
  vi.setSystemTime(NOW - chainIsAhead);
};
/** Asking another node takes a moment. */
const send = async () => {
  const sending = broadcastOperationsWithKeys(vote, [key]);
  await vi.advanceTimersByTimeAsync(2000);
  return sending;
};
const lifetime = () => Date.parse(sent[0].expiration + "Z") - sent[0].at;

describe("a transaction signed on a device with a wrong clock", () => {
  it.each([
    ["a minute and a half slow", 1.5 * MINUTE],
    ["a day slow", 24 * 60 * MINUTE],
    ["two hours fast", -120 * MINUTE],
    ["right", 0]
  ])("lives for a minute when the clock is %s", async (_, chainIsAhead) => {
    device(chainIsAhead);
    await send();
    expect(lifetime()).toBeGreaterThan(55_000);
    expect(lifetime()).toBeLessThanOrEqual(MINUTE);
  });

  it("keeps the clock of the device when a node only lags behind", async () => {
    device(0);
    lag = 5 * MINUTE;
    await send();
    expect(lifetime()).toBeGreaterThan(55_000);
  });

  it("keeps the clock of the device when one node has stopped", async () => {
    device(0);
    for (const node of config.nodes) stuck[node] = 0;
    // Whichever is asked first.
    const first: string[] = [];
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((url, init) => {
      if (!first.length) stuck[String(first[0] = String(url))] = 45 * MINUTE;
      return answer(url, init);
    });
    await send();
    expect(lifetime()).toBeGreaterThan(55_000);
    expect(lifetime()).toBeLessThanOrEqual(MINUTE);
  });

  it("is not sent to another node when it may have expired meanwhile", async () => {
    device(1.5 * MINUTE);
    // The first node is slow to time out.
    answerBroadcast = () => {
      vi.setSystemTime(Date.now() + 50_000);
      throw Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
    };
    const settled = broadcastOperationsWithKeys(vote, [key]).then(() => "sent", (e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(await settled).toBe("The transaction timed out and expired. It did not go through.");
    expect(sent).toHaveLength(1);
  });
});
