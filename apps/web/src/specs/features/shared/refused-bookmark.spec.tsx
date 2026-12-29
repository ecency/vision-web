import { act, fireEvent, screen } from "@testing-library/react";
import React, { type ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";

const feedback = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const server = vi.hoisted(() => ({ bookmarks: [] as object[], isFavorite: false }));
vi.mock("@/features/shared/feedback", () => feedback);
vi.mock("@/features/shared", async () => ({
  ...feedback,
  ProfileLink: ({ children }: { children: ReactElement }) => children,
  UserAvatar: () => null
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "code")
}));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@ecency/sdk", async () => {
  const { useMutation } = await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query");
  const useRefused = (_user: string, _code: string, onSuccess: () => void, onError: () => void) =>
    useMutation({ mutationFn: () => Promise.reject(new Error("406")), onSuccess, onError });
  return {
    ...(await vi.importActual<object>("@ecency/sdk")),
    getBookmarksQueryOptions: () => ({ queryKey: ["bookmarks"], queryFn: async () => server.bookmarks }),
    // The list holds only the newest favourites, the check knows each one.
    getFavoritesQueryOptions: () => ({ queryKey: ["favorites"], queryFn: async () => [] }),
    checkFavoriteQueryOptions: () => ({ queryKey: ["favorite"], queryFn: async () => server.isFavorite }),
    getAccountFullQueryOptions: () => ({ queryKey: ["account"], queryFn: async () => null }),
    useBookmarkAdd: useRefused,
    useBookmarkDelete: useRefused,
    useAccountFavoriteAdd: useRefused,
    useAccountFavoriteDelete: useRefused
  };
});

import { BookmarkBtn } from "@/features/shared/bookmark-btn";
import { FavoriteBtn } from "@/features/shared/favorite-btn";
import { FavoriteItem } from "@/features/shared/bookmarks/favorite-item";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => void unhandled.push(reason);
beforeEach(() => {
  unhandled.length = 0;
  feedback.error.mockReset();
  process.on("unhandledRejection", onUnhandled);
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" }, username: "alice" } as never);
});
afterEach(() => void process.off("unhandledRejection", onUnhandled));

const entry = mockEntry({ author: "bob", permlink: "tea" });
const favorite = { _id: "1", account: "bob", timestamp: 0 };
it.each([
  ["adding a bookmark", false, <BookmarkBtn key="" entry={entry} />, "bookmark-btn.add"],
  ["removing a bookmark", true, <BookmarkBtn key="" entry={entry} />, "bookmark-btn.delete"],
  ["adding a favourite", false, <FavoriteBtn key="" targetUsername="bob" />, "favorite-btn.add"],
  ["removing a favourite", true, <FavoriteBtn key="" targetUsername="bob" />, "favorite-btn.delete"],
  ["removing one from the list", true, <FavoriteItem key="" item={favorite} onHide={vi.fn()} i={0} />, "favorite-btn.delete"]
])("%s that the server refuses is reported once, to the reader only", async (_name, isThere, button, label) => {
  server.bookmarks = isThere ? [{ _id: "1", author: "bob", permlink: "tea" }] : [];
  server.isFavorite = isThere;
  renderWithQueryClient(button);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: label }));
  await settle();
  expect(feedback.error).toHaveBeenCalledTimes(1);
  expect(unhandled).toEqual([]);
});
