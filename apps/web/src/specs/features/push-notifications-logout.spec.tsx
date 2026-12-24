import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  calls: [] as string[],
  finishGet: undefined as undefined | ((token: string) => void),
  holdGet: false,
  connect: vi.fn(async () => undefined),
  register: vi.fn(async () => ({ allows_notify: 1, notify_types: [] })),
  finishDelete: undefined as undefined | (() => void),
  holdDelete: false,
  failDelete: false,
  settingsFail: false,
  deviceToken: undefined as string | undefined,
  end: vi.fn()
}));
vi.mock("@/api/firebase", () => ({
  initFirebase: () => undefined,
  listenFCM: () => undefined,
  getFcmToken: () => {
    h.calls.push("get");
    return h.holdGet ? new Promise<string>((resolve) => (h.finishGet = resolve)) : Promise.resolve("device-token");
  },
  deleteFcmToken: () => {
    h.calls.push("delete");
    if (h.failDelete) return Promise.reject(new Error("offline"));
    return h.holdDelete ? new Promise<void>((resolve) => (h.finishDelete = resolve)) : Promise.resolve();
  }
}));
vi.mock("@firebase/messaging", () => ({ isSupported: async () => true }));
vi.mock("@/api/mutations", () => ({
  useUpdateNotificationsSettings: () => ({ mutateAsync: h.register })
}));
vi.mock("@/api/notifications-ws-api", () => ({
  NotificationsWebSocket: class {
    withActiveUser() { return this; }
    setEnabledNotificationsTypes() { return this; }
    setHasNotifications() { return this; }
    withCallbackOnMessage() { return this; }
    withToggleUi() { return this; }
    setHasUiNotifications() { return this; }
    connect = h.connect;
    disconnect() {}
  }
}));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@/utils", () => ({ getAccessToken: () => "t", playNotificationSound: vi.fn(), random: vi.fn(), getValidTokenOf: async () => "t" }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined, 
    // A failed read does not throw: it hands back what the query started with.
    refetch: async () =>
      h.settingsFail
        ? { isError: true, data: { allows_notify: 0, notify_types: [] } }
        : { isError: false, data: { allows_notify: 1, notify_types: [], deviceToken: h.deviceToken } }
  })
}));
vi.mock("@ecency/sdk", () => ({
  saveNotificationSetting: h.end,
  getNotificationsSettingsQueryOptions: () => ({}),
  getNotificationsUnreadCountQueryOptions: () => ({})
}));

import { PushNotificationsProvider } from "@/features/push-notifications";
import { endNotifications } from "@/api/notifications-settings";
import * as ls from "@/utils/local-storage";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const as = (username?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: username ? { username } : null, username } as never);

