import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { getNotifications } from "@ecency/sdk";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getNotifications: vi.fn()
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: (username: string) => username
}));
// The virtual list renders no rows without a layout.
vi.mock("react-virtualized", async () => ({
  ...(await vi.importActual<object>("react-virtualized")),
  AutoSizer: ({ children }: any) => children({ height: 5000, width: 400 })
}));
vi.mock("@/app/decks/_components/columns/content-viewer", () => ({ DeckPostViewer: () => null }));
vi.mock("@/app/decks/_components/columns/deck-login-overlay-placeholder", () => ({
  DeckLoginOverlayPlaceholder: () => null
}));
vi.mock("@/app/decks/_components/columns/deck-items", () => ({
  ShortListItemSkeleton: () => <i>loading</i>
}));
vi.mock("@/features/shared", () => ({
  error: vi.fn(),
  // A click stands for the row being drawn, which happens when it is close to the screen.
  NotificationListItem: ({ notification, onMounted }: any) => (
    <button data-testid="row" onClick={onMounted}>
      {notification.id}
    </button>
  )
}));

import { DeckNotificationsColumn } from "@/app/decks/_components/columns/deck-notifications-column";

/** What the server has, newest first, by account and filter. */
let server: Record<string, string[]>;
let requests: string[];
let gate: Promise<void> | null;

const column = (contentType: string) => (
  <DeckNotificationsColumn
    id="n"
    settings={{ username: "alice", contentType, updateIntervalMs: 60_000 }}
  />
);
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const scrollToEnd = () =>
  act(async () => void fireEvent.click(screen.getAllByTestId("row").at(-1)!));
const reload = () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: "decks.reload" })));
const newRowsButton = (view: { container: HTMLElement }) =>
  view.container.querySelector<HTMLElement>(".new-coming-data.active");
const login = (username: string) =>
  vi.mocked(useActiveAccount).mockReturnValue({ username, activeUser: { username } } as any);
const start = async (contentType: string) => {
  const view = renderWithQueryClient(column(contentType), { queryClient: makeQueryClient() });
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  return view;
};

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as any;
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
  requests = [];
  gate = null;
  server = {
    "alice/rvotes": ["v7", "v6", "v5", "v4", "v3", "v2", "v1"],
    "alice/mentions": ["m4", "m3", "m2", "m1"],
    "alice/reblogs": ["r1"],
    "bob/mentions": ["b4", "b3", "b2", "b1"]
  };
  login("alice");
  vi.mocked(getNotifications).mockImplementation(async (code, filter, since) => {
    const list = server[`${code}/${filter}`];
    requests.push(`${code}/${filter}/${since ?? "start"}`);
    const page = list.slice(since ? list.indexOf(since) + 1 : 0).slice(0, 3);
    if (gate) await gate;
    return page.map((id) => ({ id })) as any;
  });
});

it("goes on below after a reload, while a new one waits behind the button", async () => {
  const view = await start("rvotes");
  await scrollToEnd();
  expect(rows()).toEqual(["v7", "v6", "v5", "v4", "v3", "v2"]);

  server["alice/rvotes"].unshift("v8");
  await reload();
  expect(requests.at(-1)).toBe("alice/rvotes/start");
  await scrollToEnd();
  expect(rows()).toEqual(["v7", "v6", "v5", "v4", "v3", "v2", "v1"]);

  fireEvent.click(within(newRowsButton(view)!).getByRole("button"));
  expect(rows()).toEqual(["v8", "v7", "v6", "v5", "v4", "v3", "v2", "v1"]);
});

it.each<[string, () => void, string[]]>([
  ["filter", () => {}, ["m4", "m3", "m2", "m1"]],
  ["account", () => login("bob"), ["b4", "b3", "b2", "b1"]]
])("another %s starts over after the end of the former one", async (_, change, all) => {
  const view = await start("reblogs");
  await scrollToEnd();
  expect(requests).toEqual(["alice/reblogs/start", "alice/reblogs/r1"]);

  change();
  view.rerender(column("mentions"));
  await waitFor(() => expect(rows()).toEqual(all.slice(0, 3)));
  await scrollToEnd();
  expect(rows()).toEqual(all);
});

it("drops the late answer of a filter that is not picked any more", async () => {
  const view = await start("reblogs");
  let answer = () => {};
  gate = new Promise((resolve) => (answer = resolve));
  view.rerender(column("rvotes"));
  await waitFor(() => expect(requests.at(-1)).toBe("alice/rvotes/start"));

  gate = null;
  view.rerender(column("mentions"));
  await waitFor(() => expect(rows()).toEqual(["m4", "m3", "m2"]));
  await act(async () => answer());
  expect(rows()).toEqual(["m4", "m3", "m2"]);
  expect(newRowsButton(view)).toBeNull();
});
