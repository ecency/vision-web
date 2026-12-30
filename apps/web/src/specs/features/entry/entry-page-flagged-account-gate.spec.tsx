import fs from "fs";
import path from "path";
import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestQueryClient, mockEntry, renderWithQueryClient } from "@/specs/test-utils";

/**
 * #2257: a post or comment by a flagged account (Ecency's mute list, the hiveio
 * blacklist) opened on its own page starts collapsed behind the same warning
 * the thread shows, with a button to show it.
 */

const ROUTE = path.resolve(__dirname, "../../../app/(dynamicPages)/entry/[category]/[author]/[permlink]");

const moderation = vi.hoisted(() => ({
  resolve: null as null | ((names: string[]) => void),
  reject: null as null | ((error: Error) => void)
}));

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getModeratedAuthorsQueryOptions: vi.fn(() => ({
    queryKey: ["accounts", "moderated-authors"],
    queryFn: () =>
      new Promise<string[]>((resolve, reject) => {
        moderation.resolve = resolve;
        moderation.reject = reject;
      }),
    retry: false
  }))
}));

const activeUserRef = vi.hoisted(() => ({ current: null as string | null }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({
    activeUser: activeUserRef.current ? { username: activeUserRef.current } : null
  })
}));

import { EntryPageFlaggedAccountGate } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-flagged-account-gate";

const lure = mockEntry({ author: "lure.one", permlink: "re-the-post-lure", parent_author: "bob" });

// `cachedList` puts the list in the cache before the first render, so a check
// that something does NOT collapse reads a render that already had the list.
function renderGate(entry = lure, cachedList?: string[]) {
  const queryClient = createTestQueryClient();
  if (cachedList) {
    queryClient.setQueryData(["accounts", "moderated-authors"], cachedList);
  }
  return renderWithQueryClient(
    <EntryPageFlaggedAccountGate entry={entry}>
      <div data-testid="post-body">airdrop link</div>
    </EntryPageFlaggedAccountGate>,
    { queryClient }
  );
}

// The list arriving after the first render. Query results reach the component
// on a later tick, so checks after this wait for the screen (findBy).
async function listArrives(names: string[]) {
  await vi.waitFor(() => expect(moderation.resolve).not.toBeNull());
  await act(async () => {
    moderation.resolve?.(names);
  });
}

describe("EntryPageFlaggedAccountGate (#2257)", () => {
  beforeEach(() => {
    activeUserRef.current = null;
    moderation.resolve = null;
    moderation.reject = null;
  });

  it("shows the warning instead of the body when the author is listed", async () => {
    renderGate();
    await listArrives(["someone", "lure.one"]);

    expect(await screen.findByText("discussion.flagged-account-warning")).toBeInTheDocument();
    expect(screen.queryByTestId("post-body")).not.toBeInTheDocument();
  });

  it("shows the body on request and collapses it again", async () => {
    renderGate(lure, ["lure.one"]);

    const toggle = screen.getByRole("button", { name: "entry.flagged-reveal" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByTestId("post-body")).toBeInTheDocument();
    // The warning stays above the opened body.
    expect(screen.getByText("discussion.flagged-account-warning")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "entry.flagged-hide" }));
    expect(screen.queryByTestId("post-body")).not.toBeInTheDocument();
  });

  it("collapses again for another reader after an account switch", () => {
    activeUserRef.current = "alice";
    const { rerender } = renderGate(lure, ["lure.one"]);
    fireEvent.click(screen.getByRole("button", { name: "entry.flagged-reveal" }));
    expect(screen.getByTestId("post-body")).toBeInTheDocument();

    activeUserRef.current = "carol";
    rerender(
      <EntryPageFlaggedAccountGate entry={lure}>
        <div data-testid="post-body">airdrop link</div>
      </EntryPageFlaggedAccountGate>
    );
    expect(screen.queryByTestId("post-body")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "entry.flagged-reveal" })).toBeInTheDocument();
  });

  it("collapses again when the author is listed again after leaving the list", async () => {
    const { queryClient } = renderGate(lure, ["lure.one"]);
    fireEvent.click(screen.getByRole("button", { name: "entry.flagged-reveal" }));
    expect(screen.getByTestId("post-body")).toBeInTheDocument();

    act(() => {
      queryClient.setQueryData(["accounts", "moderated-authors"], []);
    });
    await waitFor(() => expect(screen.queryByText("discussion.flagged-account-warning")).not.toBeInTheDocument());

    act(() => {
      queryClient.setQueryData(["accounts", "moderated-authors"], ["lure.one"]);
    });
    expect(await screen.findByRole("button", { name: "entry.flagged-reveal" })).toBeInTheDocument();
    expect(screen.queryByTestId("post-body")).not.toBeInTheDocument();
  });

  it("leaves a post by an author not on the list alone", async () => {
    renderGate(mockEntry({ author: "bob", permlink: "the-post" }), ["lure.one"]);

    expect(screen.getByTestId("post-body")).toBeInTheDocument();
    expect(screen.queryByText("discussion.flagged-account-warning")).not.toBeInTheDocument();
  });

  it("never collapses the reader's own post", async () => {
    activeUserRef.current = "lure.one";
    renderGate(lure, ["lure.one"]);

    expect(screen.getByTestId("post-body")).toBeInTheDocument();
    expect(screen.queryByText("discussion.flagged-account-warning")).not.toBeInTheDocument();
  });

  it("shows the body while the list loads and after it fails", async () => {
    const { queryClient } = renderGate();
    expect(screen.getByTestId("post-body")).toBeInTheDocument();

    await vi.waitFor(() => expect(moderation.reject).not.toBeNull());
    await act(async () => {
      moderation.reject?.(new Error("node down"));
    });
    // A gate that reacts to the failure re-renders a tick after the cache
    // records it, so wait for the failure, then let any such render land.
    await vi.waitFor(() =>
      expect(queryClient.getQueryState(["accounts", "moderated-authors"])?.status).toBe("error")
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.getByTestId("post-body")).toBeInTheDocument();
    expect(screen.queryByText("discussion.flagged-account-warning")).not.toBeInTheDocument();
  });

  it("wraps the post body, rendered and raw, on the entry page", () => {
    const content = fs.readFileSync(path.join(ROUTE, "_components/entry-page-content-ssr.tsx"), "utf8");
    const gated = content.match(
      /<EntryPageFlaggedAccountGate entry=\{isRawContent \? entry : shown\}>([\s\S]*?)<\/EntryPageFlaggedAccountGate>/
    );
    expect(gated).not.toBeNull();
    expect(gated![1]).toContain("<EntryPageStaticBody entry={shown} />");
    expect(gated![1]).toContain("<EntryPageRawBody entry={entry}");
  });
});
