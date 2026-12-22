import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renew = vi.hoisted(() => ({ answer: (_: unknown) => {} }));
vi.mock("@ecency/sdk", () => ({
  hsTokenRenew: () => new Promise((resolve) => (renew.answer = resolve))
}));
vi.unmock("@/utils/user-token");

import * as ls from "@/utils/local-storage";
import { encodeObj } from "@/utils/encoder";
import { ensureValidToken, getAccessToken, getUser } from "@/utils/user-token";

// A renewal takes a moment. The record it then writes must be the one stored
// at that time, not the one it read at the start.
const stored = {
  username: "alice",
  accessToken: "old",
  refreshToken: "r1",
  expiresIn: 60,
  tokenObtainedAt: 1,
  postingKey: "key",
  loginType: "privateKey"
};
const store = (user: object) => ls.set("user_alice", encodeObj(user));
const RENEWED = { username: "alice", access_token: "new", refresh_token: "r2", expires_in: 604800 };

describe.each([
  ["background renewal", () => void getAccessToken("alice")],
  ["awaited renewal", () => void ensureValidToken("alice")]
])("%s", (_name, start) => {
  beforeEach(() => store(stored));
  afterEach(() => localStorage.clear());

  const finish = async (answer: unknown = RENEWED) => {
    renew.answer(answer);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it("does not bring back an account removed meanwhile", async () => {
    start();
    ls.remove("user_alice");
    await finish();
    expect(ls.get("user_alice")).toBeNull();
  });

  it("does not overwrite a newer login", async () => {
    start();
    const newer = { ...stored, accessToken: "newer", refreshToken: "r9", tokenObtainedAt: Date.now() };
    store(newer);
    await finish();
    expect(getUser("alice")).toEqual(newer);
  });

  it("changes only the token fields of the stored record", async () => {
    start();
    store({ ...stored, loginType: "keychain", postingKey: null });
    await finish();
    expect(getUser("alice")).toMatchObject({
      accessToken: "new",
      refreshToken: "r2",
      expiresIn: 604800,
      loginType: "keychain",
      postingKey: null
    });
  });

  it("keeps the stored token when the answer holds none", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    start();
    await finish({ error: "x" });
    expect(getUser("alice")).toEqual(stored);
  });
});
