import { beforeEach, describe, expect, it, vi } from "vitest";

const broadcastOperations = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useMutation: (options: unknown) => options,
}));
vi.mock("@/modules/core/hive-tx", async (original) => ({
  ...(await original<typeof import("@/modules/core/hive-tx")>()),
  broadcastOperations,
}));

import { PrivateKey, type Operation } from "../../../hive-tx";
import { useSignOperationByKey } from "./sign-operation-by-key";

const PHRASE = "one two three four five six seven eight nine ten eleven twelve";

const sign = (operation: unknown[], keyOrSeed: string) => {
  const { mutationFn } = useSignOperationByKey("alice") as unknown as {
    mutationFn: (v: { operation: Operation; keyOrSeed: string }) => unknown;
  };
  mutationFn({ operation: operation as Operation, keyOrSeed });
  return (broadcastOperations.mock.calls[0][1] as PrivateKey).toString();
};

describe("useSignOperationByKey", () => {
  beforeEach(() => void broadcastOperations.mockReset());

  // The chain takes only the key an operation asks for, not a stronger one.
  it.each([
    ["posting", ["vote", {}]],
    ["active", ["transfer", {}]],
    ["owner", ["change_recovery_account", {}]],
  ] as const)("signs with the %s key of a password of 12 words when the operation needs it", (role, operation) => {
    expect(sign([...operation], PHRASE)).toBe(PrivateKey.fromLogin("alice", PHRASE, role).toString());
  });

  it("signs with the key it is given", () => {
    const wif = PrivateKey.fromSeed("spec").toString();
    expect(sign(["vote", {}], wif)).toBe(wif);
  });
});
