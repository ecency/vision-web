import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// #2126: through HiveSigner, revoke-posting and change-recovery only open
// HiveSigner's signing page. Nothing is signed yet, so the mutation must not
// report success (the dialog closing, a success toast) or remove the app from
// the cached account as if it were done.

const h = vi.hoisted(() => ({
  setQueryData: vi.fn(),
  sendOperation: vi.fn(() => undefined),
  fetchQuery: vi.fn()
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...actual,
    useMutation: (options: unknown) => options,
    useQueryClient: () => ({ setQueryData: h.setQueryData, fetchQuery: h.fetchQuery }),
    useQuery: () => ({
      data: {
        name: "alice",
        memo_key: "STM1",
        json_metadata: "",
        owner: { key_auths: [["STM2", 1]], account_auths: [], weight_threshold: 1 },
        active: { key_auths: [["STM3", 1]], account_auths: [], weight_threshold: 1 },
        posting: { key_auths: [["STM4", 1]], account_auths: [["ecency.app", 1]], weight_threshold: 1 }
      }
    })
  };
});
vi.mock("hivesigner", () => ({ default: { sendOperation: h.sendOperation }, sendOperation: h.sendOperation }));
vi.mock("@/modules/core/hive-tx", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/core/hive-tx")>()),
  broadcastOperations: vi.fn(async () => ({ id: "tx", block_num: 1, trx_num: 0, expired: false }))
}));

import { useAccountRevokePosting } from "./use-account-revoke-posting";
import { useAccountUpdateRecovery } from "./use-account-update-recovery";

import { broadcastOperations } from "@/modules/core/hive-tx";

// What the chain holds now: the posting and memo keys were changed elsewhere
// after the page loaded (the useQuery snapshot above still has the old ones).
const fresh = () => ({
  name: "alice",
  memo_key: "STM1new",
  json_metadata: "",
  posting: {
    key_auths: [["STM4new", 1]],
    account_auths: [
      ["ecency.app", 1],
      ["peakd.app", 1]
    ],
    weight_threshold: 1
  }
});

type Options = { mutationFn: (p: any) => Promise<unknown>; onSuccess: (r: unknown, p: any, c: unknown) => void };

beforeEach(() => {
  h.setQueryData.mockClear();
  h.sendOperation.mockClear();
  h.fetchQuery.mockReset();
  h.fetchQuery.mockImplementation(async () => fresh());
  vi.mocked(broadcastOperations).mockClear();
});

describe("revoke posting builds the update from a fresh read", () => {
  const revoke = () =>
    (useAccountRevokePosting("alice", {}) as unknown as Options).mutationFn({
      accountName: "ecency.app",
      type: "key",
      key: {}
    });

  it("keeps keys that changed since the page loaded", async () => {
    await revoke();
    expect(h.fetchQuery).toHaveBeenCalledWith(expect.objectContaining({ staleTime: 0 }));
    expect(vi.mocked(broadcastOperations).mock.calls[0][0]).toEqual([
      [
        "account_update",
        {
          account: "alice",
          posting: { key_auths: [["STM4new", 1]], account_auths: [["peakd.app", 1]], weight_threshold: 1 },
          memo_key: "STM1new",
          json_metadata: ""
        }
      ]
    ]);
  });

  it("signs nothing when the read fails", async () => {
    h.fetchQuery.mockRejectedValue(new Error("node down"));
    await expect(revoke()).rejects.toThrow("node down");
    expect(broadcastOperations).not.toHaveBeenCalled();
  });
});

describe("revoke posting through HiveSigner", () => {
  it("opens HiveSigner but reports no success and keeps the cached authority", async () => {
    const onSuccess = vi.fn();
    const options = useAccountRevokePosting("alice", { onSuccess }) as unknown as Options;
    const payload = { accountName: "ecency.app", type: "hivesigner" };
    const result = await options.mutationFn(payload);
    options.onSuccess(result, payload, undefined);
    expect(h.sendOperation).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(h.setQueryData).not.toHaveBeenCalled();
  });

  it("still reports a key-signed revoke", async () => {
    const onSuccess = vi.fn();
    const options = useAccountRevokePosting("alice", { onSuccess }) as unknown as Options;
    const payload = { accountName: "ecency.app", type: "key", key: {} };
    const result = await options.mutationFn(payload);
    options.onSuccess(result, payload, undefined);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(h.setQueryData).toHaveBeenCalledTimes(1);
  });

  it("passes every argument on and returns the caller's result", async () => {
    const done = Promise.resolve("awaited");
    const onSuccess = vi.fn(() => done);
    const options = useAccountRevokePosting("alice", { onSuccess }) as unknown as {
      mutationFn: (p: any) => Promise<unknown>;
      onSuccess: (...args: unknown[]) => unknown;
    };
    const payload = { accountName: "ecency.app", type: "key", key: {} };
    const result = await options.mutationFn(payload);
    expect(options.onSuccess(result, payload, "ctx", "fnContext")).toBe(done);
    expect(onSuccess).toHaveBeenCalledWith(result, payload, "ctx", "fnContext");
  });
});

describe("HiveSigner's page for a revoke", () => {
  const revoke = () =>
    (useAccountRevokePosting("alice", {}) as unknown as Options).mutationFn({
      accountName: "ecency.app",
      type: "hivesigner"
    });

  afterEach(() => vi.unstubAllGlobals());

  it("opens with the click, before the account is read, and then gets the address", async () => {
    const page = { location: { href: "" }, close: vi.fn() };
    const open = vi.fn(() => page);
    vi.stubGlobal("window", { open });
    h.sendOperation.mockReturnValueOnce("https://hivesigner.com/sign/op/x" as never);
    h.fetchQuery.mockImplementationOnce(async () => {
      expect(open).toHaveBeenCalledTimes(1);
      return fresh();
    });
    await revoke();
    expect(page.location.href).toBe("https://hivesigner.com/sign/op/x");
  });

  it("closes again when the account cannot be read", async () => {
    const page = { location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("window", { open: () => page });
    h.fetchQuery.mockRejectedValueOnce(new Error("node down"));
    await expect(revoke()).rejects.toThrow("node down");
    expect(page.close).toHaveBeenCalledTimes(1);
  });

  it("says so when the browser blocked it", async () => {
    vi.stubGlobal("window", { open: () => null });
    await expect(revoke()).rejects.toThrow(/pop-up/);
  });
});

describe("change recovery account through HiveSigner", () => {
  it("opens HiveSigner but reports no success", async () => {
    const onSuccess = vi.fn();
    const options = useAccountUpdateRecovery("alice", "", { onSuccess } as any) as unknown as Options;
    const payload = { accountName: "bob", type: "hivesigner" };
    const result = await options.mutationFn(payload);
    options.onSuccess(result, payload, undefined);
    expect(h.sendOperation).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

it("saves the public keys of each authority with the recovery email", async () => {
  const fetchMock = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  const options = useAccountUpdateRecovery("alice", "CODE", {}) as unknown as Options;
  await options.mutationFn({ accountName: "ecency", type: "ecency", email: "a@example.com" });
  vi.unstubAllGlobals();
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(init.body as string)).toEqual({
    code: "CODE",
    email: "a@example.com",
    public_keys: { owner: ["STM2"], active: ["STM3"], posting: ["STM4"], memo: "STM1" }
  });
});