describe("push notifications on this device", () => {
  beforeEach(() => {
    h.calls = [];
    h.holdDelete = false;
    h.failDelete = false;
    h.settingsFail = false;
    h.deviceToken = undefined;
    h.holdGet = false;
    h.register.mockReset().mockResolvedValue({ allows_notify: 1, notify_types: [] });
    h.connect.mockClear();
    h.end.mockReset();
    localStorage.clear();
    vi.stubGlobal("Notification", { permission: "granted" });
  });

  const aDayLater = () => {
    const later = Date.now() + 25 * 3_600_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
  };
  afterEach(() => void vi.restoreAllMocks());

  async function mountAs(username?: string) {
    as(username);
    const view = render(<PushNotificationsProvider />);
    await settle();
    return async (next?: string) => {
      as(next);
      view.rerender(<PushNotificationsProvider />);
      await settle();
    };
  }

  it("stop at logout", async () => {
    const switchTo = await mountAs("alice");
    expect(ls.get("fb-notifications-token")).toBe("device-token");
    await switchTo(undefined);
    expect(h.calls).toEqual(["get", "delete"]);
    expect(ls.get("fb-notifications-token")).toBeNull();
  });

  it("are stopped by the next visit when they could not be at logout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const switchTo = await mountAs("alice");
    h.failDelete = true;
    await switchTo(undefined);
    expect(ls.get("fb-notifications-token")).toBe("device-token");

    h.failDelete = false;
    cleanup();
    await mountAs(undefined);
    expect(h.calls).toEqual(["get", "delete", "delete"]);
    expect(ls.get("fb-notifications-token")).toBeNull();
  });

  it("set nothing up at logout when they were never allowed", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    ls.set("fb-notifications-token", "alice-web");
    await mountAs(undefined);
    expect(h.calls).toEqual([]);
    expect(ls.get("fb-notifications-token")).toBeNull();
  });

  it("do not hold up the next login when the old token cannot be deleted", async () => {
    vi.useFakeTimers();
    const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    h.holdDelete = true;
    ls.set("fb-notifications-token", "old");
    as(undefined);
    const view = render(<PushNotificationsProvider />);
    await tick(0);
    as("bob");
    view.rerender(<PushNotificationsProvider />);
    await tick(5000);
    vi.useRealTimers();
    // Not a token the pending deletion would end: the page's own connection.
    expect(h.calls).toEqual(["delete"]);
    expect(h.connect).toHaveBeenCalledTimes(1);
    h.finishDelete!();
    await settle();

    h.holdDelete = false;
    cleanup();
    await mountAs("bob");
    expect(h.calls).toEqual(["delete", "get"]);
    expect(ls.get("fb-notifications-token")).toBe("device-token");
  });

  it("wait for every pending deletion, not only the last one", async () => {
    vi.useFakeTimers();
    const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    ls.set("fb-notifications-token", "old");
    h.holdDelete = true;
    as(undefined);
    const view = render(<PushNotificationsProvider />);
    const switchTo = async (name: string | undefined, ms: number) => {
      as(name);
      view.rerender(<PushNotificationsProvider />);
      await tick(ms);
    };
    await tick(0);
    await switchTo("bob", 5000);
    h.holdDelete = false;
    await switchTo(undefined, 0);
    await switchTo("carol", 5000);
    vi.useRealTimers();
    expect(h.calls).toEqual(["delete", "delete"]);
  });

  it("register again at the next visit when the server could not be told", async () => {
    h.register.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await mountAs("alice");
    cleanup();
    // Not on every page: each refusal shows the reader an error.
    await mountAs("alice");
    expect(h.register).toHaveBeenCalledTimes(1);
    cleanup();
    aDayLater();
    await mountAs("alice");
    expect(h.register).toHaveBeenCalledTimes(2);
    cleanup();
    await mountAs("alice");
    expect(h.register).toHaveBeenCalledTimes(2);
  });


  it("register again after a failure, though the same account's earlier answer came late", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer!: (v: never) => void;
    h.register.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const switchTo = await mountAs("alice");
    await switchTo(undefined);
    h.register.mockRejectedValueOnce(new Error("offline"));
    await switchTo("alice");
    answer({ allows_notify: 1, notify_types: [] } as never);
    await settle();
    cleanup();
    aDayLater();
    await mountAs("alice");
    expect(h.register).toHaveBeenCalledTimes(3);
  });

  it("are registered for the next account at once, whatever failed for the last", async () => {
    h.register.mockRejectedValueOnce(new Error("down"));
    await mountAs("alice");
    cleanup();
    await mountAs("bob");
    expect(h.register).toHaveBeenCalledTimes(2);
  });

  it("are not registered as off when the settings could not be read", async () => {
    h.settingsFail = true;
    await mountAs("alice");
    expect(h.register).not.toHaveBeenCalled();
    cleanup();
    h.settingsFail = false;
    await mountAs("alice");
    expect(h.register).toHaveBeenCalledWith(expect.objectContaining({ isEnabled: true }));
  });

  it("are left alone by a visit without an account, and by a switch of accounts", async () => {
    const switchTo = await mountAs(undefined);
    await switchTo("alice");
    await switchTo("bob");
    expect(h.calls).toEqual(["get", "get"]);
  });

  it("are not set up for an account that logged out while they were starting", async () => {
    h.holdGet = true;
    const switchTo = await mountAs("alice");
    await switchTo(undefined);
    h.finishGet!("device-token");
    await settle();
    expect(h.register).not.toHaveBeenCalled();
    expect(ls.get("fb-notifications-token")).toBeNull();
  });

  it("ask for a new token at the next login only after the old one is gone", async () => {
    const switchTo = await mountAs("alice");
    h.holdDelete = true;
    await switchTo(undefined);
    await switchTo("bob");
    expect(h.calls).toEqual(["get", "delete"]);
    h.finishDelete!();
    await settle();
    expect(h.calls).toEqual(["get", "delete", "get"]);
    expect(ls.get("fb-notifications-token")).toBe("device-token");
  });

  it("replaces the token when a removed account's messages could not be ended", async () => {
    ls.set("fb-notifications-token", "device-token");
    ls.set("fb-notifications-token-due", ["bob"]);
    as("alice");
    render(<PushNotificationsProvider>{null}</PushNotificationsProvider>);
    await settle();
    expect(h.calls).toEqual(["delete", "get"]);
    expect(h.register).toHaveBeenCalledTimes(1);
    expect(ls.get("fb-notifications-token-due")).toBeNull();
    cleanup();
    render(<PushNotificationsProvider>{null}</PushNotificationsProvider>);
    await settle();
    expect(h.calls).toEqual(["delete", "get", "get"]);
  });

  it.each(["answers", "fails"])("are registered again once their end %s", async (outcome) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    ls.set("fb-notifications-token", "device-token");
    let finish = () => {};
    h.end.mockReturnValueOnce(
      new Promise<void>((resolve, reject) => {
        finish = outcome === "fails" ? () => reject(new Error("offline")) : resolve;
      })
    );
    endNotifications({ username: "alice" } as never).catch(() => {});
    await settle();
    expect(h.end).toHaveBeenCalledTimes(1);
    h.deviceToken = "alice-web";
    await mountAs("alice");
    expect(h.register).not.toHaveBeenCalled();
    finish();
    await settle();
    expect(h.register).toHaveBeenCalledTimes(1);
  });

  describe("a replaced token that could not be registered", () => {
    beforeEach(() => {
      ls.set("fb-notifications-token", "device-token");
      ls.set("fb-notifications-token-due", ["bob"]);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      // As the real read has it for an account without a record of this token.
      h.deviceToken = "alice-web";
    });

    it("is registered at the next visit", async () => {
      h.register.mockRejectedValueOnce(new Error("offline"));
      await mountAs("alice");
      expect(h.register).toHaveBeenCalledTimes(1);
      cleanup();
      await mountAs("alice");
      expect(h.register).toHaveBeenCalledTimes(2);
    });

    it("waits a day when the old one is still there", async () => {
      h.failDelete = true;
      h.register.mockRejectedValue(new Error("refused"));
      await mountAs("alice");
      cleanup();
      await mountAs("alice");
      expect(h.register).toHaveBeenCalledTimes(1);
    });

    it("leaves the mark of the next account alone", async () => {
      let refuse = (_: Error) => {};
      h.register.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
      const switchTo = await mountAs("alice");
      h.register.mockRejectedValue(new Error("refused"));
      await switchTo("bob");
      expect(ls.get("fb-notifications-unregistered")).toMatch(/^bob /);
      refuse(new Error("offline"));
      await settle();
      expect(ls.get("fb-notifications-unregistered")).toMatch(/^bob /);
    });
  });
});
