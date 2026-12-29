import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Operation } from "@/hive-tx";
import type { PlatformAdapter } from "../types";

// #2121: a key, Keychain or HiveAuth user who granted ecency.app posting
// authority has posting ops tried with the HiveSigner access token first. A
// rejected token must fall back to the user's own method, not to HiveSigner's
// hot-sign tab, which never settles the mutation.

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return { ...actual, useMutation: (options: unknown) => options };
});

const hsBroadcast = vi.hoisted(() => vi.fn());
vi.mock("hivesigner", () => {
  class Client {
    broadcast = hsBroadcast;
  }
  return { default: { Client }, Client };
});

const getContent = vi.hoisted(() => vi.fn());
vi.mock("@/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callRPC: getContent
}));

import { useBroadcastMutation } from "./use-broadcast-mutation";
import { broadcastJson } from "./broadcast-json";
import { ErrorType, parseChainError } from "../errors/chain-errors";

const ops: Operation[] = [
  ["vote", { voter: "alice", author: "bob", permlink: "p", weight: 10000 }] as unknown as Operation
];

function run(
  loginType: "keychain" | "hiveauth" | "key" | "hivesigner" | null,
  token: string | null = "expired-token",
  operations = ops,
  hasDialog = true
) {
  const never = new Promise<never>(() => {});
  const adapter = {
    getLoginType: vi.fn(async () => loginType),
    hasPostingAuthorization: vi.fn(async () => true),
    getPostingKey: vi.fn(async () => undefined),
    getAccessToken: vi.fn(async () => token),
    getUser: vi.fn(async () => undefined),
    showError: vi.fn(),
    showSuccess: vi.fn(),
    broadcastWithKeychain: vi.fn(async () => ({ id: "kc" })),
    // Same shape as the web adapter's: the hot-sign tab never settles.
    broadcastWithHiveSigner: vi.fn(() => never),
    showAuthUpgradeUI: hasDialog ? vi.fn(async () => "keychain" as const) : undefined
  } as unknown as PlatformAdapter & Record<string, ReturnType<typeof vi.fn>>;
  const options = useBroadcastMutation<void>(["vote"], "alice", () => operations, () => {}, { adapter }, "posting") as unknown as {
    mutationFn: (payload: void) => Promise<unknown>;
  };
  return { adapter, promise: options.mutationFn() };
}

const settle = (p: Promise<unknown>) =>
  Promise.race([
    p.then((v) => ({ state: "resolved", value: v }), (e) => ({ state: "rejected", value: e })),
    new Promise((r) => setTimeout(() => r({ state: "pending" }), 1000))
  ]) as Promise<{ state: string; value?: unknown }>;

const operation = (name: string, body: object) => [[name, body]] as unknown as Operation[];
const edit = (body: string) => operation("comment", { author: "alice", permlink: "p", body });
const CHECK = /did not answer.*check your history/i;

const post = { author: "alice", permlink: "p", title: "t", body: "the new text", json_metadata: '{"tags":["a"]}' };
const payout = {
  max_accepted_payout: "1000000.000 HBD",
  percent_hbd: 10000,
  allow_votes: true,
  allow_curation_rewards: true
};

// An hour for each spec: HiveSigner is left out for a while after it took too long.
let hour = Date.now();
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: (hour += 3_600_000) }));
afterEach(() => void vi.useRealTimers());

