import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  validate: (() => undefined) as () => boolean | undefined,
  selectedThumbnail: undefined as string | undefined,
  entry: null as unknown,
  draft: { isError: false, isGone: false } as {
    isError: boolean;
    isGone: boolean;
    isLoading?: boolean;
    stored?: unknown;
  },
  toast: vi.fn()
}));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/app/submit/_components", () => ({
  BeneficiaryEditorDialog: ({ list }: { list: Array<{ account: string; weight: number }> }) => (
    <div data-testid="beneficiaries">
      {list.map((row) => `${row.account} ${row.weight / 100}%`).join(", ")}
    </div>
  ),
  CommunitySelector: () => null,
  EditorActions: (props: { validate: () => boolean; selectedThumbnail?: string }) => {
    h.validate = props.validate;
    h.selectedThumbnail = props.selectedThumbnail;
    return null;
  },
  EditorPanelActions: ({ setAdvanced }: { setAdvanced: (value: boolean) => void }) => (
    <button onClick={() => setAdvanced(true)}>advanced</button>
  ),
  PostSchedulerDialog: () => null,
  SubmitPreviewContent: () => null,
  TagSelector: () => null,
  WordCount: () => null
}));
vi.mock("@/features/shared/editor-toolbar", () => ({
  EditorToolbar: () => null,
  toolbarEventListener: vi.fn()
}));
vi.mock("@/features/shared/feedback", () => ({ error: h.toast, Feedback: () => null }));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => null }));
vi.mock("@/features/shared/theme", () => ({ Theme: () => null }));
vi.mock("@/features/shared/available-credits", () => ({ AvailableCredits: () => null }));
vi.mock("@/features/shared/textarea-autocomplete", () => ({
  TextareaAutocomplete: ({ value, onChange, readOnly }: React.ComponentProps<"textarea">) => (
    <textarea data-testid="body" value={value} onChange={onChange} readOnly={readOnly} />
  )
}));
vi.mock("@/features/support-ecency", async () => ({
  ...(await vi.importActual<object>("@/features/support-ecency")),
  useSupportEcencyBeneficiaryInjection: vi.fn()
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/submit",
  useParams: () => ({}),
  useSearchParams: () => null
}));
vi.mock("@/app/submit/_hooks", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@/app/submit/_hooks");
  const { useEffect } = await import("react");
  return {
    ...actual,
    useApiDraftDetector: (
      _id: unknown,
      onLoad: (draft: unknown) => void,
      onInvalid: () => void
    ) => {
      useEffect(() => {
        h.draft.isGone && onInvalid();
        // Never at once: it comes from a request.
        h.draft.stored && setTimeout(() => onLoad(h.draft.stored));
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return { isError: h.draft.isError, isLoading: !!h.draft.isLoading, retry: vi.fn() };
    },
    useCommunityDetector: vi.fn(),
    useEntryDetector: (_username: string, _permlink: string, onLoad: (entry: unknown) => void) => {
      useEffect(() => {
        h.entry && onLoad(h.entry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
    }
  };
});

import { SubmitWithProvidersPage } from "@/app/submit/_page";
import { NEW_POST_KEYS } from "@/app/submit/_hooks/new-post-storage";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { renderWithQueryClient } from "@/specs/test-utils";

const DAY = 86400_000;
const VIDEO = "https://play.3speak.tv/embed?v=author/abc";
const poll = {
  title: "Tea?",
  choices: ["yes", "no"],
  voteChange: true,
  hideVotes: false,
  maxChoicesVoted: 1,
  filters: { accountAge: 1 },
  endTime: new Date(Date.now() + DAY),
  interpretation: "number_of_votes"
};

/** Opens the new post as it was left, with these settings. */
async function open(settings: Partial<Record<keyof typeof NEW_POST_KEYS, unknown>>, body = "Text") {
  const stored = {
    localDraft: { title: "A title", tags: ["travel"], body, description: null },
    ...settings
  };
  for (const [name, value] of Object.entries(stored)) {
    if (value !== undefined) {
      localStorage.setItem(NEW_POST_KEYS[name as keyof typeof NEW_POST_KEYS], JSON.stringify(value));
    }
  }
  renderWithQueryClient(<SubmitWithProvidersPage path="/submit" />);
  await waitFor(() => expect(h.validate).not.toThrow());
  await act(async () => screen.getAllByText("advanced")[0].click());
  h.toast.mockClear();
}
const check = () => {
  let answer: boolean | undefined;
  act(() => {
    answer = h.validate();
  });
  return answer;
};

beforeEach(() => {
  localStorage.clear();
  h.toast.mockClear();
  h.entry = null;
  h.draft = { isError: false, isGone: false };
  vi.mocked(useActiveAccount).mockReturnValue({
    activeUser: { username: "author" },
    username: "author",
    account: { name: "author" },
    isLoading: false
  } as unknown as ReturnType<typeof useActiveAccount>);
});

describe("the check of a new post on the classic page", () => {
  it.each([
    ["lets a poll go that can be voted on", {}, undefined, true, []],
    [
      "refuses one that is over",
      { endTime: new Date(Date.now() - 1000) },
      undefined,
      false,
      [["polls.over-too-early"]]
    ],
    [
      "refuses one that is over before the post goes out",
      {},
      new Date(Date.now() + 2 * DAY).toISOString(),
      false,
      [["polls.over-too-early"]]
    ],
    [
      "refuses one that is over when the date of the post is over, too",
      { endTime: new Date(Date.now() - 1000) },
      new Date(Date.now() - 2 * DAY).toISOString(),
      false,
      [["polls.over-too-early"]]
    ],
    [
      "refuses one of an old draft that lacks its question and answers",
      { title: undefined, choices: undefined },
      undefined,
      false,
      [["polls.incomplete"]]
    ]
  ])("%s", async (_case, fields, schedule, answer, toasts) => {
    await open({ poll: { ...poll, ...fields }, schedule });
    expect(check()).toBe(answer);
    expect(h.toast.mock.calls).toEqual(toasts);
  });

  it("shows the share of a video among the beneficiaries", async () => {
    await open({ beneficiaries: [{ account: "friend", weight: 8900 }] }, VIDEO);
    expect(screen.getByTestId("beneficiaries").textContent).toBe("friend 89%, threespeakfund 11%");
    expect(check()).toBe(true);
  });

  it("refuses more than the post can give away with it", async () => {
    await open({ beneficiaries: [{ account: "friend", weight: 9000 }] }, VIDEO);
    expect(check()).toBe(false);
    expect(h.toast.mock.calls).toEqual([["beneficiary-editor.over-limits"]]);
  });
});

// The page is as high as the screen, so nothing can be scrolled out from under the bar.
it("the classic page leaves room for the bar at the bottom of a phone", async () => {
  await open({});
  const page = document.querySelector(".submit-page");
  expect(page?.classList.contains("pb-24")).toBe(true);
  expect(page?.classList.contains("md:pb-0")).toBe(true);
});

it("refuses more beneficiaries than a post can have", async () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ account: `friend-${i}`, weight: 100 }));
  await open({ beneficiaries: rows(9) });
  expect(check()).toBe(false);
  expect(h.toast.mock.calls).toEqual([["beneficiary-editor.over-limits"]]);
});

