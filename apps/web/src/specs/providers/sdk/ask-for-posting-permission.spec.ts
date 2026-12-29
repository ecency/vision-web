import { QueryKeys } from "@ecency/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requestAuthUpgrade: vi.fn(),
  broadcast: vi.fn(async (_operations: unknown[], _key: unknown) => undefined)
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  broadcastOperations: h.broadcast
}));
vi.mock("@/features/shared/auth-upgrade", () => ({
  requestAuthUpgrade: h.requestAuthUpgrade,
  getTempActiveKey: () => "5JdeC9P7Pbd1uGdFVEsJ41EkEnADbbHGq6p1BwFxm6txNBsQnsw",
  takeHandedPostingKey: vi.fn()
}));

import { getQueryClient } from "@/core/react-query";
import {
  askForPostingPermission,
  getWebBroadcastAdapter
} from "@/providers/sdk/web-broadcast-adapter";
import { encodeObj } from "@/utils/encoder";
import * as ls from "@/utils/local-storage";

const account = (name: string, weight = 1, weight_threshold = 1) => ({
  name: "alice",
  memo_key: "STM",
  posting: { weight_threshold, account_auths: [[name, weight]], key_auths: [] }
});

describe("the permission for Ecency to post", () => {
  beforeEach(() => {
    h.requestAuthUpgrade.mockReset();
    h.broadcast.mockClear();
    ls.set("user_alice", encodeObj({ username: "alice" }));
  });

  it("is not there when the owner declined", async () => {
    getQueryClient().setQueryData(QueryKeys.accounts.full("alice"), account("peakd.app"));
    h.requestAuthUpgrade.mockResolvedValue(false);

    expect(await askForPostingPermission("alice")).toBe(false);
  });

  it("is not asked for when it is there", async () => {
    getQueryClient().setQueryData(QueryKeys.accounts.full("alice"), account("ecency.app"));

    expect(await askForPostingPermission("alice")).toBe(true);
    expect(h.requestAuthUpgrade).not.toHaveBeenCalled();
  });

  // The chain adds the weights up: with less than the account asks for, Ecency can not post.
  it.each([
    ["is there, but weighs too little", "ecency.app"],
    ["is not there", "peakd.app"]
  ])("is given with enough weight when it %s", async (_case, name) => {
    getQueryClient().setQueryData(QueryKeys.accounts.full("alice"), account(name, 1, 2));
    h.requestAuthUpgrade.mockResolvedValue("key");

    expect(await getWebBroadcastAdapter().hasPostingAuthorization!("alice")).toBe(false);
    expect(await askForPostingPermission("alice")).toBe(true);

    const [[[[, update]]]] = h.broadcast.mock.calls as unknown as [
      [[[string, { posting: { weight_threshold: number; account_auths: [string, number][] } }]]]
    ];
    expect(update.posting.weight_threshold).toBe(2);
    expect(update.posting.account_auths).toContainEqual(["ecency.app", 2]);
  });
});
