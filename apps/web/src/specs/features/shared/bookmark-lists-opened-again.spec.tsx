import { screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@/features/shared", () => ({ LinearProgress: () => null }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "code")
}));
vi.mock("@/features/shared/bookmarks/bookmark-item", () => ({
  BookmarkItem: ({ author }: { author: string }) => <p>{author}</p>
}));
vi.mock("@/features/shared/bookmarks/favorite-item", () => ({
  FavoriteItem: ({ item }: { item: { account: string } }) => <p>{item.account}</p>
}));
vi.mock("@/features/shared/bookmarks/favorite-tag-item", () => ({
  FavoriteTagItem: ({ item }: { item: { tag: string } }) => <p>{item.tag}</p>
}));
vi.mock("@/features/shared/entry-list-item/use-muted-authors", () => ({
  useVisibleEntries: (entries: unknown) => entries
}));

const page = (rows: object[]) => ({ data: rows, pagination: { total: 1, limit: 10, offset: 0, has_next: false } });
const list = (key: string) => () => ({
  queryKey: [key],
  queryFn: async () => page([{ _id: "2", author: "new", account: "new", tag: "new" }]),
  initialPageParam: 0,
  getNextPageParam: () => undefined
});
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getBookmarksInfiniteQueryOptions: () => list("bookmarks")(),
  getFavoritesInfiniteQueryOptions: () => list("favorites")(),
  getFavoriteTagsInfiniteQueryOptions: () => list("tags")()
}));

import { BookmarksList } from "@/features/shared/bookmarks/bookmarks-list";
import { FavoriteTagsList } from "@/features/shared/bookmarks/favorite-tags-list";
import { FavoritesList } from "@/features/shared/bookmarks/favorites-list";

it.each([
  ["bookmarks", BookmarksList],
  ["favorites", FavoritesList],
  ["tags", FavoriteTagsList]
])("shows what was added while the list was closed: %s", async (key, List) => {
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" }, username: "alice" } as never);
  const queryClient = makeQueryClient();
  queryClient.setQueryData([key], {
    pages: [page([{ _id: "1", author: "old", account: "old", tag: "old" }])],
    pageParams: [0]
  });
  await queryClient.invalidateQueries({ queryKey: [key] });

  renderWithQueryClient(<List onHide={vi.fn()} />, { queryClient });

  await screen.findByText("new");
});
