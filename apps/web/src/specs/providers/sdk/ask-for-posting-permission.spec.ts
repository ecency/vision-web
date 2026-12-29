import { QueryKeys } from "@ecency/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ requestAuthUpgrade: vi.fn() }));
vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
vi.mock("@/features/shared/auth-upgrade", () => ({
  requestAuthUpgrade: h.requestAuthUpgrade,
  getTempActiveKey: vi.fn(),
  takeHandedPostingKey: vi.fn()
}));

import { getQueryClient } from "@/core/react-query";
import { askForPostingPermission } from "@/providers/sdk/web-broadcast-adapter";
import { encodeObj } from "@/utils/encoder";
import * as ls from "@/utils/local-storage";

const account = (...names: string[]) => ({
  name: "alice",
  posting: { weight_threshold: 1, account_auths: names.map((name) => [name, 1]), key_auths: [] }
});

describe("the permission for Ecency to post", () => {
  beforeEach(() => {
    h.requestAuthUpgrade.mockReset();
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
});
