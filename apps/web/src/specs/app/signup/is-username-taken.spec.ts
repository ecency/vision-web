import { describe, it, expect, vi } from "vitest";
import type { QueryClient } from "@tanstack/react-query";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountsQueryOptions: vi.fn((names: string[]) => ({ queryKey: ["accounts", ...names] }))
}));

import { isUsernameTaken } from "@/app/signup/_components/is-username-taken";

function clientReturning(impl: () => Promise<unknown>): QueryClient {
  return { fetchQuery: vi.fn(impl) } as unknown as QueryClient;
}

describe("isUsernameTaken", () => {
  it("is true when the account exists", async () => {
    expect(await isUsernameTaken(clientReturning(async () => [{ name: "alice" }]), "alice")).toBe(true);
  });

  it("is false when no account has the name", async () => {
    expect(await isUsernameTaken(clientReturning(async () => []), "alice")).toBe(false);
  });

  it("is undefined, not a rejection, when every node times out", async () => {
    const timeout = Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
    await expect(isUsernameTaken(clientReturning(() => Promise.reject(timeout)), "alice")).resolves.toBeUndefined();
  });
});
