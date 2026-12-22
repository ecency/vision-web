import React from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18next from "i18next";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({ getPromotedPost: vi.fn(), error: vi.fn(), ensureValidToken: vi.fn() }));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@/utils")),
  ensureValidTokenWithin: h.ensureValidToken
}));
vi.mock("@/features/shared", () => ({ error: h.error }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getPromotedPost: h.getPromotedPost,
  getPostHeaderQueryOptions: () => ({
    queryKey: ["header"],
    queryFn: async () => ({ author: "bob", permlink: "post" })
  })
}));

import { usePreCheckPromote } from "@/api/mutations/pre-check-promote";

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => usePreCheckPromote(() => {}), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  }).result;
}
const check = async () => {
  const result = mount();
  let failure: Error | undefined;
  await act(async () => {
    await result.current.mutateAsync("@bob/post").catch((e) => (failure = e));
  });
  return failure;
};

describe("usePreCheckPromote", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.ensureValidToken.mockResolvedValue("token");
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" }
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it("refuses a promoted post whatever the language", async () => {
    h.getPromotedPost.mockResolvedValue({ author: "bob", permlink: "post" });
    const t = vi.mocked(i18next.t as unknown as (key: string) => string);
    t.mockImplementation((key) =>
      key === "redeem-common.post-promoted-exists" ? "Dieser Inhalt wird bereits beworben" : key
    );
    try {
      expect((await check())?.message).toBe("Dieser Inhalt wird bereits beworben");
    } finally {
      t.mockImplementation((key) => key);
    }
  });

  it("does not pass when the check itself failed", async () => {
    h.getPromotedPost.mockRejectedValue(new Error("Request failed with status 502"));
    expect((await check())?.message).toBe("redeem-common.promoted-check-failed");
    expect(h.error).toHaveBeenCalledTimes(1);
  });

  it("passes a post that is not promoted, asking with a fresh token", async () => {
    h.getPromotedPost.mockResolvedValue("");
    expect(await check()).toBeUndefined();
    expect(h.getPromotedPost).toHaveBeenCalledWith("token", "bob", "post");
  });
});
