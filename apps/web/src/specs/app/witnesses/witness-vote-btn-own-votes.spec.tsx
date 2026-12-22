import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithQueryClient } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { WitnessVoteBtn } from "@/app/witnesses/_components/witness-vote-btn";

const vote = vi.fn();
const votes: Record<string, string[]> = { alice: ["own-pick"], bob: ["bobs-pick"] };

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountFullQueryOptions: (name?: string) => ({
    queryKey: ["account", name],
    queryFn: async () => ({ name, witness_votes: votes[name!] }),
    enabled: !!name
  })
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("username=bob") }));
vi.mock("@/api/sdk-mutations", () => ({
  useWitnessVoteMutation: () => ({ mutateAsync: vote, isPending: false })
}));
vi.mock("@/features/shared", () => ({ LoginRequired: (p: { children: unknown }) => p.children }));

// #2298: the page of another account's votes
describe("the witness vote button on another account's page", () => {
  beforeEach(() => {
    vote.mockClear();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "alice" },
      username: "alice"
    } as never);
  });

  it("shows and removes a vote of the signed-in account", async () => {
    renderWithQueryClient(<WitnessVoteBtn witness="own-pick" />);
    await waitFor(() => expect(screen.getByRole("button").getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByRole("button"));
    expect(vote).toHaveBeenCalledWith({ approve: false });
  });

  it("adds a vote only the other account has", async () => {
    renderWithQueryClient(<WitnessVoteBtn witness="bobs-pick" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    fireEvent.click(screen.getByRole("button"));
    expect(vote).toHaveBeenCalledWith({ approve: true });
  });
});
