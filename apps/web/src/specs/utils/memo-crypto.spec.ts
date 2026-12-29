import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  callRPC: rpc
}));

import { Memo, PrivateKey } from "@ecency/sdk";
import { decryptMemo, encryptMemo } from "@/utils/memo-crypto";
import { clearTempMemoKey, getTempMemoKey, resolveMemoKey } from "@/features/shared/memo-key/memo-key-events";

const keyOf = (name: string, version = "") => PrivateKey.fromLogin(name, `password${version}`, "memo");
const publicKeyOf = (name: string, version = "") => keyOf(name, version).createPublic().toString();
const received = (text: string, version = "") =>
  Memo.encode(keyOf("carol"), publicKeyOf("alice", version), `#${text}`);

/** What the user enters, one after another, and what the dialog was asked for. */
let entered: PrivateKey[];
let asked: string[];
const dialog = (e: Event) => {
  const { purpose, accepts } = (e as CustomEvent).detail;
  asked.push(purpose);
  // Without a check any key is taken, as the dialog did.
  let key = entered.shift();
  while (key && accepts && !accepts(key)) key = entered.shift();
  setTimeout(() => resolveMemoKey(key ? key.toString() : false));
};

describe("memos of an account without an extension", () => {
  beforeEach(() => {
    [entered, asked] = [[], []];
    window.addEventListener("ecency-memo-key", dialog);
    rpc.mockImplementation(async (_method: string, [names]: [string[]]) =>
      names.map((name) => ({ name, memo_key: publicKeyOf(name) }))
    );
  });
  afterEach(() => {
    window.removeEventListener("ecency-memo-key", dialog);
    clearTempMemoKey();
    localStorage.clear();
    for (const name of ["hive_keychain", "hive", "peakvault"]) delete (window as any)[name];
  });

  it("asks again after a wrong key, and only once for several memos", async () => {
    entered = [keyOf("mallory")];
    await expect(decryptMemo("privateKey", "alice", received("hello"))).rejects.toThrow();
    entered = [keyOf("mallory"), keyOf("alice")];
    expect(await decryptMemo("privateKey", "alice", received("hello"))).toBe("hello");
    expect(await decryptMemo("privateKey", "alice", received("again"))).toBe("again");
    expect(asked).toEqual(["decrypt", "decrypt"]);
  });

  it("reads an old memo with the memo key the account had then", async () => {
    entered = [keyOf("alice"), keyOf("alice", "-old")];
    expect(await decryptMemo("privateKey", "alice", received("new"))).toBe("new");
    expect(await decryptMemo("privateKey", "alice", received("old", "-old"))).toBe("old");
    expect(asked).toEqual(["decrypt", "decrypt"]);
  });

  it("encrypts with the memo key of the sender and no other", async () => {
    entered = [keyOf("mallory")];
    await expect(encryptMemo("privateKey", "alice", "bob", "hi")).rejects.toThrow();
    entered = [keyOf("mallory"), keyOf("alice")];
    const memo = await encryptMemo("privateKey", "alice", "bob", "hi");
    expect(Memo.decode(keyOf("alice"), memo)).toBe("#hi");
    expect(Memo.decode(keyOf("bob"), memo)).toBe("#hi");
  });

  it("checks a key that was entered for the request before", async () => {
    // Deriving a key takes a moment, in which the dialog may be asked for something else.
    window.removeEventListener("ecency-memo-key", dialog);
    const answer = encryptMemo("privateKey", "alice", "bob", "hi").catch((e: Error) => e);
    await vi.waitFor(() => {
      resolveMemoKey(keyOf("mallory").toString());
      expect(getTempMemoKey("alice")).toBeNull();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    resolveMemoKey(keyOf("mallory").toString());
    expect(await answer).toBeInstanceOf(Error);
    expect(getTempMemoKey("alice")).toBeNull();
  });

  it("does not use the key of one account for another", async () => {
    entered = [keyOf("alice")];
    await decryptMemo("privateKey", "alice", received("hello"));
    entered = [keyOf("dave")];
    const memo = await encryptMemo("privateKey", "dave", "bob", "hi");
    expect(Memo.decode(keyOf("dave"), memo)).toBe("#hi");
    expect(asked).toEqual(["decrypt", "encrypt"]);
  });

  it.each(["hivesigner", "keychain"])("asks a user of %s for the key as well", async (loginType) => {
    entered = [keyOf("alice")];
    expect(await decryptMemo(loginType, "alice", received("hello"))).toBe("hello");
    const memo = await encryptMemo(loginType, "alice", "bob", "hi");
    expect(Memo.decode(keyOf("bob"), memo)).toBe("#hi");
  });

  it("leaves it to the extension that the account uses", async () => {
    const wallet = (answer: string) => ({
      requestVerifyKey: vi.fn((_n: string, _m: string, _k: string, done: (r: unknown) => void) =>
        done({ success: true, result: answer })
      )
    });
    Object.assign(window, {
      hive_keychain: wallet("by keychain"),
      hive: { ...wallet("by keeper"), isKeeper: true },
      peakvault: {}
    });
    const prefer = (id: string) =>
      localStorage.setItem("ecency_preferred_hive_extension_by_user", JSON.stringify({ alice: id }));
    prefer("keychain");
    expect(await decryptMemo("keychain", "alice", received("hello"))).toBe("by keychain");
    prefer("hive-keeper");
    expect(await decryptMemo("keychain", "alice", received("hello"))).toBe("by keeper");
    // Peak Vault has no such request.
    prefer("peakvault");
    entered = [keyOf("alice")];
    expect(await decryptMemo("keychain", "alice", received("hello"))).toBe("hello");
  });
});
