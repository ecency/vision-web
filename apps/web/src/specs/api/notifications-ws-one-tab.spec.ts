import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationsWebSocket } from "@/api/notifications-ws-api";

const { info, claimNotice } = vi.hoisted(() => ({ info: vi.fn(), claimNotice: vi.fn() }));
vi.mock("@/features/shared/feedback/feedback-events", () => ({ info }));
vi.mock("@/utils/claim-notice", () => ({ claimNotice }));

beforeEach(() => {
  vi.useFakeTimers();
  info.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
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
