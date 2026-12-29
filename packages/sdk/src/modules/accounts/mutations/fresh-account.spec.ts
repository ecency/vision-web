import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { PrivateKey } from "@/hive-tx";

const { chain, broadcastOperations, held } = vi.hoisted(() => ({
  chain: vi.fn(),
  broadcastOperations: vi.fn(async (_ops: any) => ({ id: "tx" })),
  held: { client: undefined as any, account: undefined as any },
}));

// The hooks only hand their options to useMutation, so those are run here.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: any) => ({ ...options, mutateAsync: options.mutationFn }),
  useQueryClient: () => held.client,
  useQuery: () => ({ data: held.account }),
}));
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callRPC: async (method: string) => (method.endsWith("get_accounts") ? [await chain()] : null),
  broadcastOperations,
}));

import { useAccountRevokeKey } from "./use-account-revoke-key";
import { useAccountUpdate } from "./use-account-update";
import { useAccountUpdateKeyAuths } from "./use-account-update-key-auths";

const key = (seed: string) => PrivateKey.fromLogin("alice", seed, "posting");
const pub = (seed: string) => key(seed).createPublic().toString();
const auth = (...keys: string[]) => ({
  weight_threshold: 1,
  account_auths: [],
  key_auths: keys.map((name) => [pub(name), 1]).sort(),
});
const account = (profile: object, ...keys: string[]) => ({
  name: "alice",
  owner: auth("owner"),
  active: auth("active"),
  posting: auth(...keys),
  memo_key: pub(keys.join()),
  json_metadata: "",
  posting_json_metadata: JSON.stringify({ profile }),
});

/** The account as this page loaded it, and as it was changed elsewhere since. */
const old = () => account({ name: "Old", about: "tea", location: "Vilnius" }, "one", "leaked");
const now = () => account({ name: "New", about: "tea" }, "one", "two");

beforeEach(() => {
  vi.clearAllMocks();
  chain.mockImplementation(async () => now());
  held.account = old();
  held.client = new QueryClient();
  held.client.setQueryData(QueryKeys.accounts.full("alice"), held.account);
});

const sent = () => (broadcastOperations.mock.calls[0]?.[0] as any)?.[0][1];

const removeKey = () =>
  (useAccountRevokeKey("alice") as any).mutationFn({ currentKey: key("active"), revokingKey: key("one").createPublic() });
const addKeys = () => {
  const keys = { owner: key("new"), active: key("new"), posting: key("new"), memo_key: key("new") };
  return (useAccountUpdateKeyAuths("alice") as any).mutationFn({ keys: [keys], keepCurrent: true, currentKey: key("owner") });
};
const updateProfile = async (profile: object) => {
  const broadcast = (ops: any) => broadcastOperations(ops);
  const { onMutate, mutationFn } = useAccountUpdate("alice", { broadcast } as any) as any;
  await onMutate({ profile });
  return mutationFn({ profile });
};

describe("a change of the account keeps what was changed elsewhere since", () => {
  it("removing a key", async () => {
    await removeKey();
    expect(sent().posting).toEqual(auth("two"));
    expect(sent().memo_key).toBe(now().memo_key);
  });

  it("adding keys", async () => {
    await addKeys();
    expect(sent().posting).toEqual(auth("one", "two", "new"));
  });

  it("updating a part of the profile", async () => {
    await updateProfile({ pinned: "post" });
    expect(JSON.parse(sent().posting_json_metadata).profile).toEqual({
      name: "New",
      about: "tea",
      pinned: "post",
      version: 2,
    });
  });
});

it("updating the profile keeps the one this page knows when a node answers with none", async () => {
  chain.mockImplementation(async () => ({ ...now(), posting_json_metadata: "" }));
  await updateProfile({ pinned: "post" });
  expect(JSON.parse(sent().posting_json_metadata).profile).toMatchObject({ name: "Old", location: "Vilnius" });
});

it("a node that answers with no profile leaves the known one in place", async () => {
  chain.mockImplementation(async () => ({ ...now(), posting_json_metadata: "" }));
  await updateProfile({ pinned: "post" });
  // What the page shows from now on, and what its next change starts from.
  expect(held.client.getQueryData(QueryKeys.accounts.full("alice")).posting_json_metadata).toContain("Vilnius");
});

