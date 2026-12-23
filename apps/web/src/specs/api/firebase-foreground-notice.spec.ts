import type { MessagePayload } from "@firebase/messaging";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleMessage } from "@/api/firebase";

const { info } = vi.hoisted(() => ({ info: vi.fn() }));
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

it("is one notice for all open tabs", () => {
  const Notice = vi.fn(function () {});
  vi.stubGlobal("Notification", Notice);
  handleMessage(payload);
  // Every tab gets the push: the browser replaces a notice with the same tag.
  expect(Notice).toHaveBeenCalledWith("New vote", expect.objectContaining({ tag: "v-1" }));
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
