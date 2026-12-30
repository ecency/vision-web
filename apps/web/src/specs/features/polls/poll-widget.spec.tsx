import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { makeQueryClient } from "@/core/react-query";
import { mockEntry } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ read: vi.fn(), vote: vi.fn() }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPollQueryOptions: (author?: string, permlink?: string) => ({
    queryKey: ["poll", author, permlink],
    enabled: !!author && !!permlink,
    queryFn: h.read
  })
}));
vi.mock("@/features/shared", () => ({ UserAvatar: () => null }));
vi.mock("@/features/polls/api/sign-poll-vote", () => ({
  useSignPollVoteByKey: () =>
    useMutation({ mutationFn: (vote: { choices: Set<string> }) => h.vote([...vote.choices]) })
}));

import { useEntryPollExtractor } from "@/features/polls/hooks/use-entry-poll-extractor";
import { PollWidget } from "@/features/polls/components/poll-widget";

const NOW = new Date("2026-12-22T15:00:00Z");
const details = (voters: string[] = [], over = {}) => ({
  author: "bob",
  permlink: "tea",
  poll_trx_id: "trx",
  status: "Active",
  max_choices_voted: 1,
  poll_choices: ["tea", "coffee"].map((choice_text, i) => ({
    choice_num: i + 1,
    choice_text,
    votes: { total_votes: i ? 1 : 3, hive_hp_incl_proxied: null }
  })),
  poll_voters: voters.map((name) => ({ name, choices: [1] })),
  poll_stats: { total_voting_accounts_num: 4, total_hive_hp_incl_proxied: null },
  ...over
});
const pollEntry = (metadata = {}) =>
  mockEntry({
    author: "bob",
    permlink: "tea",
    json_metadata: {
      content_type: "poll",
      question: "Tea or coffee",
      choices: ["tea", "coffee"],
      hide_votes: false,
      end_time: +NOW / 1000 + 86_400,
      ...metadata
    } as any
  });

const Post = ({ entry }: { entry: ReturnType<typeof pollEntry> }) => (
  <PollWidget poll={useEntryPollExtractor(entry)!} entry={entry} isReadOnly={false} />
);
const signIn = (username?: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: username ? { username } : null
  } as any);
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const hasCounts = () => screen.queryAllByText(/polls\.votes/).length > 0;

const open = async (node: React.ReactElement) => {
  const client = makeQueryClient();
  const inClient = (child: React.ReactElement) => (
    <QueryClientProvider client={client}>{child}</QueryClientProvider>
  );
  const view = render(inClient(node));
  await pass(100);
  return { ...view, show: (child: React.ReactElement) => view.rerender(inClient(child)) };
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  h.read.mockReset().mockResolvedValue(details());
  signIn("alice");
});
afterEach(() => vi.useRealTimers());

describe("a poll that hides its votes", () => {
  const entry = pollEntry({ hide_votes: true });

  it("does not show them before the reader has voted", async () => {
    await open(<Post entry={entry} />);
    expect(button("polls.vote")).not.toBeNull();
    expect([button("polls.view-votes"), button("polls.show-voters"), hasCounts()]).toEqual([
      null,
      null,
      false
    ]);
  });

  it("shows the result, but not who voted, after the vote and at the end of the poll", async () => {
    h.read.mockResolvedValue(details(["alice"]));
    const { unmount } = await open(<Post entry={entry} />);
    expect([hasCounts(), button("polls.show-voters")]).toEqual([true, null]);
    fireEvent.click(button("polls.back-to-vote")!);
    expect(hasCounts()).toBe(false);
    fireEvent.click(button("polls.view-votes")!);
    expect(hasCounts()).toBe(true);
    unmount();

    signIn();
    await open(<Post entry={pollEntry({ hide_votes: true, end_time: +NOW / 1000 - 60 })} />);
    expect([hasCounts(), button("polls.show-voters")]).toEqual([true, null]);
  });

  it("shows everything to its author, and hides it again when the author signs out", async () => {
    signIn("bob");
    const { show } = await open(<Post entry={entry} />);
    fireEvent.click(button("polls.view-votes")!);
    expect([hasCounts(), !!button("polls.show-voters")]).toEqual([true, true]);

    signIn();
    show(<Post entry={{ ...entry }} />);
    expect([hasCounts(), button("polls.show-voters")]).toEqual([false, null]);
  });
});

it("shows the result and who voted to every reader of a poll that hides nothing", async () => {
  signIn();
  await open(<Post entry={pollEntry()} />);
  expect(button("polls.show-voters")).toBeNull();
  fireEvent.click(button("polls.view-votes")!);
  expect([hasCounts(), !!button("polls.show-voters")]).toEqual([true, true]);
});

// The mobile app asks about the voters and about the result apart, and says both.
it.each([
  [{ hide_votes: true, ui_hide_res_until_voted: false }, true, false],
  [{ hive_votes: true, hide_votes: undefined, ui_hide_res_until_voted: false }, true, false],
  [{ hide_votes: false, ui_hide_res_until_voted: true }, false, false]
])("follows a poll of the mobile app with %o", async (metadata, result, voters) => {
  await open(<Post entry={pollEntry(metadata)} />);
  const view = button("polls.view-votes");
  if (view) {
    fireEvent.click(view);
  }
  expect([hasCounts(), !!button("polls.show-voters")]).toEqual([result, voters]);
});

