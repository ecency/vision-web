import React from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import { QueryClient } from "@tanstack/react-query";
import { makeQueryClient } from "@/core/react-query";
import type { Entry } from "@/entities";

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
  /** the comments the post has by now, and those the thread was loaded with */
  children: 0,
  loaded: 0,
  /** replies that wait for a block */
  pending: 0,
  sentAt: "2026-01-01T00:00:00",
  /** the answer has no post: the reader muted its author */
  isMuted: false,
  counts: 0,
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
        return [
          ...(thread.isMuted ? [] : [{ ...root, children: thread.loaded }]),
          lureComment,
          ...Array.from({ length: thread.pending }, (_, i) => ({
            ...lureComment,
            permlink: `mine-${i}`,
            created: thread.sentAt,
            is_optimistic: true
          }))
        ];
      }
    })),
    getPostQueryOptions: vi.fn(() => ({
      queryKey: ["posts", "entry", "spec"],
      queryFn: async () => {
        thread.counts++;
        return { ...root, children: thread.children };
      }
    })),
    // What `bridge.get_post_header` answers has no count.
    getPostHeaderQueryOptions: vi.fn(() => ({
      queryKey: ["posts", "header", "spec"],
      queryFn: async () => ({ author: "bob", permlink: "the-post", category: "life", depth: 0 })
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
  Object.assign(thread, { children: 0, loaded: 0, pending: 0, wait: undefined, isMuted: false, counts: 0, sentAt: "2026-01-01T00:00:00" });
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

  describe("and the comments that came since", () => {
    const button = () => screen.queryByText(/^discussion\.new-comment/);
    let queryClient: QueryClient;

    async function open(counts: Partial<typeof thread>) {
      Object.assign(thread, counts);
      queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderThread(queryClient);
      await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
      moderation.resolve!([]);
      await screen.findByRole("region", { name: "comments" });
      await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    }
    /** As the page asks from time to time. */
    async function ask(children: number) {
      thread.children = children;
      await act(async () => {
        await queryClient.invalidateQueries({
          predicate: ({ queryKey }) => queryKey.includes("header") || queryKey.includes("comment-count")
        });
        // The page has it.
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }

    it("offers one new comment, and nothing before it came", async () => {
      await open({ children: 2, loaded: 2 });
      expect(button()).not.toBeInTheDocument();
      await ask(3);
      expect(button()).toBeInTheDocument();
    });

    it("asks for the count after a minute, not when the thread opens", async () => {
      renderThread(makeQueryClient());
      await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(thread.counts).toBe(0);
    });

    it("offers nothing when no answer has the post", async () => {
      await open({ isMuted: true });
      await ask(3);
      expect(button()).not.toBeInTheDocument();
    });

    it("does not offer the reader's own reply, nor comments that were deleted", async () => {
      await open({ children: 2, loaded: 2, pending: 1 });
      await ask(3);
      expect(button()).not.toBeInTheDocument();
      await ask(1);
      expect(button()).not.toBeInTheDocument();
      await ask(4);
      expect(button()).toBeInTheDocument();
    });

    it("still offers a comment of someone else after the reader's own reply", async () => {
      await open({ children: 2, loaded: 2 });
      await ask(3);
      expect(button()).toBeInTheDocument();
      // Sent since: the count of before does not have it.
      Object.assign(thread, { pending: 1, sentAt: new Date(Date.now() + 5000).toISOString().split(".")[0] });
      await act(async () => {
        await queryClient.refetchQueries({ queryKey: ["posts", "discussions"] });
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(button()).toBeInTheDocument();
    });

    it("still offers them when they could not be read", async () => {
      await open({ children: 2, loaded: 2 });
      await ask(5);
      thread.failing = "created";
      fireEvent.click(button()!);
      await vi.waitFor(() => expect(toasts.error).toHaveBeenCalledWith("discussion.load-error"));
      expect(button()).toBeInTheDocument();
      thread.failing = "";
      thread.loaded = 5;
      fireEvent.click(button()!);
      await vi.waitFor(() => expect(button()).not.toBeInTheDocument());
    });

    it("still offers those that the answer did not have", async () => {
      await open({ children: 2, loaded: 2 });
      await ask(7);
      // The node was behind.
      thread.loaded = 5;
      fireEvent.click(button()!);
      const loaded = () =>
        queryClient.getQueryData<Entry[]>(["posts", "discussions", "spec", "created"])?.[0];
      await vi.waitFor(() => expect(loaded()?.children).toBe(5));
      await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(button()).toBeInTheDocument();
      thread.loaded = 7;
      fireEvent.click(button()!);
      await vi.waitFor(() => expect(button()).not.toBeInTheDocument());
    });
  });
});
