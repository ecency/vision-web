import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options
}));

import { EcencyWalletCurrency } from "../../enums";
import { useCheckWalletExistence } from "./check-wallet-existence";

afterEach(() => void vi.unstubAllGlobals());

const isFree = (body: unknown, status = 200) => {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));
  const { mutationFn } = useCheckWalletExistence() as unknown as {
    mutationFn: (v: { address: string; currency: EcencyWalletCurrency }) => Promise<boolean>;
  };
  return mutationFn({ address: "0x1", currency: EcencyWalletCurrency.ETH });
};

it("tells an address that is used from one that is not", async () => {
  expect(await isFree([])).toBe(true);
  expect(await isFree([{ username: "alice" }])).toBe(false);
});

it.each([
  ["an error of the service", { message: "Internal Server Error" }, 500],
  ["an answer that is no list", { message: "try later" }, 200],
  ["a refused request with a list", [], 429]
])("does not take %s for a used address", async (_name, body, status) => {
  await expect(isFree(body, status)).rejects.toThrow("[SDK][Wallets]");
});
