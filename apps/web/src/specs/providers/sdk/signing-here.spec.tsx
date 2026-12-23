import type { Operation } from "@ecency/sdk";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notifyUnsettledSigning } from "@/providers/sdk/unsettled-signing";
import { useSigningHere } from "@/providers/sdk/use-signing-here";

// An app that was opened to sign never answers this page, so the request stays pending for good.
describe("whether a page still waits for its signature", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const mine = ["transfer", {}] as unknown as Operation;
  const idle = { isPending: false, submittedAt: 0 };
  const sent = () => ({ isPending: true, submittedAt: Date.now() });
  const start = (request: typeof idle) =>
    renderHook(({ request }) => useSigningHere(([name]) => name === "transfer", request, idle), {
      initialProps: { request }
    });

  it("does not wait for one that another app was asked for", () => {
    const { result, rerender } = start(idle);
    expect(result.current).toBe(false);
    rerender({ request: sent() });
    expect(result.current).toBe(true);
    act(() => notifyUnsettledSigning([mine]));
    expect(result.current).toBe(false);
  });

  it("waits for the next try, although the first one never ended", () => {
    const { result, rerender } = start(sent());
    act(() => notifyUnsettledSigning([mine]));
    vi.advanceTimersByTime(1000);
    rerender({ request: sent() });
    expect(result.current).toBe(true);
  });

  it("is not misled by what was handed off before", () => {
    const { result, rerender } = start(idle);
    act(() => notifyUnsettledSigning([mine]));
    vi.advanceTimersByTime(1000);
    rerender({ request: sent() });
    expect(result.current).toBe(true);
  });

  it("still waits when another operation was handed off", () => {
    const { result } = start(sent());
    act(() => notifyUnsettledSigning([["vote", {}] as unknown as Operation]));
    expect(result.current).toBe(true);
  });
});
