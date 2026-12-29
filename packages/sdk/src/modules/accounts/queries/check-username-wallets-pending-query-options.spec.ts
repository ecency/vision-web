import { QueryClient } from "@tanstack/react-query";
import { beforeEach, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/modules/core", async (original) => ({
  ...(await original<typeof import("@/modules/core")>()),
  getBoundFetch: () => fetchMock
}));

import { checkUsernameWalletsPendingQueryOptions } from "./check-username-wallets-pending-query-options";

const check = (username: string, code?: string) =>
  new QueryClient().fetchQuery(checkUsernameWalletsPendingQueryOptions(username, code));
const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => void fetchMock.mockReset());

it("knows a name that waits for its account also for who is not signed in", async () => {
  answer({ exist: true });
  expect(await check("alice")).toEqual({ exist: true });
  const [url, { body }] = fetchMock.mock.calls[0];
  expect(url).toContain("/private-api/wallets-chkuser");
  expect(JSON.parse(body)).toEqual({ username: "alice" });

  answer({ exist: false });
  expect(await check("bob")).toEqual({ exist: false });
});

it("does not call a name free when nobody answered", async () => {
  answer({ message: "Internal Server Error" }, 500);
  await expect(check("alice")).rejects.toThrow("[SDK][Accounts]");
});

it("does not wait without end for an answer", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new Error("too late")));
  fetchMock.mockImplementation(async (_url, { signal }) => {
    signal?.throwIfAborted();
    return new Response("{}");
  });
  await expect(check("alice")).rejects.toThrow("too late");
  timeout.mockRestore();
});

it("asks nothing without a name", async () => {
  expect(await check("")).toEqual({ exist: false });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("asks for the wallets themselves with the code of the account", async () => {
  answer([{ token: "BTC", address: "bc1", status: 3 }]);
  expect(await check("alice", "code")).toMatchObject({ exist: true, wallets: [{ symbol: "BTC" }] });
  expect(fetchMock.mock.calls[0][0]).toMatch(/\/private-api\/wallets$/);
});