describe("a poll the service does not know yet", () => {
  it.each([
    ["has no transaction for", () => Promise.resolve(details([], { poll_trx_id: "" }))],
    ["does not find", () => Promise.reject(new Error("no poll data found"))]
  ])("can be voted on as soon as it is known, when the service %s it", async (_, unknown) => {
    h.read.mockImplementation(unknown);
    await open(<Post entry={pollEntry()} />);
    await pass(40_000);
    expect(button("polls.vote")).toBeNull();

    h.read.mockResolvedValue(details());
    await pass(10_000);
    expect(button("polls.vote")).not.toBeNull();
    const asked = h.read.mock.calls.length;
    await pass(60_000);
    expect(h.read).toHaveBeenCalledTimes(asked);
  });

  it("is not asked for without end, and the reader can ask again", async () => {
    h.read.mockResolvedValue(details([], { poll_trx_id: "" }));
    await open(<Post entry={pollEntry()} />);
    expect(button("polls.creating-in-progress")?.disabled).toBe(true);

    // Minute by minute: a state change waits for the end of its step.
    for (let minute = 0; minute < 4; minute++) {
      await pass(60_000);
    }
    const asked = h.read.mock.calls.length;
    expect(asked).toBeLessThan(50);
    await pass(10 * 60_000);
    expect(h.read).toHaveBeenCalledTimes(asked);
    expect(button("polls.creating-in-progress")).toBeNull();

    h.read.mockResolvedValue(details());
    fireEvent.click(button("g.try-again")!);
    await pass(100);
    expect([!!button("polls.vote"), button("g.try-again")]).toEqual([true, null]);
  });

  it("says so when the service gives an error, and is asked for once when it is over", async () => {
    h.read.mockRejectedValue(new Error("502"));
    const { unmount } = await open(<Post entry={pollEntry()} />);
    expect([!!screen.queryByText("polls.not-ready"), !!button("g.try-again")]).toEqual([
      true,
      true
    ]);
    unmount();

    h.read.mockClear().mockResolvedValue(details([], { poll_trx_id: "" }));
    await open(<Post entry={pollEntry({ end_time: +NOW / 1000 - 60 })} />);
    await pass(60_000);
    expect(h.read).toHaveBeenCalledTimes(1);
    expect(button("polls.creating-in-progress")).toBeNull();
  });
});

describe("the result of a poll that is over", () => {
  const over = { end_time: +NOW / 1000 - 60 };

  it("has no numbers and no list of voters while it cannot be read, and can be read again", async () => {
    h.read.mockRejectedValue(new Error("502"));
    await open(<Post entry={pollEntry(over)} />);
    await pass(20_000);
    expect(screen.getByText("tea")).toBeInTheDocument();
    expect(screen.queryAllByText(/%/)).toEqual([]);
    expect([!!screen.queryByText("polls.no-result"), button("polls.show-voters")]).toEqual([
      true,
      null
    ]);

    h.read.mockResolvedValue(details());
    fireEvent.click(button("g.try-again")!);
    await pass(100);
    expect([hasCounts(), button("g.try-again"), !!button("polls.show-voters")]).toEqual([
      true,
      null,
      true
    ]);
  });

  it("is 0% for each answer when tokens count and nobody has voted", async () => {
    h.read.mockResolvedValue(
      details([], {
        preferred_interpretation: "tokens",
        poll_choices: [],
        poll_stats: { total_voting_accounts_num: 0, total_hive_hp_incl_proxied: 0 }
      })
    );
    await open(<Post entry={pollEntry(over)} />);
    expect(screen.queryAllByText(/NaN/)).toEqual([]);
    expect(screen.queryAllByText(/^0\.00%/)).toHaveLength(2);
  });
});

it("does not keep the choice of one account for the next", async () => {
  h.read.mockResolvedValue(details(["alice"]));
  const { show } = await open(<Post entry={pollEntry({ vote_change: true })} />);
  signIn("carol");
  show(<Post entry={pollEntry({ vote_change: true })} />);
  await pass(100);
  expect(button("polls.vote")).toBeDisabled();

  fireEvent.click(screen.getByText("coffee"));
  fireEvent.click(button("polls.vote")!);
  await pass(100);
  expect(h.vote).toHaveBeenCalledWith(["coffee"]);
});

it("keeps what a visitor has chosen before signing in", async () => {
  signIn();
  const { show } = await open(<Post entry={pollEntry()} />);
  fireEvent.click(screen.getByText("tea"));
  signIn("alice");
  show(<Post entry={pollEntry()} />);
  await pass(100);
  expect(button("polls.vote")).toBeEnabled();
});

it("takes a refused vote without an error of the page", async () => {
  h.vote.mockRejectedValue(new Error("missing required posting authority"));
  await open(<Post entry={pollEntry()} />);
  fireEvent.click(screen.getByText("tea"));
  fireEvent.click(button("polls.vote")!);
  await pass(100);
  expect(h.vote).toHaveBeenCalledWith(["tea"]);
  expect(button("polls.vote")).toBeEnabled();
});

it("asks for nothing while the poll is being written", async () => {
  await open(
    <PollWidget
      isReadOnly={true}
      poll={{
        title: "Tea?",
        choices: ["a", "b"],
        voteChange: true,
        hideVotes: false,
        maxChoicesVoted: 1,
        filters: { accountAge: 0 },
        endTime: new Date(+NOW + 86_400_000),
        interpretation: "number_of_votes"
      }}
    />
  );
  await pass(60_000);
  expect(h.read).not.toHaveBeenCalled();
});