describe("a draft on the classic page", () => {
  it.each([
    ["could not be loaded", { isError: true, isGone: false }, "g.list-load-failed"],
    ["is gone", { isError: false, isGone: true }, "publish.no-draft-title"]
  ])("that %s is told about", async (_case, draft, text) => {
    h.draft = draft;
    renderWithQueryClient(<SubmitWithProvidersPage path="/draft/d1" draftId="d1" />);

    await waitFor(() => expect(h.toast.mock.calls).toEqual([[text]]));
  });
});

const A = "https://i.ecency.com/a.png";
const B = "https://i.ecency.com/b.png";
const AS_HTML = "https://images.ecency.com/p/abc?mode=fit&amp;width=9&amp;height=9";
const DECODED = "https://images.ecency.com/p/abc?mode=fit&width=9&height=9";

describe("a draft on its way to the classic page", () => {
  const show = () =>
    renderWithQueryClient(<SubmitWithProvidersPage path="/draft/d1" draftId="d1" />);
  const fields = () => [
    screen.getByPlaceholderText<HTMLInputElement>("submit.title-placeholder").readOnly,
    screen.getByTestId<HTMLTextAreaElement>("body").readOnly
  ];

  // It replaces what stands there.
  it("lets nothing be typed until it is there", async () => {
    h.draft = { isError: false, isGone: false, isLoading: true };
    show();
    expect(fields()).toEqual([true, true]);
  });

  it.each([
    ["is there", { stored: { _id: "d1", title: "T", body: "b", tags: "", meta: {} } }],
    ["could not be loaded", { isError: true, isLoading: false }]
  ])("lets the author type once it %s", async (_case, draft) => {
    h.draft = { isError: false, isGone: false, isLoading: true, ...draft };
    show();
    await waitFor(() => expect(fields()).toEqual([false, false]));
  });

  it("keeps the cover its author chose", async () => {
    const body = `![](${A}) <img src="${AS_HTML}">`;
    const meta = { image: [AS_HTML, A] };
    h.draft.stored = { _id: "d1", title: "T", body, tags: "", meta };
    show();
    await waitFor(() => expect(h.selectedThumbnail).toBe(DECODED));
  });
});

describe("the cover of an edited post whose picture leaves the text", () => {

  it.each([
    ["goes when it was the only one", [A], `![](${A})`, "nothing", undefined],
    ["is the next one when it was the first", [A, B], `![](${A}) ![](${B})`, `![](${B})`, B],
    ["stays when its author chose it", [B, A], `![](${A}) ![](${B})`, `![](${A})`, B],
    [
      "stays when its address was saved the way HTML writes it",
      [AS_HTML, A],
      `![](${A}) <img src="${AS_HTML}">`,
      `![](${A})`,
      DECODED
    ]
  ])("%s", async (_case, image, body, edited, cover) => {
    h.entry = {
      author: "author",
      permlink: "a-post",
      category: "travel",
      title: "A title",
      body,
      json_metadata: { tags: ["travel"], image, thumbnails: [image[0]] }
    };
    renderWithQueryClient(
      <SubmitWithProvidersPage path="/@author/a-post/edit" username="author" permlink="a-post" />
    );
    await waitFor(() => expect(h.selectedThumbnail).toBe(image[0].replace(/&amp;/g, "&")));

    await act(async () => {
      fireEvent.change(screen.getByTestId("body"), { target: { value: edited } });
    });
    expect(h.selectedThumbnail).toBe(cover);
  });
});
