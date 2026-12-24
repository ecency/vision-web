import { fireEvent, screen } from "@testing-library/react";
import { getPostsRankedInfiniteQueryOptions } from "@ecency/sdk";
import { beforeEach, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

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
vi.mock("@/utils", () => ({ makeEntryPath: () => "/p", random: vi.fn() }));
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
    getPostsRankedInfiniteQueryOptions("trending", "photography", 20).queryKey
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
