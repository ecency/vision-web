import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

type Row = { allows_notify: number; notify_types: number[] | null };

// The server: one row per account and device token, 404 for one it does not
// have, and no types kept for a row that is off.
const h = vi.hoisted(() => ({
  rows: new Map<string, { allows_notify: number; notify_types: number[] | null }>(),
  saves: [] as { username: string; token: string; allows_notify: number; notify_types: number[] }[],
  readStatus: 200,
  failSaves: false,
  held: undefined as Promise<void> | undefined,
  fcmToken: "device:one",
  setCurrency: vi.fn(async (_currency: string) => undefined),
  error: vi.fn()
}));

vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
vi.mock("@/api/firebase", () => ({
  initFirebase: () => undefined,
  listenFCM: () => undefined,
  getFcmToken: async () => h.fcmToken,
  deleteFcmToken: async () => undefined
}));
vi.mock("@firebase/messaging", () => ({ isSupported: async () => true }));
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
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils")),
  getAccessToken: (name: string) => (name ? "code" : ""),
  getRefreshToken: () => "refresh",
  ensureValidToken: async () => "code",
  playNotificationSound: vi.fn(),
  random: vi.fn()
}));
vi.mock("@/core/hooks", async () => ({
  useActiveAccount: (await import("@/core/hooks/use-active-account")).useActiveAccount
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (pick: (s: Record<string, unknown>) => unknown) =>
    pick(new Proxy({}, { get: (_, key) => (key === "setCurrency" ? h.setCurrency : /^(set|toggle|add|delete)/.test(String(key)) ? vi.fn() : "") }))
}));
vi.mock("@/api/queries", () => ({ useClientTheme: () => ["day", vi.fn()] }));
vi.mock("@/api/mutations", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/api/mutations/notifications")),
  useHsLoginRefresh: () => ({
    mutateAsync: async () => ({ username: "alice", access_token: "a", refresh_token: "r", expires_in: 1 })
  }),
  useRecordUserActivity: () => ({ mutateAsync: async () => undefined })
}));
vi.mock("@/features/shared", () => ({ error: h.error, success: vi.fn() }));
vi.mock("@/api/sdk-mutations", () => ({
  useMarkNotificationsMutation: () => ({ mutateAsync: vi.fn() }),
  useSetLastReadMutation: () => ({ mutate: vi.fn() })
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}));

import type { Account } from "@/entities";
import { Preferences } from "@/app/(dynamicPages)/profile/[username]/settings/_preferences";
import { PushNotificationsProvider } from "@/features/push-notifications";
import { useLoginInApp } from "@/features/shared/login/hooks/use-login-in-app";
import { useUserSelect } from "@/features/shared/login/hooks/use-user-select";
import { NotificationsActions } from "@/features/shared/notifications/notifications-actions";
import * as ls from "@/utils/local-storage";

const TOKEN_KEY = "fb-notifications-token";
const VOTES = "notifications.type-rvotes";
const MENTIONS = "notifications.type-mentions";

const row = (username: string, token: string) => h.rows.get(`${username} ${token}`);
const setRow = (username: string, token: string, value: Row) => h.rows.set(`${username} ${token}`, value);
const wait = (ms = 0) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
const settle = async () => {
  for (let i = 0; i < 5; i++) await wait();
};
const as = (username?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: username ? { username } : null, username } as never);

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

beforeEach(() => {
  localStorage.clear();
  h.rows.clear();
  h.saves = [];
  h.readStatus = 200;
  h.failSaves = false;
  h.held = undefined;
  h.fcmToken = "device:one";
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000, refetchOnMount: false } }
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("Notification", { permission: "granted" });
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const key = `${body.username} ${body.token}`;
    if (String(url).endsWith("/detail-device")) {
      if (h.readStatus !== 200) return reply(h.readStatus, {});
      const found = h.rows.get(key);
      return found ? reply(200, { system: "web", status: 1, ...found }) : reply(404, {});
    }
    if (String(url).endsWith("/register-device")) {
      if (h.failSaves) return reply(500, {});
      if (h.held) await h.held;
      h.saves.push(body);
      const saved = {
        allows_notify: body.allows_notify,
        notify_types: body.allows_notify ? body.notify_types : null
      };
      h.rows.set(key, saved);
      return reply(200, { system: "web", status: 1, ...saved });
    }
    return reply(200, { count: 0 });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openSettings(username = "alice") {
  as(username);
  const view = render(<NotificationsActions />, { wrapper });
  await settle();
  fireEvent.click(view.container.querySelectorAll(".list-action")[2]);
  await settle();
  return view;
}
const toggle = (label: string) => screen.getByText(label).closest("[role=switch]") as HTMLElement;
const isOn = (label: string) => toggle(label).getAttribute("aria-checked") === "true";