describe("HiveSigner that gives no answer on the token-first path", () => {
  beforeEach(() => {
    hsBroadcast.mockReset();
    getContent.mockReset();
  });

  const lost = () => new TypeError("Failed to fetch");
  const sentPost = [
    ["comment", post],
    ["comment_options", { ...payout, extensions: [[0, { beneficiaries: [{ weight: 500, account: "bob" }] }]] }]
  ] as unknown as Operation[];
  const onChain = { ...post, ...payout, beneficiaries: [{ account: "bob", weight: 500 }], votes: 3 };

  it.each([
    ["can not be reached", "keychain", lost()],
    ["answers with a page of its proxy", "keychain", new SyntaxError("Unexpected token '<'")],
    ["can not be reached", null, lost()]
  ] as const)("signs nothing itself when it %s, and leaves it out for a while: %s", async (_, loginType, failure) => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockRejectedValue(failure);
    const first = run(loginType);
    await expect(first.promise).rejects.toThrow(CHECK);
    // It may still send the vote, also after a newer one.
    expect(first.adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    expect(first.adapter.showAuthUpgradeUI).not.toHaveBeenCalled();

    // The next one is signed in the user's own way.
    await expect(run(loginType).promise).resolves.toEqual({ id: "kc" });
    expect(hsBroadcast).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    hsBroadcast.mockResolvedValue({ result: { id: "hs" } });
    await expect(run(loginType).promise).resolves.toEqual({ id: "hs" });
  });

  it("does the same when it does not answer in time", async () => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockReturnValue(new Promise(() => {}));
    const { adapter, promise } = run("keychain");
    const failure = promise.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(((await failure) as Error).message).toMatch(CHECK);
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    await expect(run("keychain").promise).resolves.toEqual({ id: "kc" });
  });

  it("waits for a slow answer", async () => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockReturnValue(
      new Promise((resolve) => setTimeout(() => resolve({ result: { id: "hs" } }), 25_000))
    );
    const { promise } = run("keychain");
    await vi.advanceTimersByTimeAsync(25_000);
    await expect(promise).resolves.toEqual({ id: "hs" });
  });

  it.each(["keychain", "hiveauth", "key"] as const)("leaves it out also without a dialog for who has an own way: %s", async (loginType) => {
    hsBroadcast.mockRejectedValue(lost());
    await expect(run(loginType, "token", ops, false).promise).rejects.toThrow(CHECK);
    // Here only Keychain can sign: the others get as far as their own method.
    const { adapter, promise } = run(loginType, "token", ops, false);
    const result = await settle(promise);
    if (loginType === "keychain") expect(result).toEqual({ state: "resolved", value: { id: "kc" } });
    else expect(String(result.value)).toMatch(loginType === "key" ? /posting key/i : /HiveAuth not supported/);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
    expect(hsBroadcast).toHaveBeenCalledTimes(1);
  });

  it("does not leave it out for who has no other way", async () => {
    hsBroadcast.mockRejectedValue(lost());
    await expect(run("hivesigner").promise).rejects.toThrow(CHECK);
    await expect(run("hivesigner").promise).rejects.toThrow(CHECK);
    const { adapter, promise } = run(null, "token", ops, false);
    await expect(promise).rejects.toThrow(CHECK);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
    expect(hsBroadcast).toHaveBeenCalledTimes(3);
  });

  it.each(["keychain", "hivesigner", null] as const)("finds a post that was published after all, also a block later: %s", async (loginType) => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockRejectedValue(lost());
    getContent.mockRejectedValueOnce(new Error("does not exist")).mockResolvedValue(onChain);
    const { adapter, promise } = run(loginType, "token", sentPost);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(promise).resolves.toEqual(expect.objectContaining({ block_num: 0 }));
    // Not for long at each node: somebody waits for it.
    expect(getContent).toHaveBeenCalledWith("condenser_api.get_content", ["alice", "p"], 3000, 1);
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
  });

  // What the chain has can be from before.
  it.each([
    ["title", { title: "the old title" }],
    ["text", { body: "the old text" }],
    ["tags", { json_metadata: "{}" }],
    ["payout", { max_accepted_payout: "0.000 HBD" }],
    ["share in HBD", { percent_hbd: 0 }],
    ["rule for votes", { allow_votes: false }],
    ["rule for curators", { allow_curation_rewards: false }],
    ["beneficiaries", { beneficiaries: [] }]
  ])("does not say that a post is saved whose %s the chain does not have", async (_, old) => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockRejectedValue(lost());
    getContent.mockResolvedValue({ ...onChain, ...old });
    const failure = run("keychain", "token", sentPost).promise.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(9000);
    expect(((await failure) as Error).message).toMatch(CHECK);
    expect(getContent).toHaveBeenCalledTimes(4);
  });

  it("leaves open what became of what was sent with a post", async () => {
    getContent.mockResolvedValue({ ...post, ...payout });
    await expect(run("keychain", "token", [...operation("comment", post), ...ops]).promise).rejects.toThrow(CHECK);
  });

  it("leaves open what became of a patch, whose text is not known here", async () => {
    hsBroadcast.mockRejectedValue(lost());
    await expect(run("keychain", "token", edit("@@ -10,6 +10,7 @@\n 10\n+0\n  HIV\n")).promise).rejects.toThrow(CHECK);
    expect(getContent).not.toHaveBeenCalled();
  });

  it("is a failure on a device that was offline before", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    hsBroadcast.mockRejectedValue(lost());
    const { adapter, promise } = run("keychain");
    await expect(promise).rejects.toThrow("Failed to fetch");
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("does not sign again what the chain refused", async () => {
    hsBroadcast.mockRejectedValue({ error: "server_error", error_description: "Assert Exception: not enough RC" });
    const { adapter, promise } = run("keychain");
    await expect(promise).rejects.toMatchObject({ error: "server_error" });
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
  });

  it("says why HiveSigner refused", async () => {
    const reason = (refusal: object) => {
      hsBroadcast.mockRejectedValue(refusal);
      return run("hivesigner").promise.catch((e: Error) => e.message);
    };
    expect(await reason({ error: "server_error", error_description: "Assert Exception: not enough RC" })).toBe(
      "Assert Exception: not enough RC"
    );
    expect(await reason({ error: "server_error" })).toBe("server_error");
  });

  it("ends the wait of a HiveSigner login too, and says what it was", async () => {
    vi.useFakeTimers({ now: hour });
    hsBroadcast.mockReturnValue(new Promise(() => {}));
    const { adapter, promise } = run("hivesigner");
    const failure = promise.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    const { type, message } = parseChainError(await failure);
    expect(type).toBe(ErrorType.TIMEOUT);
    expect(message).toMatch(CHECK);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
  });
});

