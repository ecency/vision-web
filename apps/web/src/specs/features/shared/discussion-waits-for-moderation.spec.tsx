import React from "react";
import { screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

/**
 * A comment by a flagged account (Ecency's mute list, the hiveio blacklist)
 * carries a phishing link. The thread waits for that list before it renders
 * comments, so such a comment never shows open while the list is on the way.
 */

const root = mockEntry({ author: "bob", permlink: "the-post" });
const lureComment = mockEntry({
  author: "lure.one",
  permlink: "re-the-post-lure",
  parent_author: "bob",
  parent_permlink: "the-post",
  depth: 1
});

const moderation = vi.hoisted(() => ({
  resolve: null as null | ((names: string[]) => void),
  fail: false
}));

vi.mock("@ecency/sdk", async () => {
  const { QueryKeys } = await vi.importActual<typeof import("@ecency/sdk")>(
    "../../../../../../packages/sdk/src/modules/core/query-keys"
  );
  return {
    ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
    QueryKeys,
    getDiscussionsQueryOptions: vi.fn(() => ({
      queryKey: ["posts", "discussions", "spec"],
      queryFn: async () => [root, lureComment]
    })),
    getPostHeaderQueryOptions: vi.fn(() => ({
      queryKey: ["posts", "header", "spec"],
      queryFn: async () => ({ children: 1 })
    })),
    getBotsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.bots(),
      queryFn: async () => []
    })),
    getModeratedAuthorsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.moderatedAuthors(),
      queryFn: () =>
        moderation.fail
          ? Promise.reject(new Error("node down"))
          : new Promise<string[]>((resolve) => {
              moderation.resolve = resolve;
            }),
      retry: false
    }))
  };
});

vi.mock("@ecency/render-helper", () => ({ setProxyBase: vi.fn() }));

vi.mock("@/features/shared", async () => {
  const Real = await import("react");
  return {
    LinearProgress: () => Real.createElement("div", { role: "progressbar" }),
    LoginRequired: ({ children }: { children: React.ReactNode }) => children
  };
});

vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    useUpdateEntry: () => ({ updateEntryQueryData: vi.fn() })
  }
}));

vi.mock("@/features/shared/discussion/discussion-bots", () => ({ DiscussionBots: () => null }));
vi.mock("@/features/shared/discussion/discussion-list", async () => {
  const Real = await import("react");
  return {
    DiscussionList: () => Real.createElement("section", { "aria-label": "comments" })
  };
});

import { Discussion } from "@/features/shared/discussion";

function renderThread() {
  return renderWithQueryClient(
    <Discussion parent={root} community={null} isRawContent={false} hideControls={false} />
  );
}

describe("Discussion and the moderation list", () => {
  it("shows the progress bar, not the comments, until the moderation list arrives", async () => {
    moderation.fail = false;
    renderThread();

    // The comments query resolves at once; the moderation list does not.
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "comments" })).not.toBeInTheDocument();

    moderation.resolve!(["lure.one"]);

    expect(await screen.findByRole("region", { name: "comments" })).toBeInTheDocument();
  });

  it("still shows the comments when the moderation list fails to load", async () => {
    moderation.fail = true;
    renderThread();

    expect(await screen.findByRole("region", { name: "comments" })).toBeInTheDocument();
  });
});
