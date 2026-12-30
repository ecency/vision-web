import { beforeEach, describe, expect, it, vi } from "vitest";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { ConfigManager, QueryKeys } from "@/modules/core";
import { useAccountRelationsUpdate } from "./use-account-relations-update";

const { mockCallRPC, broadcastJson } = vi.hoisted(() => ({ mockCallRPC: vi.fn(), broadcastJson: vi.fn() }));
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  callRPC: mockCallRPC,
}));
vi.mock("@/modules/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  broadcastJson,
}));
// The hook only hands its options to useMutation, so those are run here.
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: unknown) => options,
}));

const KEY = QueryKeys.accounts.relations("alice", "bob");
const NONE = { follows: false, ignores: false };
const FOLLOWS = { follows: true, ignores: false };
const MUTED = { follows: false, ignores: true };

let client: QueryClient;
/** What the page shows is `shown`, read a while ago. The relation has become `now` since. */
function open(shown: object, now: object | Error) {
  client.setQueryData(KEY, shown, { updatedAt: Date.now() - 120_000 });
  mockCallRPC.mockImplementation(async () => {
    if (now instanceof Error) throw now;
    return now;
  });
}
const mutation = useAccountRelationsUpdate("alice", "bob", undefined, vi.fn(), vi.fn()) as any;
const sent = () => broadcastJson.mock.calls.map(([, , [, { what }]]) => what);

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  ConfigManager.setQueryClient(client);
});

describe("a relation that was changed elsewhere since", () => {
  it.each([
    ["follow", NONE, FOLLOWS, ["blog"], FOLLOWS],
    ["mute", NONE, MUTED, ["ignore"], MUTED],
    ["unfollow", FOLLOWS, NONE, [], NONE],
    ["unmute", MUTED, NONE, [], NONE],
    // Somebody who was muted, or followed, elsewhere stays so.
    ["unfollow", FOLLOWS, MUTED, ["ignore"], MUTED],
    ["unmute", MUTED, FOLLOWS, ["blog"], FOLLOWS],
  ])("%s does what it says", async (change, shown, now, what, after) => {
    open(shown, now);
    expect(await mutation.mutationFn(change)).toMatchObject(after);
    expect(sent()).toEqual([what]);
  });
});

it.each(["unfollow", "unmute"])("%s sends nothing when the relation can not be read", async (change) => {
  open(FOLLOWS, new Error("no node"));
  await expect(mutation.mutationFn(change)).rejects.toThrow("no node");
  expect(broadcastJson).not.toHaveBeenCalled();
});

it("unmute right after mute does not follow again, also when the node still holds the old relation", async () => {
  open(FOLLOWS, FOLLOWS);
  mutation.onSuccess(await mutation.mutationFn("mute"));
  await mutation.mutationFn("unmute");
  expect(sent()).toEqual([["ignore"], []]);
});

it.each([
  ["unfollow", "mute", FOLLOWS, [[], ["ignore"]], MUTED],
  ["unmute", "follow", MUTED, [[], ["blog"]], FOLLOWS],
])("%s and then %s at once end as the second one says", async (first, second, before, what, after) => {
  open(before, before);
  // Each button has its own hook.
  await Promise.all([first, second].map((change) => new MutationObserver<unknown, Error, string>(client, mutation).mutate(change)));
  expect(sent()).toEqual(what);
  expect(client.getQueryData(KEY)).toMatchObject(after);
});

it("a signature that is never answered holds the next change back for some seconds only", async () => {
  vi.useFakeTimers();
  open(NONE, NONE);
  // Handed to another app or tab, which does not say what became of it.
  broadcastJson.mockImplementationOnce(() => new Promise(() => {}));
  const press = (change: string) => void new MutationObserver<unknown, Error, string>(client, mutation).mutate(change);
  press("follow");
  await vi.advanceTimersByTimeAsync(20_000);
  press("mute");
  await vi.advanceTimersByTimeAsync(100);
  expect(sent()).toEqual([["blog"], ["ignore"]]);

  // Also when it is pressed right after it.
  broadcastJson.mockImplementationOnce(() => new Promise(() => {}));
  press("follow");
  press("mute");
  await vi.advanceTimersByTimeAsync(20_000);
  expect(sent().slice(2)).toEqual([["blog"], ["ignore"]]);
  vi.useRealTimers();
});

it("shows what was approved last, which is what the chain holds, not what was pressed last", async () => {
  vi.useFakeTimers();
  open(NONE, NONE);
  let approve = () => {};
  broadcastJson.mockImplementationOnce(() => new Promise<void>((resolve) => (approve = resolve)));
  const press = (change: string) => void new MutationObserver<unknown, Error, string>(client, mutation).mutate(change);
  press("follow");
  press("mute");
  await vi.advanceTimersByTimeAsync(20_000);
  expect(client.getQueryData(KEY)).toMatchObject(MUTED);
  approve();
  await vi.advanceTimersByTimeAsync(0);
  expect(client.getQueryData(KEY)).toMatchObject(FOLLOWS);
  vi.useRealTimers();
});

it("a refused signature does not stop the next change", async () => {
  open(NONE, NONE);
  broadcastJson.mockRejectedValueOnce(new Error("refused"));
  const [first] = await Promise.allSettled(
    ["follow", "mute"].map((change) => new MutationObserver<unknown, Error, string>(client, mutation).mutate(change))
  );
  expect(first.status).toBe("rejected");
  expect(sent()).toEqual([["blog"], ["ignore"]]);
  expect(client.getQueryData(KEY)).toMatchObject(MUTED);
});

it.each([
  ["toggle-follow", FOLLOWS, []],
  ["toggle-follow", NONE, ["blog"]],
  ["toggle-ignore", MUTED, []],
  ["toggle-ignore", FOLLOWS, ["ignore"]],
])("%s turns round what is on the chain", async (toggle, now, what) => {
  open(NONE, now);
  await mutation.mutationFn(toggle);
  expect(sent()).toEqual([what]);
});
