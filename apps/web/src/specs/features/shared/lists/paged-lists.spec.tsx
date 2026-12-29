import "@testing-library/jest-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** Answers with the page of so many rows at the offset, or throws. */
  page: vi.fn((_offset: number, _limit?: number): unknown => ({})),
  remove: vi.fn(async (_: { id: string }): Promise<unknown> => undefined),
  toast: vi.fn()
}));

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getAccessToken: () => "token"
}));
vi.mock("@/api/mutations", () => ({
  useCloneDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteDraft: () => ({ mutateAsync: h.remove, isPending: false }),
  useDeleteSchedule: () => ({ mutateAsync: h.remove, isPending: false }),
  useMoveSchedule: () => ({ mutateAsync: h.remove, isPending: false }),
  useDeleteGalleryImage: () => ({ mutateAsync: h.remove, isPending: false })
}));
vi.mock("@ecency/sdk", async (importOriginal) => {
  const options = (username: string, _code: string, limit: number) => ({
    queryKey: ["the-list", username, limit],
    queryFn: async ({ pageParam }: { pageParam: number }) => h.page(pageParam, limit),
    initialPageParam: 0,
    getNextPageParam: (last: { pagination: { offset: number; limit: number; has_next: boolean } }) =>
      last.pagination.has_next ? last.pagination.offset + last.pagination.limit : undefined,
    retry: false
  });
  return {
    ...(await importOriginal<typeof import("@ecency/sdk")>()),
    useRemoveFragment: () => ({ mutateAsync: h.remove, isPending: false }),
    getDraftsInfiniteQueryOptions: options,
    getSchedulesInfiniteQueryOptions: options,
    getFragmentsInfiniteQueryOptions: options,
    getImagesInfiniteQueryOptions: options
  };
});
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({
    username: "alice",
    activeUser: { username: "alice" },
    account: { name: "alice", reputation: 50 }
  })
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/publish"
}));
vi.mock("@/features/shared", async () => ({
  LinearProgress: () => <div data-testid="busy" />,
  UserAvatar: () => null,
  error: h.toast,
  success: vi.fn(),
  EntryLink: () => null,
  ProfileLink: () => null
}));
vi.mock("@/features/shared/drafts/draft-list-item", () => ({
  DraftListItem: ({ draft }: { draft: { title: string } }) => <div>{draft.title}</div>
}));

import { makeQueryClient } from "@/core/react-query";
import { DraftsList } from "@/features/shared/drafts/drafts-list";
import { Fragments } from "@/features/shared/fragments/fragments-list";
import { GalleryList } from "@/features/shared/gallery/gallery-list";
import { PostTemplatesList } from "@/features/shared/post-templates/post-templates-list";
import { SchedulesList } from "@/features/shared/schedules/schedules-list";

const DATE = "2027-01-10T10:00:00+00:00";
type Extra = Record<string, unknown>;
const item = (n: number, extra: Extra = {}) => ({
  _id: `id-${n}`,
  id: `id-${n}`,
  title: `Post number ${n}.`,
  body: "Words",
  url: `https://images.ecency.com/${n}.png`,
  created: DATE,
  modified: DATE,
  schedule: DATE,
  tags_arr: ["travel"],
  status: 1,
  message: null,
  meta: {},
  ...extra
});
/** A library of `total` rows. */
const library =
  (total: number, extra?: Extra | ((n: number) => Extra)) =>
  (offset: number, limit = 10) => ({
    data: Array.from({ length: Math.min(limit, total - offset) }, (_, i) =>
      item(offset + i + 1, typeof extra === "function" ? extra(offset + i + 1) : extra)
    ),
    pagination: { total, limit, offset, has_next: offset + limit < total }
  });
const down = async () => {
  // Not at once, or React would never see the page being fetched.
  await new Promise((resolve) => setTimeout(resolve, 5));
  throw new Error("Failed to fetch: 500");
};
/** A template shows its title twice. */
const row = async (text: string) => (await screen.findAllByText(text))[0];
const search = (text: string) =>
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });

const show = (list: React.ReactElement, client = makeQueryClient()) =>
  render(<QueryClientProvider client={client}>{list}</QueryClientProvider>);
const noop = () => {};

