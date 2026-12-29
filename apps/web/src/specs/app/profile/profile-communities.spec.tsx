import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  activeUser: null as { username: string } | null,
  list: vi.fn()
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountSubscriptionsQueryOptions: (username?: string) => ({
    queryKey: ["subscriptions", username],
    enabled: !!username,
    queryFn: () => h.list(username)
  }),
  getCommunityQueryOptions: (name: string) => ({
    queryKey: ["community", name],
    queryFn: () => ({ name, title: `Title of ${name}` })
  })
}));
vi.mock("@/utils", async () => await vi.importActual("@/utils"));
vi.mock("next/navigation", () => ({ useParams: () => ({ username: "%40alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: h.activeUser })
}));
vi.mock("@/app/_components", () => ({
  CommunityListItem: ({ community }: { community: { title: string } }) => <h2>{community.title}</h2>
}));

import { getAccountFullQueryOptions } from "@ecency/sdk";
import { ProfileCommunities } from "@/app/(dynamicPages)/profile/[username]/communities/_page";

const EMPTY = "profile.empty-communities";
const OWN = "profile.create-community";
const LISTS = [
  ["hive-1", "B", "guest", ""],
  ["hive-2", "A", "guest", ""],
  ["hive-3", "C", "guest", ""]
];
const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
let client: QueryClient;
let root: Root | undefined;
const page = (queryClient = client) => (
  <QueryClientProvider client={queryClient}>
    <ProfileCommunities account={{ name: "alice" } as never} />
  </QueryClientProvider>
);
const titles = () => screen.getAllByRole("heading").map((title) => title.textContent);

beforeEach(() => {
  client = newClient();
  // As the card of the profile has it.
  client.setQueryData(getAccountFullQueryOptions("alice").queryKey, { name: "alice" } as never);
  h.activeUser = null;
  h.list.mockReset().mockResolvedValue(LISTS);
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  cleanup();
  document.body.innerHTML = "";
});

it("does not say in the served page that there are none, and keeps that page", async () => {
  const host = document.createElement("div");
  host.innerHTML = renderToString(page(newClient()));
  expect(host.innerHTML).not.toContain(EMPTY);

  // The list is known before this part of the page is there, as on one's own profile.
  client.setQueryData(["subscriptions", "alice"], LISTS);
  document.body.append(host);
  const onRecoverableError = vi.fn();
  await act(async () => void (root = hydrateRoot(host, page(), { onRecoverableError })));
  await waitFor(() => expect(titles()).toHaveLength(3));
  expect(onRecoverableError).not.toHaveBeenCalled();
});

it.each([
  ["a visitor", null, false],
  ["another account", { username: "bob" }, false],
  ["the owner", { username: "alice" }, true]
])("tells %s that there are none once that is known", async (_, activeUser, isOwn) => {
  h.activeUser = activeUser;
  h.list.mockResolvedValue([]);
  render(page());
  expect(screen.queryByText(EMPTY)).toBeNull();
  await screen.findByText(EMPTY);
  expect(!!screen.queryByText(OWN)).toBe(isOwn);
});

it("says that it could not be read, and reads it again on request", async () => {
  h.list.mockRejectedValueOnce(new Error("no answer"));
  render(page());
  fireEvent.click(await screen.findByText("g.try-again"));
  expect(screen.queryByText(EMPTY)).toBeNull();
  await waitFor(() => expect(titles()).toHaveLength(3));
});

it("sorts, says how, and leaves the list as others read it", async () => {
  render(page());
  await waitFor(() =>
    expect(titles()).toEqual(["Title of hive-2", "Title of hive-1", "Title of hive-3"])
  );
  fireEvent.click(screen.getByText("sort-trending-tags.ascending", { selector: "button *" }));
  fireEvent.click(await screen.findByText("sort-trending-tags.descending"));
  expect(titles()).toEqual(["Title of hive-3", "Title of hive-1", "Title of hive-2"]);
  expect(
    screen.getByText("sort-trending-tags.descending", { selector: "button *" })
  ).toBeInTheDocument();
  expect(
    client.getQueryData<string[][]>(["subscriptions", "alice"])!.map(([name]) => name)
  ).toEqual(["hive-1", "hive-2", "hive-3"]);
});
