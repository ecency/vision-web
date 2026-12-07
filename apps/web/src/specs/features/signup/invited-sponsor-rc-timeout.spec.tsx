import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient, setupModalContainers, cleanupModalContainers } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const rcStats = vi.fn<() => Promise<unknown>>();

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  // staleTime 0: every tick of the box fetches again, as a stale cache does in the app.
  getRcStatsQueryOptions: vi.fn(() => ({ queryKey: ["rc-stats"], queryFn: () => rcStats(), staleTime: 0 })),
  getDynamicPropsQueryOptions: vi.fn(() => ({ queryKey: ["dynamic-props"], queryFn: async () => null })),
  onboardEmail: vi.fn()
}));
const createAccount = vi.fn(async () => undefined);
const delegateRc = vi.fn(async () => undefined);
vi.mock("@/api/sdk-mutations", () => ({
  useCreateAccountMutation: vi.fn(() => ({ mutateAsync: createAccount, isPending: false })),
  useDelegateRcMutation: vi.fn(() => ({ mutateAsync: delegateRc }))
}));
vi.mock("@/features/shared/feedback", () => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/features/shared/linear-progress", () => ({ LinearProgress: () => null }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  b64uDec: vi.fn(() =>
    JSON.stringify({
      username: "newfriend",
      email: "f@example.com",
      pubkeys: {
        ownerPublicKey: "STMowner",
        activePublicKey: "STMactive",
        postingPublicKey: "STMposting",
        memoPublicKey: "STMmemo"
      }
    })
  )
}));

import { InvitedSponsorPage } from "@/app/signup/invited/[hash]/_page";

const RC_STATS = {
  ops: {
    comment_operation: { avg_cost: 1 },
    vote_operation: { avg_cost: 1 },
    transfer_operation: { avg_cost: 1 },
    custom_json_operation: { avg_cost: 1 }
  }
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("InvitedSponsorPage when the RC stats lookup times out", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

  beforeEach(() => {
    vi.clearAllMocks();
    setupModalContainers();
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "sponsor" },
      username: "sponsor",
      account: { pending_claimed_accounts: 1 },
      isLoading: false,
      isPending: false
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  afterEach(() => {
    process.off("unhandledRejection", onUnhandled);
    cleanupModalContainers();
  });

  const timeout = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
  const createButton = () => screen.getByText("onboard.create-account-hive").closest("button")!;

  it("blocks creating with delegation while the RC lookup is pending", async () => {
    rcStats.mockImplementation(() => new Promise(() => {}));
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    fireEvent.click(screen.getByRole("checkbox"));
    await flush();
    expect(createButton()).toBeDisabled();
  });

  it("an open sign dialog cannot create the account once the RC lookup fails", async () => {
    let failLookup: (e: unknown) => void = () => {};
    rcStats.mockImplementation(() => new Promise((_, reject) => { failLookup = reject; }));
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    fireEvent.click(createButton());
    await flush();
    fireEvent.click(screen.getByRole("checkbox"));
    await flush();
    await act(async () => { failLookup(timeout()); });
    await flush();
    const sign = screen.getAllByText("onboard.sign-header-title")
      .map((el) => el.closest("button"))
      .find((b): b is HTMLButtonElement => !!b)!;
    expect(sign).toBeDisabled();
    fireEvent.click(sign);
    await flush();
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("ignores a late RC answer from before the box was unticked and ticked again", async () => {
    const answers: Array<(v: unknown) => void> = [];
    rcStats.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    const box = screen.getByRole("checkbox");
    fireEvent.click(box); // first lookup starts
    await flush();
    fireEvent.click(box); // unticked while it is pending
    await flush();
    await act(async () => { answers[0](RC_STATS); }); // the old answer lands
    await flush();
    fireEvent.click(box); // ticked again: a second lookup starts and stays pending
    await flush();
    expect(answers.length).toBe(2);
    fireEvent.change(screen.getByPlaceholderText("Enter amount to delegate (Bn)"), { target: { value: "10" } });
    await flush();
    expect(createButton()).toBeDisabled();
  });

  it("creates without delegating when delegation is not ticked", async () => {
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    fireEvent.click(createButton());
    await flush();
    const sign = screen.getAllByText("onboard.sign-header-title")
      .map((el) => el.closest("button"))
      .find((b): b is HTMLButtonElement => !!b)!;
    fireEvent.click(sign);
    await flush();
    await flush();
    expect(createAccount).toHaveBeenCalled();
    expect(delegateRc).not.toHaveBeenCalled();
    expect(rcStats).not.toHaveBeenCalled();
  });

  it("creates and delegates once the RC lookup answers", async () => {
    rcStats.mockResolvedValue(RC_STATS);
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    fireEvent.click(screen.getByRole("checkbox"));
    await flush();
    fireEvent.change(screen.getByPlaceholderText("Enter amount to delegate (Bn)"), { target: { value: "10" } });
    await flush();
    fireEvent.click(createButton());
    await flush();
    const sign = screen.getAllByText("onboard.sign-header-title")
      .map((el) => el.closest("button"))
      .find((b): b is HTMLButtonElement => !!b)!;
    fireEvent.click(sign);
    await flush();
    await flush();
    expect(createAccount).toHaveBeenCalled();
    expect(delegateRc).toHaveBeenCalled();
  });

  it("shows an error, blocks creating with delegation, and leaves no unhandled rejection", async () => {
    rcStats.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("signal timed out"), { name: "TimeoutError" }))
    );
    renderWithQueryClient(<InvitedSponsorPage hash="h" />);
    fireEvent.click(screen.getByRole("checkbox"));
    await flush();
    await flush();
    expect(rcStats).toHaveBeenCalled();
    expect(unhandled).toEqual([]);
    expect(screen.getByText("g.server-error")).toBeInTheDocument();
    expect(screen.getByText("onboard.create-account-hive").closest("button")).toBeDisabled();
  });
});
