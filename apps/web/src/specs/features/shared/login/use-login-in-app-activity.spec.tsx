import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
  setLogin: vi.fn(),
  recordActivity: vi.fn()
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: h.push, refresh: h.refresh })
}));
vi.mock("@/api/mutations", () => ({
  useHsLoginRefresh: () => ({
    mutateAsync: vi.fn(async () => ({
      username: "alice",
      access_token: "a",
      refresh_token: "r",
      expires_in: 1
    }))
  }),
  useRecordUserActivity: () => ({ mutateAsync: h.recordActivity }),
  useUpdateNotificationsSettings: () => ({ mutateAsync: vi.fn(async () => undefined) })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (pick: (s: Record<string, unknown>) => unknown) =>
    pick({ addUser: vi.fn(), setActiveUser: vi.fn(), setLogin: h.setLogin })
}));

import type { Account } from "@/entities";
import { useLoginInApp } from "@/features/shared/login/hooks/use-login-in-app";

// Only the name is read on this path.
const account = { name: "alice" } as Account;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

// #2223: the login activity is a points reward, not part of signing in. A
// failed activity request used to reject the whole login after the user was
// already added and activated, leaving the dialog open.
describe("useLoginInApp login activity", () => {
  beforeEach(() => {
    localStorage.clear();
    h.refresh.mockClear();
    h.setLogin.mockClear();
    h.recordActivity.mockReset();
  });

  it("completes the login when the activity request fails", async () => {
    h.recordActivity.mockRejectedValue(new Error("Request failed with status 503"));
    const { result } = renderHook(() => useLoginInApp("alice"), { wrapper });

    await expect(result.current("code", null, account)).resolves.toBeUndefined();

    expect(h.recordActivity).toHaveBeenCalledWith({ ty: 20, username: "alice" });
    expect(h.setLogin).toHaveBeenCalledWith(false);
    expect(h.refresh).toHaveBeenCalled();
  });

  it("does not wait for the activity request", async () => {
    h.recordActivity.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useLoginInApp("alice"), { wrapper });

    await result.current("code", null, account);

    expect(h.setLogin).toHaveBeenCalledWith(false);
  });
});
