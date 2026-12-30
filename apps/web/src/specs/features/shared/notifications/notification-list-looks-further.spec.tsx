import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

const api = vi.hoisted(() => ({ list: vi.fn<(page: number) => Promise<unknown[]>>() }));

vi.mock("@ecency/sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ecency/sdk")>()),
  getNotificationsInfiniteQueryOptions: (username?: string, _code?: string, filter?: string) => ({
    queryKey: ["notifications", "list", username, filter],
    queryFn: ({ pageParam }: { pageParam: number }) => api.list(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: unknown[], pages: unknown[]) =>
      last.length ? pages.length : undefined,
    enabled: !!username
  })
}));

const activeAccount = { activeUser: { username: "tester" } };
vi.mock("@/core/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/core/hooks")>()),
  useActiveAccount: () => activeAccount
}));
vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getAccessToken: () => "token"
}));
vi.mock("@/features/shared/notifications/notification-list-item", () => ({
  NotificationListItem: ({ notification }: { notification: { id: string } }) => (
    <div data-testid="row">{notification.id}</div>
  )
}));

import { NotificationList } from "@/features/shared/notifications/notification-list";
import { NotificationFilter, NotificationViewType } from "@/enums";

const ROWS_THAT_FIT = 8;
const PAGE = 10;

/** As a browser does it: where the end of the list is when the watching begins, then each change of it. */
class FakeIntersectionObserver {
  static all = new Set<FakeIntersectionObserver>();
  constructor(private callback: IntersectionObserverCallback) {}
  report(isIntersecting: boolean) {
    this.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    );
  }
  observe() {
    FakeIntersectionObserver.all.add(this);
    setTimeout(() => {
      if (FakeIntersectionObserver.all.has(this)) {
        this.report(screen.queryAllByTestId("row").length < ROWS_THAT_FIT);
      }
    }, 0);
  }
  unobserve() {}
  disconnect() {
    FakeIntersectionObserver.all.delete(this);
  }
  takeRecords() {
    return [];
  }
}

const scrollToEnd = () =>
  act(async () => FakeIntersectionObserver.all.forEach((observer) => observer.report(true)));

const pageOf = (page: number, isRead: (row: number) => boolean) =>
  Array.from({ length: PAGE }, (_, i) => {
    const row = page * PAGE + i;
    return { id: `n${row}`, type: "vote", read: isRead(row) ? 1 : 0, gk: "2026-11-15", gkf: false };
  });

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
const rows = () => screen.queryAllByTestId("row").map((row) => row.textContent);
const requested = () => api.list.mock.calls.map(([page]) => page);

const view = (status: NotificationViewType, filter?: NotificationFilter) => (
  <NotificationList currentStatus={status} filter={filter} selectNotification={() => undefined} />
);

describe("a view of the notifications whose rows are further back", () => {
  beforeEach(() => {
    api.list.mockReset();
    FakeIntersectionObserver.all.clear();
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("finds the read ones behind a page of unread ones", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, (row) => row >= 25));
    renderWithQueryClient(view(NotificationViewType.READ));

    expect(await screen.findByText("n25")).toBeInTheDocument();
    await settle();
    // The third page has only five of them, which do not fill the panel yet.
    expect(rows()).toHaveLength(15);
    expect(Math.max(...requested())).toBe(3);
  });

  it("says that there is nothing when it has seen them all", async () => {
    api.list.mockImplementation(async (page) => (page < 3 ? pageOf(page, () => true) : []));
    renderWithQueryClient(view(NotificationViewType.UNREAD));

    expect(await screen.findByText("g.empty-list")).toBeInTheDocument();
    expect(Math.max(...requested())).toBe(3);
  });

  it("stops to ask instead of loading everything, and goes on when told to", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, (row) => row !== 73));
    const { container } = renderWithQueryClient(view(NotificationViewType.UNREAD));

    const more = await screen.findByRole("button", { name: "g.load-more" });
    await settle();
    expect(Math.max(...requested())).toBe(4);
    expect(screen.getByText("notifications.none-in-latest")).toBeInTheDocument();
    expect(screen.queryByText("g.empty-list")).not.toBeInTheDocument();
    expect(container.querySelector(".linear-progress")).toBeNull();

    fireEvent.click(more);
    expect(await screen.findByText("n73")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "g.load-more" })).toBeInTheDocument();
    await settle();
    expect(screen.queryByText("notifications.none-in-latest")).not.toBeInTheDocument();
    expect(Math.max(...requested())).toBe(9);
  });

  it("does not look further back each time the panel is opened", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, () => true));
    const { unmount, queryClient } = renderWithQueryClient(view(NotificationViewType.UNREAD));
    await screen.findByRole("button", { name: "g.load-more" });
    unmount();

    renderWithQueryClient(view(NotificationViewType.UNREAD), { queryClient });
    await settle();
    expect(screen.getByRole("button", { name: "g.load-more" })).toBeInTheDocument();
    expect(Math.max(...requested())).toBe(4);
  });

  it("begins anew for another type of notifications", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, () => true));
    const { rerender } = renderWithQueryClient(view(NotificationViewType.UNREAD));
    fireEvent.click(await screen.findByRole("button", { name: "g.load-more" }));
    await waitFor(() => expect(Math.max(...requested())).toBe(9));

    await settle();
    api.list.mockClear();
    rerender(view(NotificationViewType.UNREAD, NotificationFilter.VOTES));
    await settle();
    expect(Math.max(...requested())).toBe(4);
  });

  it("shows that it is looking", async () => {
    let answer: (rows: unknown[]) => void = () => undefined;
    api.list.mockImplementation((page) =>
      page === 0
        ? Promise.resolve(pageOf(0, () => true))
        : new Promise((resolve) => (answer = resolve))
    );
    const { container } = renderWithQueryClient(view(NotificationViewType.UNREAD));
    await waitFor(() => expect(requested()).toContain(1));

    // In front of the list: what is behind it is cut off at the lower edge of the panel.
    expect(container.querySelector(".linear-progress + .list-body")).not.toBeNull();
    expect(screen.queryByText("g.empty-list")).not.toBeInTheDocument();
    await act(async () => answer([]));
    expect(await screen.findByText("g.empty-list")).toBeInTheDocument();
    expect(container.querySelector(".linear-progress")).toBeNull();
  });

  it("does not hide that a refresh failed", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, (row) => row >= 45));
    const { queryClient } = renderWithQueryClient(view(NotificationViewType.READ));
    await screen.findByText("n45");
    await settle();

    api.list.mockRejectedValue(new Error("503"));
    await act(() => queryClient.refetchQueries({ queryKey: ["notifications", "list"] }));
    api.list.mockImplementation(async (page) => pageOf(page, (row) => row >= 45));
    await settle();
    expect(screen.getByText("notifications.refresh-failed")).toBeInTheDocument();
  });

  it("goes on for as long as the reader scrolls", async () => {
    api.list.mockImplementation(async (page) => pageOf(page, () => true));
    renderWithQueryClient(view(NotificationViewType.ALL));
    await screen.findByText("n0");
    await settle();
    expect(requested()).not.toContain(1);

    for (let page = 1; page <= 8; page++) {
      await scrollToEnd();
      expect(await screen.findByText(`n${page * PAGE}`)).toBeInTheDocument();
      await settle();
    }
    expect(screen.queryByRole("button", { name: "g.load-more" })).not.toBeInTheDocument();
  });
});
