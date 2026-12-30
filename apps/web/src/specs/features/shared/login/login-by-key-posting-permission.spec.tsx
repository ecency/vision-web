import { act, renderHook } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { expect, it, vi } from "vitest";
import { createTestQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ grant: vi.fn(async (_payload: object) => ({})), readNow: vi.fn() }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: (username: string) => ({ queryKey: ["account", username], queryFn: h.readNow }),
  useGrantPostingPermission: () => ({ mutateAsync: h.grant })
}));
vi.mock("@/features/shared", () => ({ error: vi.fn() }));
vi.mock("@/features/shared/login/hooks/use-login-in-app", () => ({ useLoginInApp: () => vi.fn() }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "code"),
  makeHsCode: vi.fn(async () => "code")
}));

import { PrivateKey } from "@ecency/sdk";
import { useLoginByKey } from "@/features/shared/login/hooks/use-login-by-key";

it("gives the posting permission on top of the account as it is now", async () => {
  const key = PrivateKey.fromLogin("alice", "secret", "active");
  const auth = (...keys: string[]) => ({
    weight_threshold: 1,
    account_auths: [],
    key_auths: keys.map((name) => [name, 1])
  });
  const account = (posting: string) => ({
    name: "alice",
    owner: auth("STMowner"),
    active: auth(key.createPublic().toString()),
    posting: auth(posting),
    memo_key: `memo-${posting}`,
    json_metadata: ""
  });
  // The posting key was changed elsewhere since this page read the account.
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(["account", "alice"], account("leaked"));
  h.readNow.mockResolvedValue(account("new"));

  const { result } = renderHook(() => useLoginByKey("alice", key.toString(), true), {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  });
  await act(async () => void (await result.current.mutateAsync(undefined).catch(() => {})));

  expect(h.grant).toHaveBeenCalledTimes(1);
  expect(h.grant.mock.calls[0][0]).toMatchObject({ currentPosting: auth("new"), memoKey: "memo-new" });
});
