import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, PrivateKey } from "./index";
import { rpcHealthTracker } from "./helpers/call";
import { observeChainTime } from "./helpers/chain-clock";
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
let sent: { expiration: string; at: number; to: string }[];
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
      sent.push({ expiration: params[0].expiration, at: chainTime(), to: String(url) });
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
  // Nothing is known of the clock yet, as after a page load.
  observeChainTime("2020-01-01T00:00:00");
  observeChainTime(new Date().toISOString().slice(0, 19));
};
/** Asking another node takes a moment. */
const send = async () => {
  const sending = broadcastOperationsWithKeys(vote, [key]);
  await vi.advanceTimersByTimeAsync(2000);
  return sending;
};
const lifetime = (n = 0) => Date.parse(sent[n].expiration + "Z") - sent[n].at;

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

  it.each([
    ["40 minutes fast", -40 * MINUTE],
    ["a minute and a half slow", 1.5 * MINUTE],
    ["40 minutes slow", 40 * MINUTE]
  ])("lives for a minute also when the next node lags behind and the clock is %s", async (_, chainIsAhead) => {
    device(chainIsAhead);
    await send();
    lag = 2 * MINUTE;
    await send();
    expect(sent).toHaveLength(2);
    expect(lifetime(1)).toBeGreaterThan(50_000);
    expect(lifetime(1)).toBeLessThanOrEqual(MINUTE);
  });

  it.each([
    ["a minute and a half", 1.5 * MINUTE],
    ["25 minutes", 25 * MINUTE],
    ["a day", 24 * 60 * MINUTE],
    ["25 minutes the other way", -25 * MINUTE],
    ["40 minutes the other way", -40 * MINUTE]
  ])("goes by the clock of the device again when that was put right by %s", async (_, chainIsAhead) => {
    device(chainIsAhead);
    await send();
    ahead = 0;
    vi.setSystemTime(NOW + MINUTE);
    await send();
    expect(lifetime(1)).toBeGreaterThan(50_000);
    expect(lifetime(1)).toBeLessThanOrEqual(MINUTE);
  });

  const four = (name: string) => ["one", "two", "three", "four"].map((n) => `https://${n}.${name}.test`);

  it.each([
    ["right", 0],
    ["fast", -120 * MINUTE],
    ["slow", 40 * MINUTE]
  ])("asks all nodes when some have stopped and the clock is %s, and leaves those out", async (name, chainIsAhead) => {
    config.nodes = four(`stopped-${name}`);
    for (const node of config.nodes.slice(0, 2)) stuck[node] = 90 * MINUTE;
    device(chainIsAhead);
    await send();
    expect(lifetime()).toBeGreaterThan(50_000);
    expect(lifetime()).toBeLessThanOrEqual(MINUTE);
    const isUsed = config.nodes.map((node) => rpcHealthTracker.isNodeHealthy(node, "condenser_api"));
    expect(isUsed).toEqual([false, false, true, true]);
    expect(config.nodes.slice(2)).toContain(sent[0].to);
  });

  it.each([5, 40])("does not take the time from a node that lags behind when the clock is %s minutes slow", async (minutes) => {
    config.nodes = four(`lags-${minutes}`);
    stuck[config.nodes[0]] = 2 * MINUTE;
    device(minutes * MINUTE);
    await send();
    expect(lifetime()).toBeGreaterThan(50_000);
    expect(lifetime()).toBeLessThanOrEqual(MINUTE);
  });

  it("does not wait long for a node that hangs when it asks all", async () => {
    config.nodes = four("hangs");
    device(5 * MINUTE);
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((url, init) =>
      String(url) === config.nodes[3]
        ? new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
        : answer(url, init)
    );
    const sending = broadcastOperationsWithKeys(vote, [key]);
    await vi.advanceTimersByTimeAsync(3500);
    expect(sent).toHaveLength(1);
    await sending;
  });

  it("asks another node when the first one answers with nothing", async () => {
    config.nodes = four("null");
    device(0);
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((url, init) =>
      String(url) === config.nodes[0] && String(init?.body).includes("global_properties")
        ? Promise.resolve(new Response(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(String(init?.body)).id, result: null })))
        : answer(url, init)
    );
    await send();
    expect(lifetime()).toBeGreaterThan(50_000);
  });

  it("passes over a node that answers with nothing when another one has stopped", async () => {
    config.nodes = ["one", "two", "three"].map((name) => `https://${name}.empty.test`);
    stuck[config.nodes[0]] = 45 * MINUTE;
    device(0);
    const answer = vi.mocked(globalThis.fetch).getMockImplementation()!;
    vi.mocked(globalThis.fetch).mockImplementation((url, init) =>
      String(url) === config.nodes[1] && String(init?.body).includes("global_properties")
        ? Promise.resolve(new Response(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(String(init?.body)).id, result: null })))
        : answer(url, init)
    );
    await send();
    expect(lifetime()).toBeGreaterThan(50_000);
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
