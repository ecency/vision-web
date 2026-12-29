import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { callRPCBroadcast, callRPC, callREST, RPCError, NodeHealthTracker, rpcHealthTracker, __METHOD_FALLBACK__ } from "./call";
import { getPost, bridgeV2Call } from "../../modules/bridge/requests";
import { callRPCWithFallback } from "./call";
import { config, setUserAgent } from "../config";

const ORIGINAL_NODES = [...config.nodes];
const ORIGINAL_TIMEOUT = config.broadcastTimeout;

beforeEach(() => {
  config.nodes = [
    "https://node-a.test",
    "https://node-b.test",
    "https://node-c.test",
  ];
  // Short timeout so the test is fast if something deadlocks.
  config.broadcastTimeout = 500;
});

afterEach(() => {
  config.nodes = ORIGINAL_NODES;
  config.broadcastTimeout = ORIGINAL_TIMEOUT;
  vi.restoreAllMocks();
});

function jsonOk(id: number, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function jsonRpcError(id: number, code: number, message: string): Response {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function readJsonRpcId(init?: RequestInit | any): number {
  if (!init?.body) return 0;
  try {
    const parsed = JSON.parse(String(init.body));
    return typeof parsed?.id === "number" ? parsed.id : 0;
  } catch {
    return 0;
  }
}

describe("callRPCBroadcast — browser-style failover", () => {
  function spyFetch(
    steps: Array<"network-error" | "html-530" | "html-502" | "text-413" | "json-403" | "rpc-error-400" | "rpc-error" | "ok">
  ) {
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
      const id = readJsonRpcId(init);
      const step = steps.shift() ?? "ok";
      switch (step) {
        case "network-error":
          // Mimics browser fetch's TypeError when CORS blocks or DNS/TLS fails.
          throw new TypeError("Failed to fetch");
        case "html-530":
          return new Response("<html>cf 530 origin unreachable</html>", {
            status: 530,
            headers: { "Content-Type": "text/html" },
          });
        case "html-502":
          // CF tunnel error 1033 typically surfaces as a 502 or 530 with an
          // HTML interstitial body (no JSON-RPC envelope).
          return new Response("<html>error 1033 cloudflare tunnel</html>", {
            status: 502,
            headers: { "Content-Type": "text/html" },
          });
        case "text-413":
          return new Response("JSON payload is larger than allowed", {
            status: 413,
            headers: { "Content-Type": "text/plain" },
          });
        case "json-403":
          return new Response(JSON.stringify({ error: "forbidden" }), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          });
        case "rpc-error-400":
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: "Missing Posting Authority for alice" } }),
            { status: 400, headers: { "Content-Type": "application/json" } }
          );
        case "rpc-error":
          return jsonRpcError(id, -32602, "Missing Posting Authority for alice");
        case "ok":
        default:
          return jsonOk(id, { id: "deadbeef", block_num: 1, trx_num: 0, expired: false });
      }
    });
  }

  it("fails over from a browser TypeError to the next node", async () => {
    const fetchSpy = spyFetch(["network-error", "ok"]);
    const res = await callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}]);
    expect((res as any).id).toBe("deadbeef");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]![0])).toContain("node-a.test");
    expect(String(fetchSpy.mock.calls[1]![0])).toContain("node-b.test");
  });

  it("fails over from a Cloudflare HTML 530 to the next node", async () => {
    const fetchSpy = spyFetch(["html-530", "ok"]);
    const res = await callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}]);
    expect((res as any).block_num).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("fails over from a Cloudflare HTML 502 (tunnel 1033) to the next node", async () => {
    const fetchSpy = spyFetch(["html-502", "ok"]);
    const res = await callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}]);
    expect((res as any).block_num).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("fails over from a proxy's JSON 4xx that is not a JSON-RPC reply", async () => {
    const fetchSpy = spyFetch(["json-403", "ok"]);
    const res = await callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}]);
    expect((res as any).block_num).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("counts a proxy 4xx against the node as a whole, not as a per-API cooldown", async () => {
    const recordFailure = vi.spyOn(NodeHealthTracker.prototype, "recordFailure");
    spyFetch(["text-413", "ok"]);
    await callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}]);
    // One failure, recorded without an api (node-wide), for whichever node refused.
    expect(recordFailure.mock.calls).toEqual([[expect.stringMatching(/^https:\/\/node-[abc]\.test$/)]]);
  });

  it("treats a JSON-RPC error sent with a 4xx status as the chain's verdict", async () => {
    const fetchSpy = spyFetch(["rpc-error-400", "ok"]);
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}])
    ).rejects.toBeInstanceOf(RPCError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("tries each node once and reports the status when every node answers text 413", async () => {
    const fetchSpy = spyFetch(["text-413", "text-413", "text-413", "ok"]);
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}])
    ).rejects.toThrow(/HTTP 413/);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("does NOT fail over on a blockchain RPCError (real rejection)", async () => {
    const fetchSpy = spyFetch(["rpc-error", "ok"]);
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}])
    ).rejects.toBeInstanceOf(RPCError);
    // The second node must never see this tx.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("traverses all nodes once when every node fails with network errors", async () => {
    const fetchSpy = spyFetch(["network-error", "network-error", "network-error"]);
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}])
    ).rejects.toBeTruthy();
    // Tried each node exactly once — no wrap-around for broadcasts.
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  // First call fails with `firstError`, every later one succeeds.
  const failFirstThenOk = (firstError: () => Error) => {
    let first = true;
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
      if (first) {
        first = false;
        throw firstError();
      }
      return jsonOk(readJsonRpcId(init), {});
    });
  };
  const named = (name: string, message: string) => () => Object.assign(new Error(message), { name });
  const until = (ms: number) => ({ failoverOnTimeoutUntil: Date.now() + ms });

  it("fails over on a timeout while the caller's failover window is open", async () => {
    for (const shape of [named("TimeoutError", "aborted due to timeout"), named("AbortError", "The operation was aborted")]) {
      const fetchSpy = failFirstThenOk(shape);
      await expect(
        callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(60_000))
      ).resolves.toEqual({});
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      fetchSpy.mockRestore();
    }
  });

  it("does not fail over on a timeout once the window has closed, or without one", async () => {
    let fetchSpy = failFirstThenOk(named("TimeoutError", "aborted due to timeout"));
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(-1))
    ).rejects.toThrow(/timeout/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();

    fetchSpy = failFirstThenOk(named("TimeoutError", "aborted due to timeout"));
    await expect(callRPCBroadcast("condenser_api.broadcast_transaction", [{}])).rejects.toThrow(/timeout/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("after a timeout, stops at the window's end and reports the timeout, not a later node's error", async () => {
    const timeout = named("TimeoutError", "aborted due to timeout");
    let calls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw timeout();
      // A slow 504 that outlives the failover window.
      await new Promise((resolve) => setTimeout(resolve, 60));
      return new Response("<html>504</html>", { status: 504, headers: { "Content-Type": "text/html" } });
    });
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(30))
    ).rejects.toThrow(/timeout/i);
    // Node A timed out, node B answered 504 after the window closed, node C was never tried.
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("reports the timeout when every node after it failed too", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw named("TimeoutError", "aborted due to timeout")();
      return new Response("<html>502</html>", { status: 502, headers: { "Content-Type": "text/html" } });
    });
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(60_000))
    ).rejects.toThrow(/timeout/i);
  });

  it("reports the timeout when a later node fails in a way that cannot be retried", async () => {
    let calls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1;
      throw (calls === 1 ? named("TimeoutError", "aborted due to timeout") : named("Error", "weird"))();
    });
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(60_000))
    ).rejects.toThrow(/timeout/i);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("stops at once when the caller aborts, even inside the window", async () => {
    const controller = new AbortController();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      controller.abort();
      throw named("AbortError", "The operation was aborted")();
    });
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, controller.signal, until(60_000))
    ).rejects.toThrow(/aborted/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("still throws other ambiguous errors at once inside the window", async () => {
    const fetchSpy = failFirstThenOk(named("Error", "weird"));
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction", [{}], undefined, undefined, until(60_000))
    ).rejects.toThrow("weird");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  // Timeouts are the genuinely ambiguous case: the node may have received the
  // tx and started processing it. Failing over a timed-out broadcast risks a
  // second node accepting the dup and surfacing an RPCError that masks the
  // original success. So by default timeouts do NOT fail over; only a caller
  // that takes the duplicate answer as success opts in (Transaction.broadcast).
  it("does NOT fail over on an AbortError/TimeoutError (broadcast may have been processed)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const err = new Error("The operation was aborted") as Error & { name: string };
      err.name = "AbortError";
      throw err;
    });
    await expect(
      callRPCBroadcast("condenser_api.broadcast_transaction_synchronous", [{}])
    ).rejects.toThrow(/aborted/i);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("server-side User-Agent identity", () => {
  // Vitest runs the package specs under Node, so isNodeRuntime is true here and
  // the configured User-Agent must be attached to every outgoing request.
  const ORIGINAL_REST = [...config.restNodes];
  const ORIGINAL_UA = config.userAgent;

  afterEach(() => {
    config.restNodes = ORIGINAL_REST;
    config.userAgent = ORIGINAL_UA;
  });

  function headersOf(init: any): Record<string, string> {
    return (init?.headers ?? {}) as Record<string, string>;
  }

  it("attaches the configured User-Agent on JSON-RPC (callRPC) requests", async () => {
    config.userAgent = "ecency-sdk-test/1.2.3";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input: any, init: any) =>
        jsonOk(readJsonRpcId(init), { ok: true })
      );
    await callRPC("condenser_api.get_dynamic_global_properties", []);
    const headers = headersOf(fetchSpy.mock.calls[0]![1]);
    expect(headers["User-Agent"]).toBe("ecency-sdk-test/1.2.3");
    // The JSON-RPC content type must survive the header merge.
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("attaches the configured User-Agent on REST (callREST) requests", async () => {
    config.restNodes = ["https://rest-a.test"];
    config.userAgent = "ecency-sdk-test/9.9.9";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
    );
    await callREST("status", "/status");
    expect(headersOf(fetchSpy.mock.calls[0]![1])["User-Agent"]).toBe("ecency-sdk-test/9.9.9");
  });

  it("asks the next node when one answers 200 with something that is not JSON", async () => {
    config.restNodes = ["https://rest-page.test", "https://rest-json.test"];
    const asked: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any) => {
      asked.push(new URL(String(input)).hostname);
      return new Response(
        asked.at(-1) === "rest-page.test" ? "<html>maintenance</html>" : JSON.stringify({ ok: true })
      );
    });
    await expect(callREST("status", "/status")).resolves.toEqual({ ok: true });
    expect(asked).toEqual(["rest-page.test", "rest-json.test"]);
  });

  it("setUserAgent trims input and ignores blank/invalid values", () => {
    setUserAgent("  custom-ua/1.0  ");
    expect(config.userAgent).toBe("custom-ua/1.0");
    setUserAgent("   ");
    expect(config.userAgent).toBe("custom-ua/1.0"); // unchanged by blank input
    // CRLF / control characters are rejected (header-injection guard) so the
    // previous valid value is kept rather than storing a header that would make
    // every subsequent fetch throw.
    setUserAgent("evil/1.0\r\nX-Injected: 1");
    expect(config.userAgent).toBe("custom-ua/1.0");
    // Non-string input from plain-JS callers is ignored, not thrown on.
    setUserAgent(undefined as unknown as string);
    expect(config.userAgent).toBe("custom-ua/1.0");
  });
});