describe("an app that may not post for the account any more", () => {
  beforeEach(() => void hsBroadcast.mockReset());

  it.each([
    { error: "unauthorized_client", error_description: "The app @ecency.app doesn't have permission to broadcast for @alice" },
    { error: "invalid_scope", error_description: "The access_token scope does not allow the following operation(s): vote" }
  ])("is a missing authority: $error", async (refusal) => {
    expect(parseChainError(refusal).type).toBe(ErrorType.MISSING_AUTHORITY);
    hsBroadcast.mockRejectedValue(refusal);
    const own = run("keychain");
    await expect(own.promise).resolves.toEqual({ id: "kc" });
    // A HiveSigner login has only its page to sign on.
    const { adapter, promise } = run("hivesigner");
    await settle(promise);
    expect(adapter.broadcastWithHiveSigner).toHaveBeenCalledTimes(1);
  });
});

describe("custom JSON", () => {
  it("does not go through the adapter when the caller turned that off", async () => {
    const { adapter, promise } = run("keychain", null);
    await promise;
    vi.mocked(adapter.broadcastWithKeychain!).mockClear();
    await expect(
      broadcastJson("alice", "follow", {}, { adapter, enableFallback: false })
    ).rejects.toThrow("cannot broadcast");
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    await expect(broadcastJson("alice", "follow", {}, { adapter })).resolves.toEqual({ id: "kc" });
  });

  it("uses the token of the caller when the adapter has none", async () => {
    hsBroadcast.mockReset().mockResolvedValue({ result: { id: "hs" } });
    const { adapter, promise } = run(null, null, ops, false);
    await expect(promise).rejects.toThrow("No HiveSigner access token");
    const auth = { adapter: { ...adapter, broadcastWithHiveSigner: undefined }, accessToken: "own-token" };
    await expect(broadcastJson("alice", "follow", {}, auth)).resolves.toEqual({ id: "hs" });
  });
});

describe("a rejected HiveSigner token on the token-first path", () => {
  it("falls back to Keychain instead of opening HiveSigner", async () => {
    hsBroadcast.mockReset();
    hsBroadcast.mockRejectedValue({ error: "invalid_grant", error_description: "The token has invalid role" });
    const { adapter, promise } = run("keychain");
    const result = await settle(promise);
    expect(result.state).toBe("resolved");
    expect(adapter.broadcastWithKeychain).toHaveBeenCalledTimes(1);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
  });

  it("falls back to Keychain when there is no token at all", async () => {
    hsBroadcast.mockReset();
    const { adapter, promise } = run("keychain", null);
    const result = await settle(promise);
    expect(result.state).toBe("resolved");
    expect(adapter.broadcastWithKeychain).toHaveBeenCalledTimes(1);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
  });

  it("still uses HiveSigner's own flow for a HiveSigner login", async () => {
    hsBroadcast.mockReset();
    hsBroadcast.mockRejectedValue({ error: "invalid_grant", error_description: "The token has invalid role" });
    const { adapter, promise } = run("hivesigner");
    await settle(promise);
    expect(adapter.broadcastWithHiveSigner).toHaveBeenCalledTimes(1);
  });

  it("offers the upgrade dialog when the login type is unknown", async () => {
    hsBroadcast.mockReset();
    hsBroadcast.mockRejectedValue({ error: "invalid_grant", error_description: "The token has invalid role" });
    const { adapter, promise } = run(null);
    const result = await settle(promise);
    expect(result.state).toBe("resolved");
    expect(adapter.showAuthUpgradeUI).toHaveBeenCalledTimes(1);
    expect(adapter.broadcastWithHiveSigner).not.toHaveBeenCalled();
  });
});
