import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  calls: [] as string[],
  finishDelete: undefined as undefined | (() => void),
  holdDelete: false
}));
vi.mock("@/api/firebase", () => ({
  initFirebase: () => undefined,
  listenFCM: () => undefined,
  getFcmToken: async () => {
    h.calls.push("get");
    return "device-token";
  },
  deleteFcmToken: () => {
    h.calls.push("delete");
    return h.holdDelete ? new Promise<void>((resolve) => (h.finishDelete = resolve)) : Promise.resolve();
  }
}));
vi.mock("@firebase/messaging", () => ({ isSupported: async () => true }));
vi.mock("@/api/mutations", () => ({
  useUpdateNotificationsSettings: () => ({ mutateAsync: vi.fn(async () => ({ allows_notify: 1, notify_types: [] })) })
}));
vi.mock("@/api/notifications-ws-api", () => ({
  NotificationsWebSocket: class {
    withActiveUser() { return this; }
    setEnabledNotificationsTypes() { return this; }
    setHasNotifications() { return this; }
    withCallbackOnMessage() { return this; }
    withToggleUi() { return this; }
    setHasUiNotifications() { return this; }
    async connect() {}
    disconnect() {}
  }
}));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@/utils", () => ({ getAccessToken: () => "t", playNotificationSound: vi.fn(), random: vi.fn() }));
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: undefined, refetch: async () => ({ data: { allows_notify: 1, notify_types: [] } }) })
}));
vi.mock("@ecency/sdk", () => ({
  getNotificationsSettingsQueryOptions: () => ({}),
  getNotificationsUnreadCountQueryOptions: () => ({})
}));

import { PushNotificationsProvider } from "@/features/push-notifications";
import * as ls from "@/utils/local-storage";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const as = (username?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: username ? { username } : null, username } as never);

describe("push notifications on this device", () => {
  beforeEach(() => {
    h.calls = [];
    h.holdDelete = false;
    localStorage.clear();
    vi.stubGlobal("Notification", { permission: "granted" });
  });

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

  it("are left alone by a visit without an account, and by a switch of accounts", async () => {
    const switchTo = await mountAs(undefined);
    await switchTo("alice");
    await switchTo("bob");
    expect(h.calls).toEqual(["get", "get"]);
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
});