it("a profile that was emptied elsewhere does not come back", async () => {
  chain.mockImplementation(async () => account({}, "one"));
  await updateProfile({ pinned: "post" });
  expect(JSON.parse(sent().posting_json_metadata).profile).toEqual({ pinned: "post", version: 2 });
});

it("only the profile of an older row is kept, not its keys", async () => {
  chain.mockImplementation(async () => ({ ...now(), posting_json_metadata: "" }));
  await updateProfile({ pinned: "post" });
  const shown = held.client.getQueryData(QueryKeys.accounts.full("alice"));
  expect(shown.profile.name).toBe("Old");
  expect(shown.posting).toEqual(now().posting);
});

describe("a change right after another one", () => {
  const profiles = () => broadcastOperations.mock.calls.map(([[[, op]]]) => JSON.parse(op.posting_json_metadata).profile);
  const broadcast = (ops: any) => broadcastOperations(ops);
  /** `meanwhile` runs while the change waits for its signature. */
  const change = async (profile: object, meanwhile = async () => {}) => {
    const { onMutate, mutationFn, onSuccess } = useAccountUpdate("alice", { broadcast } as any) as any;
    const payload = { profile };
    await onMutate(payload);
    const result = await mutationFn(payload);
    await meanwhile();
    void onSuccess(result, payload);
  };
  beforeEach(() => void vi.useFakeTimers({ now: Date.now() + 60_000 }));
  afterEach(() => void vi.useRealTimers());

  it("keeps the first one while the node has not got it", async () => {
    await change({ about: "coffee" });
    await change({ website: "https://a.b" });
    await change({ pinned: "post" });
    expect(profiles()[2]).toEqual({ name: "New", about: "coffee", website: "https://a.b", pinned: "post", version: 2 });
  });

  describe("when the page has read the old profile again before the second one was signed", () => {
    const row = (profile: object) => async () => account(profile, "one", "two");
    const readAgain = async () => {
      const old = await chain();
      held.client.setQueryData(QueryKeys.accounts.full("alice"), { ...old, profile: JSON.parse(old.posting_json_metadata).profile });
    };
    const ALL = { name: "New", about: "coffee", website: "https://a.b", pinned: "post", version: 2 };

    it.each([
      ["neither of them", now],
      ["only the first one", row({ name: "New", about: "coffee", version: 2 })],
      ["no profile", () => ({ ...now(), posting_json_metadata: "" })],
    ])("both are kept while the node has %s", async (_name, answer) => {
      await change({ about: "coffee" });
      await change({ website: "https://a.b" }, readAgain);
      expect(held.client.getQueryData(QueryKeys.accounts.full("alice")).profile).toMatchObject({ about: "coffee", website: "https://a.b" });
      await readAgain();
      chain.mockImplementation(async () => answer());
      await change({ pinned: "post" });
      expect(profiles()[2]).toEqual(ALL);
    });
  });

  it("goes by the chain when it was changed elsewhere in between", async () => {
    await change({ about: "coffee" });
    chain.mockImplementation(async () => account({ name: "Third" }, "one"));
    await change({ pinned: "post" });
    expect(profiles()[1]).toEqual({ name: "Third", pinned: "post", version: 2 });
  });

  it("goes by the chain when the first one did not get there in time", async () => {
    await change({ about: "coffee" });
    vi.advanceTimersByTime(20_000);
    await change({ pinned: "post" });
    expect(profiles()[1]).toEqual({ name: "New", about: "tea", pinned: "post", version: 2 });
  });
});

it.each([
  ["removing a key", removeKey],
  ["adding keys", addKeys],
  ["updating the profile", () => updateProfile({ pinned: "post" })],
])("%s sends nothing when the account can not be read", async (_name, change) => {
  chain.mockRejectedValue(new Error("no node"));
  await expect(change()).rejects.toThrow("no node");
  expect(broadcastOperations).not.toHaveBeenCalled();
});
