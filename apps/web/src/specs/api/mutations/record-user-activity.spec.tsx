import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usrActivity } from "@ecency/sdk";

const h = vi.hoisted(() => ({ activeUser: null as { username: string } | null }));

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: h.activeUser })
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getAccessToken: vi.fn((username: string) => `${username}-code`)
}));

import { useRecordUserActivity } from "@/api/mutations/record-user-activity";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

// #2223 review: login calls this hook's mutation from a callback created before
// the new account became active, so the activity was skipped on a first login
// and sent for the previous account on an account switch.
describe("useRecordUserActivity", () => {
  beforeEach(() => {
    vi.mocked(usrActivity).mockReset();
    vi.mocked(usrActivity).mockResolvedValue(undefined);
  });

  it("records for the named account when no account was active", async () => {
    h.activeUser = null;
    const { result } = renderHook(() => useRecordUserActivity(), { wrapper });

    await act(() => result.current.mutateAsync({ ty: 20, username: "alice" }));

    expect(usrActivity).toHaveBeenCalledWith("alice-code", 20, "", "");
  });

  it("records for the named account, not the previously active one", async () => {
    h.activeUser = { username: "bob" };
    const { result } = renderHook(() => useRecordUserActivity(), { wrapper });

    await act(() => result.current.mutateAsync({ ty: 20, username: "alice" }));

    expect(usrActivity).toHaveBeenCalledWith("alice-code", 20, "", "");
  });

  it("records for the active account when none is named", async () => {
    h.activeUser = { username: "bob" };
    const { result } = renderHook(() => useRecordUserActivity(), { wrapper });

    await act(() => result.current.mutateAsync({ ty: 10 }));

    expect(usrActivity).toHaveBeenCalledWith("bob-code", 10, "", "");
  });
});
