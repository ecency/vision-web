import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { notifyUnsettledSigning, useSigningHere } from "@/providers/sdk/unsettled-signing";

// An app that was opened to sign never answers this page, so the request stays pending for good.
describe("whether a page still waits for its signature", () => {
  it("does not wait for one that another app was asked for", () => {
    const { result, rerender } = renderHook(({ pending }) => useSigningHere(pending), {
      initialProps: { pending: false }
    });
    rerender({ pending: true });
    expect(result.current).toBe(true);
    act(() => notifyUnsettledSigning([]));
    expect(result.current).toBe(false);
  });

  it("waits again for the next one", () => {
    const { result, rerender } = renderHook(({ pending }) => useSigningHere(pending), {
      initialProps: { pending: true }
    });
    act(() => notifyUnsettledSigning([]));
    rerender({ pending: false });
    rerender({ pending: true });
    expect(result.current).toBe(true);
  });
});
