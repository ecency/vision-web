import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { User } from "@/entities";

const h = vi.hoisted(() => ({
  active: "alice",
  save: vi.fn(),
  read: vi.fn(),
  deleteUser: vi.fn(),
  setActiveUser: vi.fn()
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  getAccessToken: (name: string) => `code-${name}`,
  ensureValidTokenWithin: async (name: string) => `code-${name}`
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  saveNotificationSetting: h.save,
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
const { getWebNotificationsSettingsQueryOptions, rememberNotificationsDevice } = await import(
  "@/api/notifications-settings"
);

const remove = async (username: string) => {
  const { result } = renderHook(() => useDeleteUserFromList({ username } as User));
  await act(async () => void result.current());
  await waitFor(() => expect(h.deleteUser).toHaveBeenCalledWith(username));
};
const readSettings = (username: string) =>
  (getWebNotificationsSettingsQueryOptions(username).queryFn as unknown as () => Promise<object>)();

beforeEach(() => {
  localStorage.clear();
  h.save.mockReset();
  h.save.mockResolvedValue({});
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
  rememberNotificationsDevice("bob", "push-token");
  expect(await readSettings("bob")).toMatchObject({ deviceToken: "push-token" });
});
