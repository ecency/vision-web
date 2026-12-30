import { fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { createTestQueryClient, mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";

const server = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("@/features/shared", () => ({ LinearProgress: () => <p>loading</p> }));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/friends/friend-list-item", () => ({
  FriendListItem: ({ item }: { item: { name: string } }) => <p data-testid="friend">{item.name}</p>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  // A page of two is a full one, so there may be more.
  getFriendsInfiniteQueryOptions: () => ({
    queryKey: ["friends"],
    queryFn: ({ pageParam }: { pageParam: string }) => server.list(pageParam),
    initialPageParam: "",
    getNextPageParam: (last: { name: string }[]) => (last.length === 2 ? last[1].name : undefined)
  }),
  getSearchFriendsQueryOptions: (_name: string, _mode: string, query: string) => ({
    queryKey: ["friends-search", query],
    queryFn: async () => [],
    enabled: false
  })
}));

import { FriendsList } from "@/app/(dynamicPages)/profile/[username]/_components/friends/friends-list";

const DAY = 24 * 60 * 60 * 1000;
const seen = (name: string, days: number) => ({
  name,
  reputation: 60,
  active: new Date(Date.now() - days * DAY).toISOString()
});
const friends = () => screen.queryAllByTestId("friend").map((item) => item.textContent);
const loadMore = () => screen.queryByRole<HTMLButtonElement>("button", { name: "g.load-more" });
let chosen = "filter";
const choose = async (name: string) => {
  fireEvent.click(screen.getAllByText(`friends-filter.${chosen}`)[0]);
  const options = await screen.findAllByText(`friends-filter.${name}`);
  fireEvent.click(options[options.length - 1]);
  chosen = name;
};
const open = () =>
  renderWithQueryClient(
    <FriendsList account={mockFullAccount({ name: "good" })} mode="followers" />,
    {
      queryClient: createTestQueryClient()
    }
  );

beforeEach(() => {
  chosen = "filter";
  server.list.mockReset();
});

it("shows everybody again when the filter is set back to all", async () => {
  server.list.mockResolvedValue([seen("bob", 1)]);
  open();
  await waitFor(() => expect(friends()).toEqual(["bob"]));
  await choose("two-years-more");
  await waitFor(() => expect(friends()).toEqual([]));
  await choose("all");
  await waitFor(() => expect(friends()).toEqual(["bob"]));
});

it("lets the reader load more when the filter leaves out all that were loaded", async () => {
  server.list
    .mockResolvedValueOnce([seen("bob", 1), seen("carol", 2)])
    .mockResolvedValueOnce([seen("dave", 900)]);
  open();
  await waitFor(() => expect(friends()).toEqual(["bob", "carol"]));
  await choose("two-years-more");
  await waitFor(() => expect(friends()).toEqual([]));

  expect(loadMore()).not.toBeNull();
  fireEvent.click(loadMore()!);
  await waitFor(() => expect(friends()).toEqual(["dave"]));
  expect(server.list).toHaveBeenLastCalledWith("carol");
  expect(loadMore()).toBeNull();
});

it("offers no more in a search, which is not read by pages", async () => {
  server.list.mockResolvedValue([seen("bob", 1), seen("carol", 2)]);
  open();
  await waitFor(() => expect(loadMore()).not.toBeNull());
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "bo" } });
  expect(loadMore()).toBeNull();
});

it("says so when the next ones cannot be loaded, and tries again", async () => {
  server.list
    .mockResolvedValueOnce([seen("bob", 1), seen("carol", 2)])
    .mockRejectedValueOnce(new Error("502"))
    .mockResolvedValueOnce([seen("dave", 3)]);
  open();
  await waitFor(() => expect(friends()).toEqual(["bob", "carol"]));
  expect(screen.queryByText("g.server-error")).toBeNull();

  fireEvent.click(loadMore()!);
  expect(await screen.findByText("g.server-error")).not.toBeNull();
  expect(friends()).toEqual(["bob", "carol"]);

  fireEvent.click(loadMore()!);
  await waitFor(() => expect(friends()).toEqual(["bob", "carol", "dave"]));
  expect(screen.queryByText("g.server-error")).toBeNull();
});