describe("settings that were not read", () => {
  it("are not saved by a login", async () => {
    ls.set(TOKEN_KEY, "device:one");
    h.readStatus = 500;
    as("alice");
    const { result } = renderHook(() => useLoginInApp("alice"), { wrapper });
    await act(() => result.current("code", null, { name: "alice" } as Account));
    await settle();
    expect(h.saves).toEqual([]);
  });

  it("are not saved by a switch of accounts", async () => {
    ls.set(TOKEN_KEY, "device:one");
    h.readStatus = 500;
    as("alice");
    const { result } = renderHook(() => useUserSelect({ username: "alice" } as never), { wrapper });
    await act(() => result.current.mutateAsync());
    await settle();
    expect(h.saves).toEqual([]);
  });

  it("cannot be changed in the notifications menu", async () => {
    h.readStatus = 500;
    await openSettings();
    fireEvent.click(toggle(MENTIONS));
    await wait(700);
    expect(h.saves).toEqual([]);
  });

  it("cannot be changed in the preferences", async () => {
    h.readStatus = 500;
    as("alice");
    render(<Preferences />, { wrapper });
    await settle();
    expect(screen.getAllByRole("combobox")[0]).toHaveProperty("disabled", true);
  });
});

describe("another currency", () => {
  it("says so when it could not be set", async () => {
    h.setCurrency.mockRejectedValueOnce(new Error("no rate"));
    as("alice");
    render(<Preferences />, { wrapper });
    await settle();
    fireEvent.change(screen.getAllByRole("combobox")[1], { target: { value: "eur" } });
    await settle();
    expect(h.setCurrency).toHaveBeenCalledWith("eur");
    expect(h.error.mock.calls[0]?.[0]).toBe("no rate");
  });
});

describe("without browser push", () => {
  it("notifications can be turned off", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [1, 2] });
    as("alice");
    render(<Preferences />, { wrapper });
    await settle();
    await wait();
    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "0" } });
    await settle();
    expect(row("alice", "alice-web")?.allows_notify).toBe(0);
    expect(screen.getAllByRole("combobox")[0]).toHaveProperty("value", "0");
  });
});

describe("the device record", () => {
  it("shown is the one that is saved", async () => {
    ls.set(TOKEN_KEY, "device:one");
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [1, 2, 3] });
    setRow("alice", "device:one", { allows_notify: 1, notify_types: [2, 3] });
    await openSettings();
    expect(isOn(VOTES)).toBe(false);
    expect(isOn(MENTIONS)).toBe(true);
    fireEvent.click(toggle(VOTES));
    await wait(700);
    expect(row("alice", "device:one")?.notify_types?.map(Number).sort()).toEqual([1, 2, 3]);
    expect(h.saves.map((s) => s.token)).toEqual(["device:one"]);
  });

  it("is never the page record of another account", async () => {
    ls.set(TOKEN_KEY, "bob-web");
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [1, 2] });
    await openSettings();
    fireEvent.click(toggle(VOTES));
    await wait(700);
    expect(h.saves.map((s) => s.token)).toEqual(["alice-web"]);
  });

  it("starts from what was chosen before this browser had push", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2] });
    as("alice");
    render(<PushNotificationsProvider />, { wrapper });
    await settle();
    expect(row("alice", "device:one")).toEqual({ allows_notify: 1, notify_types: [2] });
  });

  it("is made for each account that uses this browser", async () => {
    setRow("alice", "device:one", { allows_notify: 1, notify_types: [1] });
    setRow("bob", "bob-web", { allows_notify: 0, notify_types: null });
    ls.set(TOKEN_KEY, "device:one");
    as("alice");
    const view = render(<PushNotificationsProvider />, { wrapper });
    await settle();
    expect(h.saves).toEqual([]);
    as("bob");
    view.rerender(<PushNotificationsProvider />);
    await settle();
    expect(row("bob", "device:one")?.allows_notify).toBe(0);
  });

  it("is made with everything on for an account that never chose", async () => {
    as("alice");
    render(<PushNotificationsProvider />, { wrapper });
    await settle();
    expect(row("alice", "device:one")?.allows_notify).toBe(1);
    expect(row("alice", "device:one")?.notify_types?.length).toBeGreaterThan(10);
  });

  // The notices inside the page need no push permission.
  it("is made without push for an account that never chose", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    as("alice");
    render(<PushNotificationsProvider />, { wrapper });
    await settle();
    expect(row("alice", "alice-web")?.allows_notify).toBe(1);
    expect(h.saves.length).toBe(1);
  });

  it("is left alone without push when the account chose off", async () => {
    vi.stubGlobal("Notification", { permission: "denied" });
    setRow("alice", "alice-web", { allows_notify: 0, notify_types: null });
    as("alice");
    render(<PushNotificationsProvider />, { wrapper });
    await settle();
    expect(h.saves).toEqual([]);
  });

  it("stays off after a logout and a login with a new token", async () => {
    ls.set(TOKEN_KEY, "device:one");
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [1, 2] });
    setRow("alice", "device:one", { allows_notify: 0, notify_types: null });
    as("alice");
    const view = render(<PushNotificationsProvider />, { wrapper });
    await settle();
    as(undefined);
    view.rerender(<PushNotificationsProvider />);
    await settle();
    expect(ls.get(TOKEN_KEY)).toBeNull();
    h.fcmToken = "device:two";
    client.clear();
    as("alice");
    view.rerender(<PushNotificationsProvider />);
    await settle();
    expect(row("alice", "device:two")?.allows_notify).toBe(0);
  });
});

