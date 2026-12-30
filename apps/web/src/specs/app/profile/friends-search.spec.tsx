import { fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { createTestQueryClient, mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";

const row = (name: string) => ({ name, full_name: "", reputation: 60, active: "2026-01-01" });
const server = vi.hoisted(() => ({ list: vi.fn(), search: vi.fn() }));

vi.mock("@/features/shared", () => ({ LinearProgress: () => <p>loading</p> }));
vi.mock("@/app/(dynamicPages)/profile/[username]/_components/friends/friend-list-item", () => ({
  FriendListItem: ({ item }: { item: { name: string } }) => <p>{item.name}</p>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getFriendsInfiniteQueryOptions: () => ({
    queryKey: ["friends"],
    queryFn: server.list,
    initialPageParam: "",
    getNextPageParam: () => undefined
  }),
  getSearchFriendsQueryOptions: (_name: string, _mode: string, query: string) => ({
    queryKey: ["friends-search", query],
    queryFn: () => server.search(query),
    enabled: false
  })
}));

import { FriendsList } from "@/app/(dynamicPages)/profile/[username]/_components/friends/friends-list";

beforeEach(() => {
  server.list.mockReset().mockResolvedValue([row("bob")]);
  server.search.mockReset();
});

const open = () =>
  renderWithQueryClient(<FriendsList account={mockFullAccount({ name: "good" })} mode="followers" />, {
    queryClient: createTestQueryClient()
  });
const type = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });
const send = () => fireEvent.keyDown(screen.getByRole("textbox"), { keyCode: 13 });

it("says that a search failed and offers to try it again", async () => {
  open();
  await screen.findByText("bob");
  server.search.mockRejectedValueOnce(new Error("no node")).mockResolvedValue([row("alice")]);
  type("ali");
  send();

  const retry = await screen.findByRole("button", { name: "g.retry" });
  expect(screen.queryByText("g.empty-list")).toBeNull();
  fireEvent.click(retry);
  await screen.findByText("alice");
});

it("does not say that there is nobody before the search was sent", async () => {
  open();
  await screen.findByText("bob");
  server.search.mockResolvedValue([]);
  type("ali");
  expect(screen.queryByText("g.empty-list")).toBeNull();
  send();
  await screen.findByText("g.empty-list");
});

it("says that the list itself could not be read", async () => {
  server.list.mockReset().mockRejectedValueOnce(new Error("no node")).mockResolvedValue([row("bob")]);
  open();
  fireEvent.click(await screen.findByRole("button", { name: "g.retry" }));
  await screen.findByText("bob");
  await waitFor(() => expect(screen.queryByRole("button", { name: "g.retry" })).toBeNull());
});
