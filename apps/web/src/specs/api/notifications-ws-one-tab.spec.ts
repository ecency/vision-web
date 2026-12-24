import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationsWebSocket } from "@/api/notifications-ws-api";

const { info, claimNotice } = vi.hoisted(() => ({ info: vi.fn(), claimNotice: vi.fn() }));
vi.mock("@/features/shared/feedback/feedback-events", () => ({ info }));
vi.mock("@/utils/claim-notice", () => ({ claimNotice }));

beforeEach(() => {
  vi.useFakeTimers();
  info.mockReset();
  claimNotice.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  [true, 1],
  [false, 0]
])("a tab that claimed the notice (%s) shows it %i times", async (isMine, times) => {
  claimNotice.mockResolvedValue(isMine);
  const refresh = vi.fn();
  const ws = new NotificationsWebSocket().setHasNotifications(true).withCallbackOnMessage(refresh);
  const data = JSON.stringify({ type: "follow", source: "bob", target: "alice", extra: {} });
  await (
    ws as unknown as { onMessageReceive(e: { data: string }): Promise<void> }
  ).onMessageReceive({ data });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(claimNotice).toHaveBeenCalledWith(data);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(info).toHaveBeenCalledTimes(times);
});

const receive = (refresh: () => Promise<void>) => {
  const ws = new NotificationsWebSocket().setHasNotifications(true).withCallbackOnMessage(refresh);
  const data = JSON.stringify({ type: "follow", source: "bob", target: "alice", extra: {} });
  void (ws as unknown as { onMessageReceive(e: { data: string }): Promise<void> }).onMessageReceive(
    {
      data
    }
  );
};

it("a tab claims at once, not when its own count has been read", async () => {
  claimNotice.mockResolvedValue(true);
  receive(() => new Promise(() => undefined));
  await vi.advanceTimersByTimeAsync(0);
  expect(claimNotice).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(info).toHaveBeenCalledTimes(1);
});

it.each([
  ["denied", 0],
  ["granted", 1]
])("a hidden tab with the permission %s claims %i times", async (permission, times) => {
  claimNotice.mockResolvedValue(false);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  vi.stubGlobal("Notification", { permission });
  receive(async () => undefined);
  await vi.advanceTimersByTimeAsync(1000);
  expect(claimNotice).toHaveBeenCalledTimes(times);
});
