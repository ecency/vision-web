import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import { QueryClient } from "@tanstack/react-query";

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

const thread = vi.hoisted(() => ({
  failing: "",
  children: 0,
  /** what a load waits for */
  wait: undefined as Promise<void> | undefined
}));
const moderation = vi.hoisted(() => ({
  resolve: null as null | ((names: string[]) => void),
  fail: false,
  calls: 0,
  bots: [] as string[]
}));

vi.mock("@ecency/sdk", async () => {
  const { QueryKeys } = await vi.importActual<typeof import("@ecency/sdk")>(
    "../../../../../../packages/sdk/src/modules/core/query-keys"
  );
  return {
    ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
    QueryKeys,
    getDiscussionsQueryOptions: vi.fn((_: unknown, order: string) => ({
      queryKey: ["posts", "discussions", "spec", order],
      queryFn: async () => {
        await thread.wait;
        if (order === thread.failing) throw new Error("node down");
        return [root, lureComment];
      }
    })),
    getPostHeaderQueryOptions: vi.fn(() => ({
      queryKey: ["posts", "header", "spec"],
      queryFn: async () => ({ children: thread.children })
    })),
    getBotsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.bots(),
      queryFn: async () => moderation.bots
    })),
    getModeratedAuthorsQueryOptions: vi.fn(() => ({
      queryKey: QueryKeys.accounts.moderatedAuthors(),
      queryFn: () => {
        moderation.calls += 1;
        return moderation.fail
          ? Promise.reject(new Error("node down"))
          : new Promise<string[]>((resolve) => {
              moderation.resolve = resolve;
            });
      },
      staleTime: 10 * 60 * 1000,
      refetchOnMount: true,
      retry: false
    }))
  };
});

vi.mock("@ecency/render-helper", () => ({ setProxyBase: vi.fn() }));

const toasts = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@/features/shared", async () => {
  const Real = await import("react");
  return {
    ...toasts,
    LinearProgress: () => Real.createElement("div", { role: "progressbar" }),
    LoginRequired: ({ children }: { children: React.ReactNode }) => children
  };
});

vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    useUpdateEntry: () => ({ updateEntryQueryData: vi.fn() })
  }
}));

vi.mock("@/features/shared/discussion/discussion-bots", async () => {
  const Real = await import("react");
  return {
    DiscussionBots: ({ entries }: { entries: Array<{ author: string }> }) =>
      Real.createElement("aside", {
        "aria-label": "bots",
        "data-authors": entries.map((e) => e.author).join(",")
      })
  };
});
vi.mock("@/features/shared/discussion/discussion-list", async () => {
  const Real = await import("react");
  return {
    DiscussionList: ({ moderatedAuthors }: { moderatedAuthors: string[] }) =>
      Real.createElement("section", {
        "aria-label": "comments",
        "data-moderated": (moderatedAuthors ?? []).join(",")
      })
  };
});

import { Discussion } from "@/features/shared/discussion";

function renderThread(queryClient?: QueryClient) {
  return renderWithQueryClient(
    <Discussion parent={root} community={null} isRawContent={false} hideControls={false} />,
    queryClient ? { queryClient } : undefined
  );
}

beforeEach(() => {
  moderation.resolve = null;
  moderation.fail = false;
  moderation.calls = 0;
  moderation.bots = [];
  thread.failing = "";
  thread.children = 0;
});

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

    const list = await screen.findByRole("region", { name: "comments" });
    expect(list.getAttribute("data-moderated")).toBe("lure.one");
  });

  it("also waits when a stale cached list is being refreshed", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(["accounts", "moderated-authors"], ["older.name"], {
      updatedAt: Date.now() - 60 * 60 * 1000
    });
    renderThread(queryClient);

    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("progressbar")).toBeInTheDocument();

    moderation.resolve!(["older.name", "lure.one"]);

    const list = await screen.findByRole("region", { name: "comments" });
    expect(list.getAttribute("data-moderated")).toBe("older.name,lure.one");
  });

  it("keeps a flagged account's reply out of the bot popup", async () => {
    moderation.bots = ["lure.one"];
    renderThread();
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    moderation.resolve!(["lure.one"]);

    await screen.findByRole("region", { name: "comments" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("complementary", { name: "bots" }).getAttribute("data-authors")).toBe("");
  });

  it("still shows the comments when the moderation list fails, and asks only once", async () => {
    moderation.fail = true;
    renderThread();

    expect(await screen.findByRole("region", { name: "comments" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("region", { name: "comments" })).toBeInTheDocument();
    expect(moderation.calls).toBe(1);
  });

  it("says so when the thread cannot be loaded in another order, and loads it on request", async () => {
    renderThread();
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    moderation.resolve!([]);
    await screen.findByRole("region", { name: "comments" });

    thread.failing = "votes";
    fireEvent.change(screen.getByLabelText("discussion.order"), { target: { value: "votes" } });
    const retry = await screen.findByText("discussion.load-error");
    // The way back to the order that works stays there.
    expect(screen.getByLabelText("discussion.order")).toHaveValue("votes");
    expect(screen.queryByRole("region", { name: "comments" })).not.toBeInTheDocument();

    thread.failing = "";
    fireEvent.click(retry);
    expect(await screen.findByRole("region", { name: "comments" })).toBeInTheDocument();
  });

  it("does not tell the page that there are no comments when they could not be read", async () => {
    const told: boolean[] = [];
    renderWithQueryClient(
      <Discussion
        parent={root}
        community={null}
        isRawContent={false}
        hideControls={false}
        onTopLevelCommentsChange={(has) => told.push(has)}
      />
    );
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    moderation.resolve!([]);
    await screen.findByRole("region", { name: "comments" });
    thread.failing = "votes";
    fireEvent.change(screen.getByLabelText("discussion.order"), { target: { value: "votes" } });
    await screen.findByText("discussion.load-error");
    expect(told.at(-1)).toBe(true);
  });

  it("still offers the new comments when they could not be read", async () => {
    thread.children = 2;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderThread(queryClient);
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    moderation.resolve!([]);
    await screen.findByRole("region", { name: "comments" });
    // The header is asked for every 30 seconds.
    thread.children = 5;
    await queryClient.invalidateQueries({ queryKey: ["posts", "header", "spec"] });
    thread.failing = "created";
    fireEvent.click(await screen.findByText("discussion.new-comments"));
    await vi.waitFor(() => expect(toasts.error).toHaveBeenCalledWith("discussion.load-error"));
    thread.failing = "";
    fireEvent.click(screen.getByText("discussion.new-comments"));
    await vi.waitFor(() =>
      expect(screen.queryByText("discussion.new-comments")).not.toBeInTheDocument()
    );
  });

  it("still offers the comments that came while the others were loaded", async () => {
    thread.children = 2;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderThread(queryClient);
    await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
    moderation.resolve!([]);
    await screen.findByRole("region", { name: "comments" });
    const header = async (children: number) => {
      thread.children = children;
      await queryClient.invalidateQueries({ queryKey: ["posts", "header", "spec"] });
    };
    await header(5);
    let loaded = () => {};
    thread.wait = new Promise((resolve) => (loaded = resolve));
    fireEvent.click(await screen.findByText("discussion.new-comments"));
    await header(7);
    // The page has it.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    thread.wait = undefined;
    await act(async () => loaded());
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    // The node was behind, so the list is the same. Five are known now, not seven.
    fireEvent.click(await screen.findByText("discussion.new-comments"));
    await vi.waitFor(() =>
      expect(screen.queryByText("discussion.new-comments")).not.toBeInTheDocument()
    );
  });
});
