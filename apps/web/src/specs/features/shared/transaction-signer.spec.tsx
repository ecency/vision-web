import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { cleanupModalContainers, setupModalContainers } from "@/specs/test-utils";

const sign = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  useSignOperationByKey: () => ({ mutateAsync: sign, isPending: false }),
  useSignOperationByKeychain: () => ({ mutateAsync: sign, isPending: false }),
  useSignOperationByHivesigner: () => ({ mutateAsync: sign })
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/@bob/post" }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared/key-or-hot", () => ({
  KeyOrHot: ({ onKc }: { onKc: () => void }) => <button onClick={onKc}>sign-it</button>
}));

import TransactionSigner from "@/features/shared/transactions/transaction-signer";

const open = (op: unknown) =>
  render(<TransactionSigner show={true} onHide={vi.fn()} operation={btoa(JSON.stringify(op))} />);
const next = () => screen.getByText("g.continue").closest("button")!;

describe("signing an operation linked from a post", () => {
  beforeEach(() => {
    cleanupModalContainers();
    setupModalContainers();
    sign.mockClear();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as never);
  });

  it.each(["account_update", "account_update2", "change_recovery_account", "request_account_recovery", "account_create", "no_such_op"])(
    "does not offer to sign %s",
    (type) => {
      open([type, { account: "alice" }]);
      expect(screen.getByText("transactions.signer-unsupported")).toBeTruthy();
      expect(next().disabled).toBe(true);
    }
  );

  it.each([[null], [[]], [["transfer"]], [["transfer", "x"]], [[["transfer", {}]]]])("calls %j broken", (op) => {
    open(op);
    expect(screen.getByText("transactions.broken-hint")).toBeTruthy();
    expect(next().disabled).toBe(true);
  });

  it("says where the request comes from, shows all of it and signs it", () => {
    open(["transfer", { to: "bob", amount: "1.000 HIVE", memo: "x" }]);
    expect(screen.getByText("transactions.signer-warning")).toBeTruthy();
    const code = document.querySelector("code")!;
    expect(code.className).toContain("whitespace-pre-wrap");
    expect(code.className).toContain("break-all");

    fireEvent.click(next());
    fireEvent.click(screen.getByText("sign-it"));
    expect(sign).toHaveBeenCalledWith({
      operation: ["transfer", { to: "bob", amount: "1.000 HIVE", memo: "x", from: "alice" }]
    });
  });
});
