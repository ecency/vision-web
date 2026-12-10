import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import type { Entry } from "@/entities";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

// DiscussionList only touches these SDK queries; keep them local so the
// spec doesn't depend on the global SDK mock exporting them. Keys come from the
// SDK's own builders (the module is dependency-free) so the mocked queries land
// on the same cache keys production uses.
const sdkState = vi.hoisted(() => ({ bots: [] as string[] }));

vi.mock("@ecency/sdk", async () => {
  const { QueryKeys } = await vi.importActual<typeof import("@ecency/sdk")>(
    "../../../../../../packages/sdk/src/modules/core/query-keys"
  );
  return {
    QueryKeys,
    getMutedUsersQueryOptions: vi.fn((username: string) => ({
      queryKey: QueryKeys.accounts.mutedUsers(username),
      queryFn: async () => []
    })),
    getBotsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.bots(),
      queryFn: async () => sdkState.bots
    })),
    // The thread root owns this query and passes the result down; a list that
    // subscribed itself restarted a failed load on every mount.
    getModeratedAuthorsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.moderatedAuthors(),
      queryFn: async () => ["from.the.list.query"]
    }))
  };
});

// The item itself renders the whole comment chrome (votes, payout, composer).
// Stub it down to a labelled landmark carrying its author, so the assertions
// read the rendered comments by role instead of the stub's markup. It also
// records the moderation list it was handed.
vi.mock("@/features/shared/discussion/discussion-item", async () => {
  const Real = await import("react");
  return {
    DiscussionItem: ({ entry, moderatedAuthors }: { entry: Entry; moderatedAuthors: string[] }) =>
      Real.createElement(
        "article",
        { "aria-label": entry.author, "data-moderated": (moderatedAuthors ?? []).join(",") },
        entry.author
      )
  };
});

import { DiscussionList } from "@/features/shared/discussion/discussion-list";
import { getModeratedAuthorsQueryOptions } from "@ecency/sdk";

const root = mockEntry({ author: "bob", permlink: "the-post" });

// `bridge.get_discussion` returns no `post_id` — mockEntry's default would hide
// the regression, so drop it the way the real API does.
function comment(author: string, reputation: number): Entry {
  return {
    ...mockEntry({
      author,
      permlink: `re-the-post-${author}`,
      parent_author: "bob",
      parent_permlink: "the-post",
      depth: 1,
      author_reputation: reputation
    }),
    post_id: undefined as unknown as number
  };
}

function renderList(discussionList: Entry[], moderatedAuthors: string[] = []) {
  return renderWithQueryClient(
    <DiscussionList
      root={root}
      parent={root}
      discussionList={discussionList}
      community={null}
      hideControls={false}
      isRawContent={false}
      moderatedAuthors={moderatedAuthors}
    />
  );
}

// The rendered comments, in the order the list decided to show them.
function renderedAuthors() {
  return screen.getAllByRole("article").map((el) => el.getAttribute("aria-label"));
}

describe("DiscussionList", () => {
  it("keeps the normal comments visible when one commenter has negative reputation", () => {
    renderList([comment("alice", 60), comment("carol", 55), comment("spammer", -8)]);

    expect(renderedAuthors()).toEqual(["alice", "carol"]);
    expect(screen.queryByText("spammer")).not.toBeInTheDocument();

    // The low-reputation reply is offered behind the reveal prompt.
    expect(screen.getByText("discussion.reveal-muted-long-description")).toBeInTheDocument();
  });

  it("appends the hidden comment on reveal instead of replacing the list", () => {
    renderList([comment("alice", 60), comment("carol", 55), comment("spammer", -8)]);

    fireEvent.click(screen.getByText("g.show"));

    expect(renderedAuthors()).toEqual(["alice", "carol", "spammer"]);
  });

  it("renders every comment when none of them are hidden", () => {
    renderList([comment("alice", 60), comment("carol", 55)]);

    expect(renderedAuthors()).toEqual(["alice", "carol"]);
    expect(screen.queryByText("discussion.reveal-muted-long-description")).not.toBeInTheDocument();
  });

  it("hands the moderation list it is given to every comment, without querying it", async () => {
    renderList([comment("alice", 60), comment("lure.one", 25)], ["lure.one"]);

    for (const item of await screen.findAllByRole("article")) {
      expect(item.getAttribute("data-moderated")).toBe("lure.one");
    }
    expect(getModeratedAuthorsQueryOptions).not.toHaveBeenCalled();
  });

  it("renders a flagged account's reply as a comment even when it is on the bot list", async () => {
    // Bot replies without children go to the bot popup, which shows them in
    // full; a flagged account must stay in the list where it is collapsed.
    sdkState.bots = ["lure.one"];
    try {
      renderList([comment("alice", 60), comment("lure.one", 25)], ["lure.one"]);

      await vi.waitFor(() => expect(renderedAuthors()).toEqual(["alice", "lure.one"]));
      // Hold long enough for the bots query to have landed.
      await new Promise((r) => setTimeout(r, 20));
      expect(renderedAuthors()).toEqual(["alice", "lure.one"]);
    } finally {
      sdkState.bots = [];
    }
  });
});
