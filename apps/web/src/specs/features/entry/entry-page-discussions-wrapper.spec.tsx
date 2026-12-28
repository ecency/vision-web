import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { createTestQueryClient, renderWithQueryClient, mockEntry } from "@/specs/test-utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { getDiscussionsQueryOptions } from "@ecency/sdk";

vi.mock("@/utils", async () => {
  const actual = await vi.importActual("@/utils");
  return { ...actual as any };
});

vi.mock("@/core/hooks/use-active-account");

const moderatedAuthorsFetch = vi.hoisted(() => vi.fn(async () => [] as string[]));

vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual("@ecency/sdk");
  return {
    ...actual,
    getDiscussionsQueryOptions: vi.fn(() => ({
      queryKey: ["discussions"],
      queryFn: vi.fn().mockResolvedValue([]),
      enabled: true
    })),
    getModeratedAuthorsQueryOptions: vi.fn(() => ({
      queryKey: ["accounts", "moderated-authors"],
      queryFn: moderatedAuthorsFetch
    }))
  };
});

vi.mock(
  "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-discussions",
  () => ({ EntryPageDiscussions: () => <p>the thread</p> })
);

import { EntryPageDiscussionsWrapper } from
  "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-discussions-wrapper";

describe("EntryPageDiscussionsWrapper", () => {
  const entry = mockEntry({ children: 5, author: "testuser", permlink: "test-post" });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows a button for anonymous users when there are comments", () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: null, username: null, account: null,
      isLoading: false, isPending: false
    } as ReturnType<typeof useActiveAccount>);

    renderWithQueryClient(
      <EntryPageDiscussionsWrapper entry={entry} category="test" />
    );

    // i18n mock returns key; the component passes { n: 5 } so button exists
    const button = screen.getByRole("button");
    expect(button).toBeInTheDocument();
  });

  it("returns nothing when entry has no comments and user is anonymous", () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: null, username: null, account: null,
      isLoading: false, isPending: false
    } as ReturnType<typeof useActiveAccount>);

    const noComments = mockEntry({ children: 0 });
    renderWithQueryClient(
      <EntryPageDiscussionsWrapper entry={noComments} category="test" />
    );

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("does not show the button for logged-in users", () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "loggedin" }, username: "loggedin", account: null,
      isLoading: false, isPending: false
    } as ReturnType<typeof useActiveAccount>);

    renderWithQueryClient(
      <EntryPageDiscussionsWrapper entry={entry} category="test" />
    );

    // Logged-in users get Suspense/auto-load, not a manual button
    // The skeleton or discussions loader renders instead
    expect(screen.queryByText(/discussion\.reveal-comments/i)).not.toBeInTheDocument();
  });

  it("asks for the moderation list while the comments are still loading", async () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "loggedin" }, username: "loggedin", account: null,
      isLoading: false, isPending: false
    } as unknown as ReturnType<typeof useActiveAccount>);
    // Comments never arrive in this test, so the thread itself never mounts.
    // Restored afterwards so the never-resolving query cannot leak into later tests.
    const defaultOptions = vi.mocked(getDiscussionsQueryOptions).getMockImplementation()!;
    vi.mocked(getDiscussionsQueryOptions).mockReturnValue({
      queryKey: ["discussions", "pending"],
      queryFn: () => new Promise(() => {}),
      enabled: true
    } as unknown as ReturnType<typeof getDiscussionsQueryOptions>);

    try {
      renderWithQueryClient(<EntryPageDiscussionsWrapper entry={entry} category="test" />);

      // The thread waits for this list after the comments arrive; starting it
      // here overlaps the two waits instead of running them one after the other.
      await vi.waitFor(() => expect(moderatedAuthorsFetch).toHaveBeenCalled());
    } finally {
      vi.mocked(getDiscussionsQueryOptions).mockImplementation(defaultOptions);
    }
  });

  it("keeps the thread when a later load of it fails", async () => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "loggedin" }, username: "loggedin", account: null,
      isLoading: false, isPending: false
    } as unknown as ReturnType<typeof useActiveAccount>);
    const defaultOptions = vi.mocked(getDiscussionsQueryOptions).getMockImplementation()!;
    const load = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce([]);
    vi.mocked(getDiscussionsQueryOptions).mockReturnValue({
      queryKey: ["discussions", "failing"],
      queryFn: load,
      enabled: true
    } as unknown as ReturnType<typeof getDiscussionsQueryOptions>);

    try {
      const { queryClient } = renderWithQueryClient(
        <EntryPageDiscussionsWrapper entry={entry} category="test" />,
        { queryClient: createTestQueryClient() }
      );
      // Nothing to show yet: the reader can ask again.
      fireEvent.click(await screen.findByText("discussion.load-error"));
      expect(await screen.findByText("the thread")).toBeInTheDocument();

      load.mockRejectedValue(new Error("offline"));
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ["discussions", "failing"] });
        // The page hears of it a moment later.
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(queryClient.getQueryState(["discussions", "failing"])?.status).toBe("error");
      expect(load).toHaveBeenCalledTimes(3);
      expect(screen.getByText("the thread")).toBeInTheDocument();
      expect(screen.queryByText("discussion.load-error")).not.toBeInTheDocument();
    } finally {
      vi.mocked(getDiscussionsQueryOptions).mockImplementation(defaultOptions);
    }
  });
});
