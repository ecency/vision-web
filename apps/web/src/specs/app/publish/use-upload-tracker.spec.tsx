import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadTrackerProvider, useUploadTracker } from "@/app/publish/_hooks/use-upload-tracker";

const start = () => renderHook(() => useUploadTracker(), { wrapper: UploadTrackerProvider });

describe("useUploadTracker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each(["markComplete", "markFailed"] as const)(
    "%s ends the wait, drops the upload after a moment and leaves nothing running",
    async (settle) => {
      const { result } = start();
      act(() => result.current.registerUpload("a"));
      act(() => result.current.registerUpload("b"));
      const waiting = result.current.waitForUploads();

      act(() => result.current[settle]("a"));
      act(() => result.current[settle]("b"));
      expect(result.current.hasPendingUploads).toBe(false);
      await act(async () => vi.advanceTimersByTime(100));

      await expect(waiting).resolves.toMatchObject({
        completed: settle === "markComplete" ? 2 : 0,
        failed: settle === "markFailed" ? 2 : 0
      });
      await act(async () => vi.advanceTimersByTime(100));
      expect(result.current.pendingUploads.size).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it.each(["markComplete", "markFailed"] as const)(
    "has no timer left when the page closes right after %s",
    (settle) => {
      const { result, unmount } = start();
      act(() => result.current.registerUpload("a"));
      act(() => result.current[settle]("a"));

      unmount();

      expect(vi.getTimerCount()).toBe(0);
    }
  );
});