const DRAFTS = <DraftsList onHide={noop} />;
const SCHEDULES = <SchedulesList onHide={noop} />;
const SNIPPETS = <Fragments onPick={noop} onEdit={noop} onAdd={noop} />;
const TEMPLATES = (
  <PostTemplatesList onApply={noop} onSave={noop} canSave={true} confirmApply={false} />
);

beforeEach(() => {
  vi.clearAllMocks();
  h.remove.mockResolvedValue(undefined);
});
afterEach(cleanup);

const template = { meta: { postTemplate: true } };

describe.each([
  ["drafts", DRAFTS, {}],
  ["scheduled posts", SCHEDULES, {}],
  ["snippets", SNIPPETS, {}],
  ["templates", TEMPLATES, template]
])("the search in the %s", (_name, list, extra) => {
  it("finds one that is not on the pages loaded so far", async () => {
    h.page.mockImplementation(library(250, extra));
    show(list);
    await row("Post number 1.");

    search("number 233.");

    expect(await row("Post number 233.")).toBeInTheDocument();
    // In pages that are big enough for a library of thousands.
    expect(h.page.mock.calls.filter(([, limit]) => limit !== 10)).toEqual([
      [0, 100],
      [100, 100],
      [200, 100]
    ]);
  });

  it("keeps the rows that match while it looks for others", async () => {
    h.page.mockImplementation((offset, limit) =>
      limit === 10 ? library(250, extra)(offset) : new Promise(noop)
    );
    show(list);
    await row("Post number 1.");

    search("number 1.");

    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(0, 100));
    expect(await row("Post number 1.")).toBeInTheDocument();
    expect(screen.queryByText("Post number 2.")).toBeNull();
  });

  it("says that there is none only after the last page", async () => {
    let last: (page: unknown) => void = noop;
    h.page.mockImplementation((offset, limit) =>
      offset === 0 ? library(150, extra)(0, limit) : new Promise((resolve) => (last = resolve))
    );
    show(list);
    await row("Post number 1.");

    search("nothing like this");

    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(100, 100));
    expect(screen.getByTestId("busy")).toBeInTheDocument();
    expect(screen.queryByText(/g\.no-matches|g\.empty-list/)).toBeNull();
    last(library(150, extra)(100, 100));
    expect(await screen.findByText("g.no-matches")).toBeInTheDocument();
  });

  it("stops at a page that can not be loaded and lets the reader go on", async () => {
    h.page.mockImplementation((offset, limit) =>
      offset === 0 ? library(150, extra)(0, limit) : down()
    );
    show(list);
    await row("Post number 1.");

    search("number 112.");

    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(100, 100));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(h.page.mock.calls.filter(([offset]) => offset === 100)).toHaveLength(1);
    expect(screen.getByText("g.list-rest-load-failed")).toBeInTheDocument();
    expect(screen.queryByText("g.no-matches")).toBeNull();

    h.page.mockImplementation(library(150, extra));
    fireEvent.click(screen.getByText("g.try-again"));
    expect(await row("Post number 112.")).toBeInTheDocument();
  });

  // Deleting a row cancels what is on its way.
  it("goes on when its page is cancelled", async () => {
    let answers = false;
    h.page.mockImplementation((offset, limit) =>
      limit === 10 || answers ? library(20, extra)(offset, limit) : new Promise(noop)
    );
    const client = makeQueryClient();
    show(list, client);
    await row("Post number 1.");
    search("number 12.");
    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(0, 100));

    answers = true;
    await act(() => client.cancelQueries({ queryKey: ["the-list"] }));

    expect(await row("Post number 12.")).toBeInTheDocument();
  });

  it("can be changed when nothing could be read for it", async () => {
    h.page.mockImplementation((offset, limit) =>
      limit === 10 ? library(20, extra)(offset) : down()
    );
    show(list);
    await row("Post number 1.");

    search("number 12.");

    expect(await screen.findByText("g.list-load-failed")).toBeInTheDocument();
    expect(screen.queryByText(/g\.no-matches|g\.empty-list/)).toBeNull();
    search("");
    expect(await row("Post number 1.")).toBeInTheDocument();
    expect(screen.queryByText("g.list-load-failed")).toBeNull();
  });
});

