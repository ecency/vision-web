import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { User } from "@/entities";

const h = vi.hoisted(() => ({
  active: "alice",
  save: vi.fn(),
  renew: vi.fn(),
  read: vi.fn(),
  deleteUser: vi.fn(),
  setActiveUser: vi.fn()
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: (name: string) => `code-${name}`
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  saveNotificationSetting: h.save,
  hsTokenRenew: h.renew,
  getNotificationSetting: h.read
}));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: h.active }, username: h.active })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (state: object) => unknown) =>
    select({ deleteUser: h.deleteUser, setActiveUser: h.setActiveUser })
}));

const { useDeleteUserFromList } = await import(
  "@/features/shared/login/hooks/use-delete-user-from-list"
);
const {
  getWebNotificationsSettingsQueryOptions,
  isPushTokenDue,
  notificationsRemovalOf,
  rememberNotificationsDevice
} = await import("@/api/notifications-settings");
const { useUpdateNotificationsSettings } = await import(
  "@/api/mutations/notifications/update-notifications-settings"
);
const signedInAgain = (username: string) =>
  rememberNotificationsDevice(username, "push-token", notificationsRemovalOf(username));

const withQuery = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const remove = async (username: string, age = 0) => {
  const user = {
    username,
    accessToken: `code-${username}`,
    refreshToken: `refresh-${username}`,
    expiresIn: 604800,
    tokenObtainedAt: Date.now() - age
  } as User;
  const { result } = renderHook(() => useDeleteUserFromList(user));
  await act(async () => void result.current());
  await waitFor(() => expect(h.deleteUser).toHaveBeenCalledWith(username));
};
const readSettings = (username: string) =>
  (getWebNotificationsSettingsQueryOptions(username).queryFn as unknown as () => Promise<object>)();

beforeEach(() => {
  localStorage.clear();
  h.save.mockReset();
  h.save.mockResolvedValue({});
  h.renew.mockReset();
  h.renew.mockResolvedValue({ access_token: "new-code" });
  h.read.mockReset();
  h.deleteUser.mockReset();
  h.setActiveUser.mockReset();
  localStorage.setItem("ecency_fb-notifications-token", JSON.stringify("push-token"));
});

it("a removed account sends nothing to this browser any more", async () => {
  await remove("bob");
  expect(h.save).toHaveBeenCalledWith("code-bob", "bob", "web", 0, [], "push-token");
  expect(h.setActiveUser).not.toHaveBeenCalled();
});

it("it is removed when that cannot be saved, too", async () => {
  h.save.mockRejectedValue(new Error("offline"));
  await remove("bob");
});

it("it is gone at once, also while its expired token is renewed for that", async () => {
  let renewed: (v: object) => void = () => undefined;
  h.renew.mockImplementation(() => new Promise((resolve) => (renewed = resolve)));
  await remove("bob", 30 * 24 * 3_600_000);
  expect(h.renew).toHaveBeenCalledWith("refresh-bob");
  expect(h.save).not.toHaveBeenCalled();
  await act(async () => renewed({ access_token: "new-code" }));
  expect(h.save).toHaveBeenCalledWith("new-code", "bob", "web", 0, [], "push-token");
});

it("without a push token there is nothing to end", async () => {
  localStorage.clear();
  await remove("bob");
  expect(h.save).not.toHaveBeenCalled();
});

it("the active account is logged out, which ends the push token itself", async () => {
  await remove("alice");
  expect(h.save).not.toHaveBeenCalled();
  expect(h.setActiveUser).toHaveBeenCalledWith(null);
});

it("signed in again it starts as a new one, not with what the removal stored", async () => {
  h.read.mockResolvedValue({ allows_notify: 0, notify_types: null, system: "web", status: 1 });
  expect(await readSettings("bob")).toMatchObject({ deviceToken: "push-token" });
  await remove("bob");
  expect(await readSettings("bob")).toMatchObject({ deviceToken: null });
  signedInAgain("bob");
  expect(await readSettings("bob")).toMatchObject({ deviceToken: "push-token" });
});

it("signed in again before the renewal answers, it keeps what it was given then", async () => {
  let renewed: (v: object) => void = () => undefined;
  h.renew.mockImplementation(() => new Promise((resolve) => (renewed = resolve)));
  await remove("bob", 30 * 24 * 3_600_000);
  signedInAgain("bob");
  await act(async () => renewed({ access_token: "new-code" }));
  expect(h.save).not.toHaveBeenCalled();
});

it("settings that were on their way when it was removed do not keep the messages", async () => {
  let answer: (v: object) => void = () => undefined;
  h.save.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  let renewed: (v: object) => void = () => undefined;
  h.renew.mockImplementation(() => new Promise((resolve) => (renewed = resolve)));
  const { result } = renderHook(() => useUpdateNotificationsSettings(), { wrapper: withQuery });
  act(() => result.current.mutate({ username: "bob", notifyTypes: [1], isEnabled: true }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  await remove("bob", 30 * 24 * 3_600_000);
  await act(async () => answer({ allows_notify: 1, notify_types: [1], system: "web", status: 1 }));
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  await act(async () => renewed({ access_token: "new-code" }));
  expect(h.save).toHaveBeenLastCalledWith("new-code", "bob", "web", 0, [], "push-token");
});

it("a read that ends after the removal does not keep the messages", async () => {
  let answer: (v: object) => void = () => undefined;
  h.read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  let renewed: (v: object) => void = () => undefined;
  h.renew.mockImplementation(() => new Promise((resolve) => (renewed = resolve)));
  const reading = readSettings("bob");
  await remove("bob", 30 * 24 * 3_600_000);
  answer({ allows_notify: 1, notify_types: [1], system: "web", status: 1 });
  await reading;
  await act(async () => renewed({ access_token: "new-code" }));
  expect(h.save).toHaveBeenCalledWith("new-code", "bob", "web", 0, [], "push-token");
});

it("a page that is closed before the end is stored leaves it to the next visit", async () => {
  let saved: (v: object) => void = () => undefined;
  h.save.mockImplementation((_, name) =>
    name === "bob" ? new Promise((resolve) => (saved = resolve)) : Promise.resolve({})
  );
  const due = () => JSON.parse(localStorage.getItem("ecency_fb-notifications-token-due") ?? "[]");
  await remove("bob");
  await waitFor(() => expect(h.save).toHaveBeenCalled());
  // Another account that is ended meanwhile does not hide it.
  await remove("carol");
  expect(due()).toEqual(["bob"]);
  // This page still waits for it and needs no new token.
  expect(isPushTokenDue()).toBe(false);
  await act(async () => saved({}));
  expect(due()).toEqual([]);
  localStorage.setItem("ecency_fb-notifications-token-due", JSON.stringify(["bob"]));
  expect(isPushTokenDue()).toBe(true);
});

it.each([
  ["renewed", () => h.renew.mockRejectedValue(new Error("refused"))],
  ["saved", () => h.save.mockRejectedValue(new Error("offline"))]
])("what could not be %s ends with this browser's token at the next visit", async (_, fail) => {
  fail();
  await remove("bob", 30 * 24 * 3_600_000);
  await waitFor(() => expect(isPushTokenDue()).toBe(true));
});
