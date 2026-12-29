import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthenticationActions } from "@/core/global-store/modules/authentication-module";
import { getSessionActiveKey, setSessionActiveKey } from "@/utils/session-active-key";
import { getTempMemoKey, setTempMemoKey } from "@/features/shared/memo-key/memo-key-events";
import * as ls from "@/utils/local-storage";

vi.mock("@/core/sentry/lazy-sentry", () => ({
  sentry: { setUser: vi.fn() }
}));

// Shaped like a WIF (base58, 51 chars) so the store's format guard accepts it.
const KEY = "5J" + "activekey".repeat(5) + "abcd";

/**
 * The store always starts with `activeUser: null`, so ClientInit restoring the
 * persisted username on every page load goes through `setActiveUser` too.
 */
function actionsFor(currentUsername: string | null) {
  const state = { activeUser: currentUsername ? ({ username: currentUsername } as any) : null };
  return createAuthenticationActions(
    (patch) => Object.assign(state, patch),
    () => state as any
  );
}

describe("active user changes and the session active key", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("clears on every active-user change, restore included", () => {
    ls.set("active_user", "alice");
    ls.set("user_alice", "x");
    setSessionActiveKey(KEY, "alice");

    // A page load restores the persisted username through here with an empty
    // store. A key held in module memory cannot predate the document, so there
    // is nothing to protect and the clear stays unconditional.
    actionsFor(null).setActiveUser("alice");

    expect(getSessionActiveKey("alice")).toBeNull();
  });

  it("drops the key when switching to another account", () => {
    ls.set("active_user", "alice");
    ls.set("user_alice", "x");
    ls.set("user_bob", "x");
    setSessionActiveKey(KEY, "alice");

    actionsFor("alice").setActiveUser("bob");

    expect(getSessionActiveKey("alice")).toBeNull();
  });

  it("drops the key on logout", () => {
    ls.set("active_user", "alice");
    ls.set("user_alice", "x");
    setSessionActiveKey(KEY, "alice");

    actionsFor("alice").setActiveUser(null);

    expect(getSessionActiveKey("alice")).toBeNull();
  });

  // This tab holds the key, the store of another tab does the rest.
  const elsewhere = async () => {
    vi.resetModules();
    const { createAuthenticationActions: create } = await import(
      "@/core/global-store/modules/authentication-module"
    );
    const state = { activeUser: { username: "alice" } as any };
    return create((patch) => Object.assign(state, patch), () => state as any);
  };

  it("drops the key when another tab logs the account out, though it stays in the list", async () => {
    ls.set("active_user", "alice");
    for (const name of ["alice", "bob"]) ls.set(`user_${name}`, "x");
    setSessionActiveKey(KEY, "alice");
    const other = await elsewhere();

    other.setActiveUser(null);
    expect(getSessionActiveKey("alice")).toBeNull();
    other.setActiveUser("bob");
    expect(getSessionActiveKey("alice")).toBeNull();
    other.setActiveUser("alice");
    expect(getSessionActiveKey("alice")).toBeNull();

    // One that is entered after that is held as ever.
    setSessionActiveKey(KEY, "alice");
    expect(getSessionActiveKey("alice")).toBe(KEY);
  });

  it("keeps the key when another tab only switches, or logs another account out", async () => {
    ls.set("active_user", "alice");
    for (const name of ["alice", "bob"]) ls.set(`user_${name}`, "x");
    setSessionActiveKey(KEY, "alice");
    const other = await elsewhere();

    other.setActiveUser("bob");
    expect(getSessionActiveKey("alice")).toBe(KEY);
    other.setActiveUser(null);
    other.setActiveUser("bob");
    expect(getSessionActiveKey("alice")).toBe(KEY);
  });

  it("forgets the memo key as well", () => {
    for (const next of ["bob", null]) {
      setTempMemoKey("alice", KEY);
      actionsFor("alice").setActiveUser(next);
      expect(getTempMemoKey("alice")).toBeNull();
    }
  });
});
