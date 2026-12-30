import "@testing-library/jest-dom";
import { fireEvent, screen } from "@testing-library/react";
import { getPostsRankedInfiniteQueryOptions } from "@ecency/sdk";
import { beforeEach, expect, it, vi } from "vitest";
import { createTestQueryClient, mockEntry, renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ posts: vi.fn(), asked: [] as unknown[] }));
vi.mock("@ecency/sdk", async () => {
  const actual = await vi.importActual<any>("@ecency/sdk");
  return {
    ...actual,
    getPostsRankedInfiniteQueryOptions: vi.fn((...args: unknown[]) => {
      const options = actual.getPostsRankedInfiniteQueryOptions(...args);
      return { ...options, queryFn: async () => (h.asked.push(options.queryKey), h.posts()) };
    })
  };
});
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  makeEntryPath: () => "/p",
  random: vi.fn()
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ListItemSkeleton: () => <i>loading</i>,
  SearchListItem: ({ title }: { title: string }) => <b>{title}</b>
}));

import { DeckTopicsContentViewer } from "@/app/decks/_components/columns/content-viewer/deck-topics-content-viewer";

beforeEach(() => void (h.asked.length = 0));

it("shows the posts of the topic", async () => {
  h.posts.mockResolvedValue([mockEntry({ title: "A lake at dawn" })]);
  renderWithQueryClient(<DeckTopicsContentViewer topic="photography" onClose={() => {}} />);
  expect(await screen.findByText("A lake at dawn")).toBeTruthy();
  expect(h.asked).toEqual([
    // The rows show the post itself, so no originals of cross-posts are read.
    getPostsRankedInfiniteQueryOptions("trending", "photography", 20, "", true, {
      resolvePosts: false
    }).queryKey
  ]);
});

it("offers another try when the posts can not be read", async () => {
  h.posts.mockRejectedValueOnce(new Error("no node"));
  renderWithQueryClient(<DeckTopicsContentViewer topic="photography" onClose={() => {}} />);
  const again = await screen.findByText("g.try-again");
  expect(screen.queryByText("decks.columns.no-content")).toBeNull();
  h.posts.mockResolvedValue([mockEntry({ title: "A lake at dawn" })]);
  fireEvent.click(again);
  expect(await screen.findByText("A lake at dawn")).toBeTruthy();
});

it("says so when a topic has no posts", async () => {
  h.posts.mockResolvedValue([]);
  renderWithQueryClient(<DeckTopicsContentViewer topic="photography" onClose={() => {}} />);
  expect(await screen.findByText("decks.columns.no-content")).toBeTruthy();
  expect(screen.queryByText("loading")).toBeNull();
});

it("offers another try also when a topic that was empty can not be read again", async () => {
  const queryClient = createTestQueryClient();
  const { queryKey } = getPostsRankedInfiniteQueryOptions("trending", "photography", 20, "", true, {
    resolvePosts: false
  });
  const show = (posts: unknown[]) => {
    queryClient.setQueryData(queryKey, { pages: [posts], pageParams: [null] } as never);
    void queryClient.invalidateQueries({ queryKey });
    return renderWithQueryClient(<DeckTopicsContentViewer topic="photography" onClose={() => {}} />, {
      queryClient
    });
  };
  h.posts.mockRejectedValue(new Error("no node"));
  const page = show([]);
  expect(await screen.findByText("g.try-again")).toBeInTheDocument();
  expect(screen.queryByText("decks.columns.no-content")).not.toBeInTheDocument();
  page.unmount();

  // Posts from before stay.
  const asked = h.asked.length;
  show([mockEntry({ title: "A lake at dawn" })]);
  await vi.waitFor(() => expect(h.asked.length).toBeGreaterThan(asked));
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(screen.getByText("A lake at dawn")).toBeInTheDocument();
  expect(screen.queryByText("g.try-again")).not.toBeInTheDocument();
});
