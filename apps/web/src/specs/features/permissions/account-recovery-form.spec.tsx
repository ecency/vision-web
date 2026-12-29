import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { AccountRecovery } from "@/app/(dynamicPages)/profile/[username]/permissions/_components/account-recovery";

const state = vi.hoisted(() => ({
  // Accounts the mocked chain lookup reports as existing.
  existing: new Set<string>(),
  // When set, the chain lookup waits on this promise so a test can act mid-request.
  lookupGate: null as Promise<void> | null,
  updateRecovery: vi.fn(async (_payload?: unknown): Promise<unknown> => undefined),
  success: vi.fn(),
  error: vi.fn()
}));

vi.mock("@/utils", () => ({
  getAccessToken: () => "token",
  getSdkAuthContext: () => undefined,
  getUser: () => undefined
}));
vi.mock("@/utils/hs-callback", () => ({ buildHsCallbackUrl: () => "/cb" }));
vi.mock("@/features/shared", () => ({ error: state.error, success: state.success }));
vi.mock("@/features/shared/key-or-hot", () => ({
  KeyOrHot: ({ onKc }: any) => <button onClick={onKc}>sign-with-keychain</button>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountFullQueryOptions: (u: string) => ({
    queryKey: ["acc", u],
    queryFn: async () => ({ name: u, recovery_account: "leo.voter" })
  }),
  getAccountRecoveriesQueryOptions: (u: string) => ({
    queryKey: ["recoveries", u],
    queryFn: async () => [{ email: "someone@example.com" }]
  }),
  getAccountPendingRecoveryQueryOptions: (u: string) => ({
    queryKey: ["pending", u],
    queryFn: async () => null
  }),
  getAccountsQueryOptions: (names: string[]) => ({
    queryKey: ["accounts", ...names],
    queryFn: async () => {
      if (state.lookupGate) {
        await state.lookupGate;
      }
      return names.filter((name) => state.existing.has(name)).map((name) => ({ name }));
    }
  }),
  useAccountUpdateRecovery: (_name: string, _code: string, options: any) => ({
    isPending: false,
    mutateAsync: async (payload: unknown) => {
      try {
        const answer = await state.updateRecovery(payload);
        options.onSuccess?.(answer, payload);
        return answer;
      } catch (e) {
        options.onError?.(e, payload);
        throw e;
      }
    }
  })
}));

describe("AccountRecovery form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.existing = new Set(["melinda010100", "otheruser"]);
    state.lookupGate = null;
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "krk101" },
      username: "krk101"
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  const typeAndSubmit = async (value: string) => {
    const input = await screen.findByDisplayValue("leo.voter");
    fireEvent.change(input, { target: { value } });
    fireEvent.click(await screen.findByRole("button", { name: "g.update" }));
  };

  it("broadcasts the bare name when typed with @ and capitals", async () => {
    renderWithQueryClient(<AccountRecovery />);

    await typeAndSubmit("@Melinda010100");
    fireEvent.click(await screen.findByText("sign-with-keychain"));

    await waitFor(() =>
      expect(state.updateRecovery).toHaveBeenCalledWith({
        type: "keychain",
        key: undefined,
        accountName: "melinda010100"
      })
    );
  });

  it("says that it worked when the account was changed, not when the e-mail was saved", async () => {
    state.existing.add("ecency");
    state.updateRecovery.mockImplementation(async (payload: any) => {
      if (payload.type === "keychain") throw new Error("refused");
    });
    renderWithQueryClient(<AccountRecovery />);
    await typeAndSubmit("ecency");
    const sign = await screen.findByText("sign-with-keychain");
    const types = () => state.updateRecovery.mock.calls.map(([payload]: any) => payload.type);

    fireEvent.click(sign);
    await waitFor(() => expect(state.error).toHaveBeenCalledTimes(1));
    expect(types()).toEqual(["ecency", "keychain"]);
    expect(state.success).not.toHaveBeenCalled();

    // Another try: the e-mail is saved already.
    state.updateRecovery.mockImplementation(async () => undefined);
    fireEvent.click(sign);
    await waitFor(() =>
      expect(state.success.mock.calls).toEqual([["account-recovery.success-message"]])
    );
    expect(types()).toEqual(["ecency", "keychain", "keychain"]);

    // A later change starts over: another account may have taken its place in between.
    fireEvent.click(await screen.findByRole("button", { name: "g.update" }));
    fireEvent.click(await screen.findByText("sign-with-keychain"));
    await waitFor(() => expect(types().slice(3)).toEqual(["ecency", "keychain"]));
  });

  it("shows an error and never opens the sign dialog for an invalid name", async () => {
    renderWithQueryClient(<AccountRecovery />);

    await typeAndSubmit("alice%40bob");

    expect(await screen.findByText("validation.invalid-account-name")).toBeInTheDocument();
    expect(screen.queryByText("sign-with-keychain")).not.toBeInTheDocument();
  });

  it("shows an error and never opens the sign dialog for an account that does not exist", async () => {
    renderWithQueryClient(<AccountRecovery />);

    await typeAndSubmit("nosuchuser");

    expect(await screen.findByText("validation.account-not-found")).toBeInTheDocument();
    expect(screen.queryByText("sign-with-keychain")).not.toBeInTheDocument();
    expect(state.updateRecovery).not.toHaveBeenCalled();
  });

  it("signs the name that was checked, even if the field is edited during the lookup", async () => {
    let release!: () => void;
    state.lookupGate = new Promise<void>((resolve) => (release = resolve));
    renderWithQueryClient(<AccountRecovery />);

    await typeAndSubmit("melinda010100");
    const input = screen.getByDisplayValue("melinda010100");
    await waitFor(() => expect(input).toBeDisabled());

    // An edit sneaking in while the lookup is pending must not change what gets signed.
    fireEvent.change(input, { target: { value: "otheruser" } });
    release();
    fireEvent.click(await screen.findByText("sign-with-keychain"));

    await waitFor(() => expect(state.updateRecovery).toHaveBeenCalled());
    expect(state.updateRecovery).toHaveBeenCalledWith({
      type: "keychain",
      key: undefined,
      accountName: "melinda010100"
    });
    expect(state.updateRecovery).not.toHaveBeenCalledWith(
      expect.objectContaining({ accountName: "otheruser" })
    );
  });
});