describe("NodeHealthTracker — 429 rate-limit backoff", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("honors an explicit Retry-After (ms) exactly", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    t.recordRateLimit("https://n.test", 5_000);
    vi.setSystemTime(4_999);
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(5_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("uses the base 10s cooldown for a first header-less 429", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    t.recordRateLimit("https://n.test");
    vi.setSystemTime(9_999);
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(10_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("escalates on consecutive header-less 429s so the cooldown outlasts the 30s failure gate", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    t.recordRateLimit("https://n.test"); // streak 0 → +10s
    t.recordRateLimit("https://n.test"); // streak 1 → +20s
    t.recordRateLimit("https://n.test"); // streak 2 → +40s (until 40_000)
    // consecutiveFailures=3 → failure gate parks it only until 30_000; the escalated
    // 40s rate-limit window must keep it parked past that.
    vi.setSystemTime(30_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(40_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("caps the escalated cooldown at 60s (not unbounded doubling)", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    // streak 0..5 would be 10,20,40,80,160,320s; all capped at 60s.
    for (let i = 0; i < 6; i++) t.recordRateLimit("https://n.test");
    vi.setSystemTime(59_999);
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(60_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("resets the escalation streak on success without erasing an active window", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    t.recordRateLimit("https://n.test"); // streak 0 → +10s
    t.recordRateLimit("https://n.test"); // streak 1 → +20s, until 20_000
    // A success must NOT lift the active window — a concurrent success from an
    // in-flight request could otherwise un-bench a just-throttled node. It stays parked.
    t.recordSuccess("https://n.test");
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(20_001); // window expires on its own
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
    // But the streak WAS reset, so the next header-less 429 starts at base 10s, not 40s.
    t.recordRateLimit("https://n.test"); // at 20_001 → +10s → until 30_001
    vi.setSystemTime(30_002);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("does not let explicit-Retry-After 429s inflate the header-less escalation", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    // A 429 WITH Retry-After is honored exactly and must NOT advance the streak.
    t.recordRateLimit("https://n.test", 5_000);
    // So the next header-less 429 starts at base 10s, not the escalated 20s.
    t.recordRateLimit("https://n.test"); // until 10_000 if base; until 20_000 if wrongly escalated
    vi.setSystemTime(9_999);
    expect(t.isNodeHealthy("https://n.test")).toBe(false);
    vi.setSystemTime(10_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });

  it("a header-less 429 never shortens a longer explicit Retry-After window already set", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    t.recordRateLimit("https://n.test", 3_600_000); // explicit 1h window
    vi.setSystemTime(1_000);
    // A last-resort retry gets a header-less 429 (base 10s). It must NOT truncate the 1h.
    t.recordRateLimit("https://n.test");
    vi.setSystemTime(60_000);
    expect(t.isNodeHealthy("https://n.test")).toBe(false); // still parked by the 1h window
  });

  it("expires the escalation streak after a long quiet gap", () => {
    vi.setSystemTime(0);
    const t = new NodeHealthTracker();
    // One 429 → streak 1 (a 2nd, prompt 429 would be escalated to 20s). Two total
    // keeps consecutiveFailures at 2 so the separate 30s failure gate stays out of it.
    t.recordRateLimit("https://n.test");
    // No 429 for > RATE_LIMIT_STREAK_RESET_MS (120s) → the streak expires.
    vi.setSystemTime(200_000);
    t.recordRateLimit("https://n.test"); // streak expired → base 10s → until 210_000 (not 20s)
    vi.setSystemTime(210_001);
    expect(t.isNodeHealthy("https://n.test")).toBe(true);
  });
});

// ── Per-node method fallback (bridge v2 reads, issue #2056) ─────────────────
//
// Nodes that have not upgraded hivemind answer a v2 method with HTTP 200 and a
// JSON-RPC assert (-32602, "unknown method: bridge_apiget_post_v2"). That is a
// capability answer about ONE node, not a node fault: the same node is asked
// the v1 method at once, remembered as lacking v2 for a TTL, and its health is
// left exactly as it was.
describe("per-node method fallback (bridge v2 -> v1)", () => {
  function unknownMethod(id: number, method: string): Response {
    const name = method.replace(".", "_api");
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: {
          code: -32602,
          message: `Assert Exception:unknown method: ${name}`,
          data: { code: 10, name: "assert_exception", message: "Assert Exception", extension: { assertion_expression: `unknown method: ${name}` } }
        }
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  const V1_POST = {
    author: "alice",
    permlink: "p",
    category: "hive",
    stats: { flag_weight: 0, gray: false, hide: false, total_votes: 2 },
    active_votes: [
      { voter: "bob", rshares: 5 },
      { voter: "carol", rshares: 7 }
    ]
  };

  /** A node that predates bridge v2: every *_v2 call is an unknown method. */
  function oldNodeFetch(calls: Array<{ url: string; method: string }>) {
    return vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
      const id = readJsonRpcId(init);
      const method = JSON.parse(String(init.body)).method as string;
      calls.push({ url: String(input), method });
      if (method.endsWith("_v2")) return unknownMethod(id, method);
      return jsonOk(id, V1_POST);
    });
  }

  function healthOf(node: string) {
    const h = (rpcHealthTracker as any).health.get(node);
    return {
      consecutiveFailures: h?.consecutiveFailures ?? 0,
      bridgeFailures: h?.apiFailures.get("bridge")?.count ?? 0,
      healthy: rpcHealthTracker.isNodeHealthy(node, "bridge")
    };
  }

  it("asks the same node for v1 at once, then v1 only, and leaves its health unchanged", async () => {
    config.nodes = ["https://old-node-1.test", "https://node-b.test"];
    const calls: Array<{ url: string; method: string }> = [];
    oldNodeFetch(calls);
    const before = healthOf("https://old-node-1.test");

    const first = await getPost("alice", "p", "bob");
    expect(calls).toEqual([
      { url: "https://old-node-1.test", method: "bridge.get_post_v2" },
      { url: "https://old-node-1.test", method: "bridge.get_post" }
    ]);
    expect(first?.author).toBe("alice");

    calls.length = 0;
    await getPost("alice", "p", "bob");
    expect(calls).toEqual([{ url: "https://old-node-1.test", method: "bridge.get_post" }]);

    expect(healthOf("https://old-node-1.test")).toEqual(before);
    expect(healthOf("https://old-node-1.test").healthy).toBe(true);
  });

  it("retries v2 on that node once the TTL has expired", async () => {
    config.nodes = ["https://old-node-2.test"];
    const calls: Array<{ url: string; method: string }> = [];
    oldNodeFetch(calls);
    const t0 = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(t0);

    await getPost("alice", "p", "bob");
    expect(calls.map((c) => c.method)).toEqual(["bridge.get_post_v2", "bridge.get_post"]);

    // Still inside the TTL (30 minutes): v1 straight away.
    calls.length = 0;
    now.mockReturnValue(t0 + 29 * 60_000);
    await getPost("alice", "p", "bob");
    expect(calls.map((c) => c.method)).toEqual(["bridge.get_post"]);

    // Past the TTL: the node may have been upgraded, try v2 again.
    calls.length = 0;
    now.mockReturnValue(t0 + 31 * 60_000);
    await getPost("alice", "p", "bob");
    expect(calls.map((c) => c.method)).toEqual(["bridge.get_post_v2", "bridge.get_post"]);
  });

  it("keeps the decision per node: an upgraded node still gets v2", async () => {
    config.nodes = ["https://old-node-3.test", "https://new-node-3.test"];
    const calls: Array<{ url: string; method: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
      const id = readJsonRpcId(init);
      const method = JSON.parse(String(init.body)).method as string;
      calls.push({ url: String(input), method });
      if (String(input).includes("old-node") && method.endsWith("_v2")) return unknownMethod(id, method);
      if (String(input).includes("old-node")) {
        // Old node now fails outright, so the call moves to the new node.
        return new Response("down", { status: 503 });
      }
      return jsonOk(id, { ...V1_POST, active_votes: undefined, observer_vote: null });
    });

    await getPost("alice", "p", "bob");
    expect(calls).toEqual([
      { url: "https://old-node-3.test", method: "bridge.get_post_v2" },
      { url: "https://old-node-3.test", method: "bridge.get_post" },
      { url: "https://new-node-3.test", method: "bridge.get_post_v2" }
    ]);
  });

  // Hivemind echoes caller params into the same -32602 "Assert Exception:"
  // text, so "unknown method" inside a permlink or tag must not read as a
  // missing method: that would mark a v2 node as v1-only for 30 minutes from
  // one crafted URL.
  for (const [label, message, assertion] of [
    [
      "a permlink",
      "Assert Exception:Post gtg/unknown method does not exist",
      "Post gtg/unknown method does not exist"
    ],
    ["a tag", "Assert Exception:invalid tag `unknown method`", "invalid tag `unknown method`"],
    [
      "a param that spells the whole marker",
      "Assert Exception:Post gtg/unknown method: bridge_apiget_post_v2 does not exist",
      "Post gtg/unknown method: bridge_apiget_post_v2 does not exist"
    ],
    [
      "a different method's name",
      "Assert Exception:unknown method: bridge_apiget_discussion_v2",
      "unknown method: bridge_apiget_discussion_v2"
    ]
  ] as const) {
    it(`does not mark the node when ${label} carries "unknown method"`, async () => {
      const node = `https://echo-node-${label.replace(/\W+/g, "-")}.test`;
      config.nodes = [node];
      const calls: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
        const id = readJsonRpcId(init);
        calls.push(JSON.parse(String(init.body)).method);
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            error: { code: -32602, message, data: { extension: { assertion_expression: assertion } } }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      });

      await expect(getPost("gtg", "unknown method", "bob")).rejects.toThrow();
      expect(calls).toEqual(["bridge.get_post_v2"]);
      expect(__METHOD_FALLBACK__.lacksMethod(node, "bridge.get_post_v2")).toBe(false);
    });
  }

  it("does not hide a real application error behind the fallback", async () => {
    config.nodes = ["https://node-x.test"];
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
      const id = readJsonRpcId(init);
      calls.push(JSON.parse(String(init.body)).method);
      return jsonRpcError(id, -32602, "Assert Exception:Post alice/p does not exist");
    });
    await expect(getPost("alice", "p", "bob")).rejects.toThrow(/does not exist/);
    expect(calls).toEqual(["bridge.get_post_v2"]);
  });
});

// Review J, K: timing and scope of the per-node fallback.
describe("per-node method fallback: family, timing, latency", () => {
  beforeEach(() => __METHOD_FALLBACK__.reset());

  function hivemindUnknown(id: number, method: string): Response {
    const name = method.replace(".", "_api");
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32602, message: `Assert Exception:unknown method: ${name}` } }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }

  it("marks the whole bridge v2 family on one unknown-method answer", async () => {
    const node = "https://family-node.test";
    config.nodes = [node];
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
      const body = JSON.parse(String(init.body));
      calls.push(body.method);
      if (body.method.endsWith("_v2") || body.method === "bridge.list_votes") return hivemindUnknown(body.id, body.method);
      return jsonOk(body.id, []);
    });

    await getPost("a", "p", "");
    calls.length = 0;
    await bridgeV2Call("get_ranked_posts", { sort: "trending", tag: "", observer: "" });
    await callRPCWithFallback(
      { method: "bridge.list_votes", params: { author: "a", permlink: "p" } },
      { method: "database_api.list_votes", params: { start: ["a", "p", ""], limit: 1, order: "by_comment_voter" } }
    );
    // One probe for the family: the other members go straight to v1.
    expect(calls).toEqual(["bridge.get_ranked_posts", "database_api.list_votes"]);
  });

  it("does not take a JSON-RPC -32601 for a missing v2 method", async () => {
    config.nodes = ["https://router-a.test", "https://router-b.test"];
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init: any) => {
      const body = JSON.parse(String(init.body));
      calls.push(`${new URL(String(input)).host} ${body.method}`);
      if (String(input).includes("router-a")) return jsonRpcError(body.id, -32601, "Method not found");
      return jsonOk(body.id, { author: "a", permlink: "p", observer_vote: null });
    });

    await getPost("a", "p", "");
    expect(__METHOD_FALLBACK__.lacksMethod("https://router-a.test", "bridge.get_post_v2")).toBe(false);
    expect(calls).not.toContain("router-a.test bridge.get_post");
  });

  it("gives the fallback only what is left of the attempt's time", async () => {
    config.nodes = ["https://slow-old-node.test"];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input: any, init: any) => {
      const body = JSON.parse(String(init.body));
      if (body.method === "bridge.get_post_v2") {
        return new Promise((resolve) => setTimeout(() => resolve(hivemindUnknown(body.id, body.method)), 200));
      }
      // v1 never answers: only the attempt's deadline ends it.
      return new Promise((_resolve, reject) =>
        init.signal?.addEventListener("abort", () => {
          const e = new Error("aborted");
          e.name = "TimeoutError";
          reject(e);
        })
      );
    });
    const t0 = Date.now();
    await expect(
      callRPCWithFallback(
        { method: "bridge.get_post_v2", params: {} },
        { method: "bridge.get_post", params: {} },
        { timeout: 300, retry: 0 }
      )
    ).rejects.toThrow();
    // A fresh 300 ms for v1 would end at ~500 ms.
    expect(Date.now() - t0).toBeLessThan(420);
  });

  it("files the answer's latency under the method that answered", async () => {
    const node = "https://latency-old-node.test";
    config.nodes = [node];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input: any, init: any) => {
      const body = JSON.parse(String(init.body));
      if (body.method === "bridge.get_post_v2") return hivemindUnknown(body.id, body.method);
      return jsonOk(body.id, { author: "a", permlink: "p", active_votes: [] });
    });
    for (let i = 0; i < 3; i++) await getPost("a", "p", "");
    expect(rpcHealthTracker.getUsableLatencyMs(node, "bridge.get_post")).toBeDefined();
    expect(rpcHealthTracker.getUsableLatencyMs(node, "bridge.get_post_v2")).toBeUndefined();
  });
});
