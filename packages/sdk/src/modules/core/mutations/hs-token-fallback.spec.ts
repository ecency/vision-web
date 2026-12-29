import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RPCError, type Operation } from "@/hive-tx";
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

import { useBroadcastMutation } from "./use-broadcast-mutation";
import { ErrorType, parseChainError } from "../errors/chain-errors";

const ops: Operation[] = [
  ["vote", { voter: "alice", author: "bob", permlink: "p", weight: 10000 }] as unknown as Operation
];

function run(
  loginType: "keychain" | "hivesigner" | null,
  token: string | null = "expired-token",
  operations = ops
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
    showAuthUpgradeUI: vi.fn(async () => "keychain" as const)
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

const POST_OPTIONS = "Assert Exception:_db.get_comment... Comment already has beneficiaries specified.";

describe("HiveSigner that gives no answer on the token-first path", () => {
  beforeEach(() => void hsBroadcast.mockReset());
  afterEach(() => void vi.useRealTimers());

  it.each([
    ["can not be reached", new TypeError("Failed to fetch")],
    ["answers with a page of its proxy", new SyntaxError("Unexpected token '<'")]
  ])("signs with the user's own method when it %s", async (_, failure) => {
    hsBroadcast.mockRejectedValue(failure);
    const { adapter, promise } = run("keychain");
    await expect(promise).resolves.toEqual({ id: "kc" });
    expect(adapter.broadcastWithKeychain).toHaveBeenCalledTimes(1);
  });

  it("signs with the user's own method when it does not answer in time", async () => {
    vi.useFakeTimers();
    hsBroadcast.mockReturnValue(new Promise(() => {}));
    const { promise } = run("keychain");
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(promise).resolves.toEqual({ id: "kc" });
  });

  it.each([
    ["a vote", "Your current vote on this comment is identical to this vote."],
    ["a post with beneficiaries", POST_OPTIONS]
  ])("takes %s that went through after all as done", async (_, refusal) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run("keychain");
    vi.mocked(adapter.broadcastWithKeychain!).mockRejectedValue(new Error(refusal));
    await expect(promise).resolves.toEqual(expect.objectContaining({ block_num: 0 }));
  });

  it.each([
    ["a claim", operation("claim_reward_balance", {}), "Cannot claim that much HBD. Claim: 0.005 HBD Actual: 0.000 HBD"],
    ["a deletion", operation("delete_comment", {}), "Comment with `id`/`permlink` 12/p not found"]
  ])("takes %s that went through after all as done", async (_, operations, refusal) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run("keychain", "token", operations);
    vi.mocked(adapter.broadcastWithKeychain!).mockRejectedValue(new Error(refusal));
    await expect(promise).resolves.toEqual(expect.objectContaining({ block_num: 0 }));
  });

  it.each([
    ["the login type is unknown", null],
    ["the extension is off", "keychain"]
  ] as const)("does so in the dialog as well: %s", async (_, loginType) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run(loginType);
    const sign = vi.mocked(adapter.broadcastWithKeychain!);
    if (loginType) sign.mockRejectedValueOnce(new Error("No Hive browser extension found"));
    sign.mockRejectedValueOnce(new Error("Your current vote on this comment is identical to this vote."));
    await expect(promise).resolves.toEqual(expect.objectContaining({ block_num: 0 }));
    expect(adapter.showAuthUpgradeUI).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the credits are used up", new Error("Account: alice has 5 RC, needs 9 RC. Please wait to transact")],
    ["the chain has another reason", new RPCError({ code: -32003, message: "Assert Exception: something else" })],
    ["the chain says so to the extension", new Error("Can only perform one comment edit per block.")],
    ["the window of the extension is closed", new Error("Request was canceled by the user.")]
  ])("leaves open what happened when the second try is refused: %s", async (_, refusal) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run("keychain");
    vi.mocked(adapter.broadcastWithKeychain!).mockRejectedValue(refusal);
    await expect(promise).rejects.toThrow(CHECK);
  });

  it("takes the answer of HiveSigner to the second try in the same way", async () => {
    hsBroadcast
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce({ error: "server_error", error_description: POST_OPTIONS });
    const { adapter, promise } = run(null);
    vi.mocked(adapter.showAuthUpgradeUI!).mockResolvedValue("hivesigner");
    await expect(promise).resolves.toEqual(expect.objectContaining({ block_num: 0 }));
  });

  it.each([
    ["the login type is unknown", null, undefined],
    ["the extension is off", "keychain", new Error("No Hive browser extension found")],
    ["the key may not post", "keychain", new Error("missing required posting authority")]
  ] as const)("still leaves it open when nobody signs in the dialog: %s", async (_, loginType, failure) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const closed = run(loginType);
    if (failure) vi.mocked(closed.adapter.broadcastWithKeychain!).mockRejectedValue(failure);
    vi.mocked(closed.adapter.showAuthUpgradeUI!).mockResolvedValue(false);
    await expect(closed.promise).rejects.toThrow(CHECK);

    const refused = run(loginType);
    vi.mocked(refused.adapter.broadcastWithKeychain!).mockRejectedValue(
      new Error("missing required posting authority")
    );
    await expect(refused.promise).rejects.toThrow(CHECK);
  });

  it.each(["keychain", null] as const)("does not sign a patch again, which would change the text twice: %s", async (loginType) => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const patch = run(loginType, "token", edit("@@ -10,6 +10,7 @@\n 10\n+0\n  HIV\n"));
    await expect(patch.promise).rejects.toThrow(CHECK);
    expect(patch.adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    expect(patch.adapter.showAuthUpgradeUI).not.toHaveBeenCalled();

    await expect(run(loginType, "token", edit("the whole text")).promise).resolves.toEqual({ id: "kc" });
    // Nor does it matter when HiveSigner said no.
    hsBroadcast.mockRejectedValue({ error: "invalid_grant", error_description: "The token has invalid role" });
    await expect(run(loginType, "token", edit("@@ -1 +1 @@\n-a\n+b\n")).promise).resolves.toEqual({ id: "kc" });
  });

  it("is a failure on a device that was offline before", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run("keychain");
    await expect(promise).rejects.toThrow("Failed to fetch");
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("still reports such a refusal when HiveSigner had answered", async () => {
    hsBroadcast.mockRejectedValue({ error: "invalid_grant", error_description: "The token has invalid role" });
    const { adapter, promise } = run("keychain");
    vi.mocked(adapter.broadcastWithKeychain!).mockRejectedValue(new Error(POST_OPTIONS));
    await expect(promise).rejects.toThrow("already has beneficiaries");
  });

  it("does not sign again what the chain refused", async () => {
    hsBroadcast.mockRejectedValue({ error: "server_error", error_description: "Assert Exception: not enough RC" });
    const { adapter, promise } = run("keychain");
    await expect(promise).rejects.toMatchObject({ error: "server_error" });
    expect(adapter.broadcastWithKeychain).not.toHaveBeenCalled();
  });

  it("offers another way when the login type is unknown", async () => {
    hsBroadcast.mockRejectedValue(new TypeError("Failed to fetch"));
    const { adapter, promise } = run(null);
    await expect(promise).resolves.toEqual({ id: "kc" });
    expect(adapter.showAuthUpgradeUI).toHaveBeenCalledTimes(1);
  });

  it("ends the wait of a HiveSigner login too, and says what it was", async () => {
    vi.useFakeTimers();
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
