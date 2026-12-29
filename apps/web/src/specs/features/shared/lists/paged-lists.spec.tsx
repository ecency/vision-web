import "@testing-library/jest-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  /** Answers with the page at the offset, or throws. */
  page: vi.fn((_offset: number): unknown => ({})),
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
  const options = () => ({
    queryKey: ["the-list"],
    queryFn: async ({ pageParam }: { pageParam: number }) => h.page(pageParam),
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

const LIMIT = 10;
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
/** A library of `total` rows, given out in pages of ten. */
const library = (total: number, extra?: Extra) => (offset: number) => ({
  data: Array.from({ length: Math.min(LIMIT, total - offset) }, (_, i) =>
    item(offset + i + 1, extra)
  ),
  pagination: { total, limit: LIMIT, offset, has_next: offset + LIMIT < total }
});
const down = () => {
  throw new Error("Failed to fetch: 500");
};

const show = (list: React.ReactElement) =>
  render(<QueryClientProvider client={makeQueryClient()}>{list}</QueryClientProvider>);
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

describe.each([
  ["drafts", DRAFTS],
  ["scheduled posts", SCHEDULES],
  ["snippets", SNIPPETS]
])("the search in the %s", (_name, list) => {
  const search = (text: string) =>
    fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });

  it("finds one that is not on the pages loaded so far", async () => {
    h.page.mockImplementation(library(35));
    show(list);
    await screen.findByText("Post number 1.");

    search("number 33.");

    expect(await screen.findByText("Post number 33.")).toBeInTheDocument();
  });

  it("says that there is none only after the last page", async () => {
    let last: (page: unknown) => void = noop;
    h.page.mockImplementation((offset) =>
      offset === 0 ? library(15)(0) : new Promise((resolve) => (last = resolve))
    );
    show(list);
    await screen.findByText("Post number 1.");

    search("nothing like this");

    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(10));
    expect(screen.getByTestId("busy")).toBeInTheDocument();
    expect(screen.queryByText(/g\.no-matches|g\.empty-list/)).toBeNull();
    last(library(15)(10));
    expect(await screen.findByText("g.no-matches")).toBeInTheDocument();
  });

  it("stops at a page that can not be loaded and lets the reader go on", async () => {
    h.page.mockImplementation((offset) => (offset === 0 ? library(15)(0) : down()));
    show(list);
    await screen.findByText("Post number 1.");

    search("number 12.");

    const more = await screen.findByText("g.load-more");
    await waitFor(() => expect(h.page).toHaveBeenLastCalledWith(10));
    const calls = h.page.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(h.page.mock.calls.length).toBe(calls);

    h.page.mockImplementation(library(15));
    fireEvent.click(more);
    expect(await screen.findByText("Post number 12.")).toBeInTheDocument();
  });
});

describe.each([
  ["drafts", DRAFTS, "Post number 1.", {}],
  ["scheduled posts", SCHEDULES, "Post number 1.", {}],
  ["snippets", SNIPPETS, "Post number 1.", {}],
  ["templates", TEMPLATES, "Post number 1.", { meta: { postTemplate: true } }],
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
    h.page.mockImplementation((offset) => {
      const page = library(2, { message: "0a1b2c" })(offset);
      page.data[1].status = 3;
      return page;
    });
    show(SCHEDULES);

    await screen.findByText("Post number 2.");
    expect(screen.queryByText(/schedules\.(waits|failed)/)).toBeNull();
  });
});