describe("one type in the notifications menu", () => {
  it("leaves the others as they are", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2, 3, 19] });
    await openSettings();
    fireEvent.click(toggle(VOTES));
    await wait(700);
    expect(h.saves).toHaveLength(1);
    expect(h.saves[0].notify_types).toEqual([2, 3, 19, 1]);
    expect(isOn(VOTES)).toBe(true);
    expect(isOn(MENTIONS)).toBe(true);
  });

  it("is saved together with a second one changed at once", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2, 3] });
    await openSettings();
    fireEvent.click(toggle(VOTES));
    fireEvent.click(toggle(MENTIONS));
    await wait(700);
    expect(h.saves.map((s) => s.notify_types)).toEqual([[3, 1]]);
  });

  it("is not saved by only opening the menu", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2, 3] });
    await openSettings();
    await wait(700);
    expect(h.saves).toEqual([]);
  });

  it("goes back when it could not be saved", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2] });
    await openSettings();
    h.failSaves = true;
    fireEvent.click(toggle(VOTES));
    expect(isOn(VOTES)).toBe(true);
    await wait(700);
    expect(isOn(VOTES)).toBe(false);
  });
});

describe("a save that waits for another", () => {
  const hold = () => {
    let release = () => {};
    h.held = new Promise<void>((resolve) => (release = resolve));
    return async () => {
      h.held = undefined;
      release();
      await settle();
    };
  };

  it("goes to the account that made it", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [1] });
    setRow("bob", "bob-web", { allows_notify: 1, notify_types: [3] });
    as("alice");
    const view = render(<Preferences />, { wrapper });
    await settle();
    const release = hold();
    const choose = (value: string) =>
      fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value } });
    choose("0");
    await wait();
    choose("0");
    await wait();
    as("bob");
    view.rerender(<Preferences />);
    await settle();
    await release();
    expect(h.saves.map((s) => s.username)).toEqual(["alice", "alice"]);
    expect(row("bob", "bob-web")).toEqual({ allows_notify: 1, notify_types: [3] });
    expect(screen.getAllByRole("combobox")[0]).toHaveProperty("value", "1");
  });

  it("does not drop a switch flipped back to what is being saved", async () => {
    setRow("alice", "alice-web", { allows_notify: 1, notify_types: [2] });
    await openSettings();
    const release = hold();
    fireEvent.click(toggle(VOTES)); // on
    await wait(600);
    fireEvent.click(toggle(VOTES)); // off
    await wait(600);
    fireEvent.click(toggle(VOTES)); // on again
    await release();
    expect(isOn(VOTES)).toBe(true);
    await wait(700);
    expect(isOn(VOTES)).toBe(true);
    expect(row("alice", "alice-web")?.notify_types).toContain(1);
  });
});
