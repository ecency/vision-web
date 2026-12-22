import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const hs = vi.hoisted(() => ({ sendOperation: vi.fn() }));
vi.mock("hivesigner", () => ({ default: hs }));
vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
vi.mock("@/providers/sdk", () => ({ getWebBroadcastAdapter: () => ({}) }));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/utils", () => ({ makeHsCode: async () => "the-code" }));

import { useCreateCommunityByHivesigner } from "@/api/mutations/create-community";

it("the return address from HiveSigner names the account that pays", async () => {
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as never);
  const { result } = renderHook(() => useCreateCommunityByHivesigner(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    )
  });
  await result.current.mutateAsync({
    username: "hive-123456",
    wif: "secret",
    fee: "3.000 HIVE",
    title: "Cats",
    about: "All cats"
  });
  const { callback } = hs.sendOperation.mock.calls[0][1];
  expect(new URL(callback).searchParams.get("creator")).toBe("alice");
});
