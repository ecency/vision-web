import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient, setupModalContainers } from "@/specs/test-utils";
import { ProposalVotes } from "@/app/proposals/_components/proposal-votes";
import type { Proposal } from "@/entities";

const node = vi.hoisted(() => ({
  pages: [] as { voter: string; hp: number }[][],
  /** the page that no node answers */
  broken: -1,
  asked: 0
}));

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: () => null,
  ProfilePopover: ({ entry }: { entry: { author: string } }) => <b data-testid="voter">{entry.author}</b>,
  UserAvatar: () => null
}));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<typeof import("@ecency/sdk")>("@ecency/sdk");
  return {
    ...actual,
    getDynamicPropsQueryOptions: () => ({
      queryKey: ["spec", "props"],
      queryFn: () => ({ ...actual.DEFAULT_DYNAMIC_PROPS, hivePerMVests: 1 })
    }),
    getProposalVotesInfiniteQueryOptions: () => ({
      queryKey: ["spec", "votes"],
      retry: false,
      initialPageParam: 0,
      queryFn: async ({ pageParam }: { pageParam: number }) => {
        node.asked++;
        if (pageParam === node.broken) throw new Error("no node answers");
        return node.pages[pageParam].map(({ voter, hp }) => ({
          id: 1,
          voter,
          voterAccount: {
            name: voter,
            vesting_shares: `${hp * 1e6}.000000 VESTS`,
            proxied_vsf_votes: []
          }
        }));
      },
      getNextPageParam: (_last: unknown, pages: unknown[]) =>
        pages.length < node.pages.length ? pages.length : undefined
    })
  };
});

const names = (prefix: string, count: number, hp: number) =>
  Array.from({ length: count }, (_, i) => ({ voter: `${prefix}${i}`, hp: hp - i }));
const shown = () => screen.queryAllByTestId("voter").map((voter) => voter.textContent);
const open = async () => {
  renderWithQueryClient(
    <ProposalVotes proposal={{ id: 7, proposal_id: 7 } as Proposal} onHide={() => {}} />,
    { queryClient: makeQueryClient() }
  );
  await waitFor(() => expect(shown()).not.toEqual([]));
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
};
const search = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText("proposals.search-placeholder"), { target: { value } });

beforeEach(() => {
  setupModalContainers();
  node.broken = -1;
  node.asked = 0;
  // By name, as a node has them: the largest voter comes last.
  node.pages = [names("a", 30, 100), names("b", 30, 60), [{ voter: "zed", hp: 5000 }]];
});

it("has the largest voters on top, wherever they are in the alphabet", async () => {
  await open();
  expect(shown().slice(0, 3)).toEqual(["zed", "a0", "a1"]);
  expect(screen.getByText("61")).toBeInTheDocument();
});

it("finds a voter from any page of the list", async () => {
  await open();
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  expect(shown()).not.toContain("zed");
  search("ZED");
  expect(shown()).toEqual(["zed"]);
  search("nobody");
  expect(screen.getByText("proposals.no-results")).toBeInTheDocument();
});

it("shows the voters it has when the rest can not be read, and says so", async () => {
  node.broken = 1;
  await open();
  expect(shown()).toHaveLength(10);
  expect(screen.getByText("30+")).toBeInTheDocument();
  expect(screen.getByText("g.server-error")).toBeInTheDocument();
  // And does not ask for it for ever.
  expect(node.asked).toBe(2);
});