it("says that the next pictures can not be loaded", async () => {
  h.page.mockImplementation((offset) => (offset === 0 ? library(12)(0) : down()));
  show(<GalleryList />);
  fireEvent.click(await screen.findByText("g.load-more"));

  expect(await screen.findByText("g.list-rest-load-failed")).toBeInTheDocument();
  h.page.mockImplementation(library(12));
  fireEvent.click(screen.getByText("g.try-again"));
  await waitFor(() => expect(screen.queryByText("g.list-rest-load-failed")).toBeNull());
  expect(screen.queryByText("g.load-more")).toBeNull();
});

describe.each([
  ["drafts", DRAFTS, "Post number 1.", {}],
  ["scheduled posts", SCHEDULES, "Post number 1.", {}],
  ["snippets", SNIPPETS, "Post number 1.", {}],
  ["templates", TEMPLATES, "Post number 1.", template],
  ["pictures", <GalleryList key="g" />, null, {}]
] as const)("the list of %s when it can not be loaded", (_name, list, row, extra) => {
  it("says so, and is there after another try", async () => {
    h.page.mockImplementation(down);
    show(list);

    expect(await screen.findByText("g.list-load-failed")).toBeInTheDocument();
    expect(screen.queryByText("g.empty-list")).toBeNull();

    h.page.mockImplementation(library(1, extra));
    fireEvent.click(screen.getByText("g.try-again"));
    if (row) expect((await screen.findAllByText(row)).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByText("g.list-load-failed")).toBeNull());
  });

  it("still says that an empty one is empty", async () => {
    h.page.mockImplementation(library(0));
    show(list);

    expect(await screen.findByText("g.empty-list")).toBeInTheDocument();
    expect(screen.queryByText("g.list-load-failed")).toBeNull();
  });
});

describe.each([
  ["drafts", DRAFTS, {}],
  ["scheduled posts", SCHEDULES, {}],
  ["snippets", SNIPPETS, {}],
  ["templates", TEMPLATES, template]
])("the list of the %s", (_name, list, extra) => {
  it("shows what was added since it was closed", async () => {
    const client = makeQueryClient();
    h.page.mockImplementation(library(1, extra));
    show(list, client);
    await row("Post number 1.");
    cleanup();

    h.page.mockImplementation(library(2, extra));
    show(list, client);

    expect(await row("Post number 2.")).toBeInTheDocument();
  });
});

describe("a scheduled post that did not go out", () => {
  it.each([
    [2, "Reschedule (5 minutes post limit)", "schedules.waits-post-limit"],
    [2, "Reschedule (Not enough RC)", "schedules.waits-credits"],
    [2, "no answer yet (sent as 0a1b)", "schedules.waits"],
    [4, "missing required posting authority", "schedules.failed-permission"],
    [4, "author/permlink is already in use", "schedules.failed-address"],
    [4, "given up: Reschedule (Not enough RC)", "schedules.failed-credits"],
    [4, "Title is too long (sent as 0a1b 0c2d)", "schedules.failed"],
    [4, null, "schedules.failed-unknown"],
    [5, "skipped", "schedules.failed"]
  ])("with state %i and the note %s says why", async (status, message, text) => {
    h.page.mockImplementation(library(1, { status, message }));
    show(SCHEDULES);

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("is quiet about one that waits for its time or is out", async () => {
    h.page.mockImplementation(library(2, (n) => ({ message: "0a1b2c", status: n === 2 ? 3 : 1 })));
    show(SCHEDULES);

    await screen.findByText("Post number 2.");
    expect(screen.queryByText(/schedules\.(waits|failed)/)).toBeNull();
  });
});

it.each([
  ["moved to the drafts", "schedules.move"],
  ["deleted", "g.delete"]
])("tells why a scheduled post could not be %s", async (_what, title) => {
  h.page.mockImplementation(library(1));
  h.remove.mockRejectedValue(new Error("The server is busy"));
  show(SCHEDULES);

  fireEvent.click(await screen.findByTitle(title));
  fireEvent.click(await screen.findByText("confirm.ok"));

  await waitFor(() => expect(h.toast).toHaveBeenCalledTimes(1));
  expect(h.toast.mock.calls[0][0]).toContain("The server is busy");
});
