import type { MessagePayload } from "@firebase/messaging";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleMessage, listenFCM } from "@/api/firebase";

const { info, claimNotice, onMessage } = vi.hoisted(() => ({
  info: vi.fn(),
  claimNotice: vi.fn(),
  onMessage: vi.fn()
}));
vi.mock("@/utils/claim-notice", () => ({ claimNotice }));
vi.mock("@firebase/messaging", () => ({ onMessage }));
vi.mock("@/features/shared/feedback/feedback-events", () => ({ info }));

const payload = {
  notification: { title: "New vote", body: "@bob voted", image: "https://e.com/a.png" },
  data: { id: "v-1", type: "follow", source: "bob", target: "alice" }
} as unknown as MessagePayload;

beforeEach(() => {
  info.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("is shown by one of the open tabs, and every tab hears of it", async () => {
  const Notice = vi.fn(function () {});
  vi.stubGlobal("Notification", Notice);
  const heard = vi.fn();
  for (const isShown of [true, false]) {
    claimNotice.mockResolvedValueOnce(isShown);
    listenFCM(heard);
    await onMessage.mock.lastCall![1](payload);
    expect(heard).toHaveBeenLastCalledWith(payload, isShown);
  }
  expect(claimNotice).toHaveBeenCalledWith("v-1");
  expect(Notice).toHaveBeenCalledTimes(1);
  expect(info).not.toHaveBeenCalled();
});

it("is shown in the page where a page may not open a notice", () => {
  vi.stubGlobal(
    "Notification",
    vi.fn(function () {
      throw new TypeError("Illegal constructor");
    })
  );
  handleMessage(payload);
  expect(info).toHaveBeenCalledWith("@bob voted", expect.stringContaining("/@bob"));
});
