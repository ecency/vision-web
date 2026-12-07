import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const rcStats = vi.fn<() => Promise<unknown>>();

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getRcStatsQueryOptions: vi.fn(() => ({ queryKey: ["rc-stats"], queryFn: () => rcStats() })),
  getDynamicPropsQueryOptions: vi.fn(() => ({ queryKey: ["dynamic-props"], queryFn: async () => null })),
  onboardEmail: vi.fn()
}));
vi.mock("@/api/sdk-mutations", () => ({
  useCreateAccountMutation: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useDelegateRcMutation: vi.fn(() => ({ mutateAsync: vi.fn() }))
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

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("InvitedSponsorPage when the RC stats lookup times out", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

  beforeEach(() => {
    vi.clearAllMocks();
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
