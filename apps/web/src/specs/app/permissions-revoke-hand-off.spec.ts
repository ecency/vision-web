import type { Operation } from "@ecency/sdk";
import { expect, it } from "vitest";
import { takesPostingFrom } from "@/app/(dynamicPages)/profile/[username]/permissions/_utils/takes-posting-from";

const update = (...apps: string[]) =>
  [
    "account_update",
    { account: "alice", posting: { account_auths: apps.map((app) => [app, 1]) } }
  ] as unknown as Operation;

// The page can hand off another account_update too: taking a key away leaves the apps as they are.
it("knows the operation that takes the posting authority from an app", () => {
  expect(takesPostingFrom("peakd.app", update("ecency.app"))).toBe(true);
  expect(takesPostingFrom("peakd.app", update("ecency.app", "peakd.app"))).toBe(false);
  expect(takesPostingFrom("peakd.app", ["vote", {}] as unknown as Operation)).toBe(false);
  expect(takesPostingFrom("peakd.app", ["account_update", {}] as unknown as Operation)).toBe(false);
});
