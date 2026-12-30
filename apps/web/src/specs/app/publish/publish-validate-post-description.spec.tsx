import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postBodySummary } from "@ecency/render-helper";
import { SUBMIT_DESCRIPTION_MAX_LENGTH } from "@/app/submit/_consts";
import { useActiveAccount } from "@/core/hooks/use-active-account";

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
// The component reads publish state through the hooks barrel. Hand back the real state
// module only, so the editor and dictation hooks in that barrel are not loaded.
vi.mock("@/app/publish/_hooks", async () =>
  vi.importActual("@/app/publish/_hooks/use-publish-state")
);
// The broadcast hooks only need to exist: nothing here publishes.
const publishApi = vi.hoisted(() => ({ publish: vi.fn(async () => []), schedule: vi.fn() }));
vi.mock("@/app/publish/_api", () => ({
  usePublishApi: () => ({ mutateAsync: publishApi.publish, isPending: false }),
  useScheduleApi: () => ({ mutateAsync: publishApi.schedule, isPending: false }),
  useSaveDraftApi: () => ({ mutateAsync: vi.fn() }),
  useSaveTemplateApi: () => ({ mutateAsync: vi.fn(), isPending: false })
}));
vi.mock("@/app/publish/_components/publish-action-bar-community", () => ({
  PublishActionBarCommunity: () => null
}));
vi.mock("@/app/publish/_components/publish-validate-post-thumbnail-picker", () => ({
  PublishValidatePostThumbnailPicker: () => null
}));
vi.mock("@/app/publish/_components/publish-schedule-dialog", () => ({
  PublishScheduleDialog: () => null
}));
vi.mock("@/app/submit/_components", () => ({
  TagSelector: () => null,
  sanitizeTagInput: (tag: string) => tag.toLowerCase()
}));
vi.mock("@/features/shared/rc-topup/use-rc-topup-action", () => ({
  useRcTopupAction: () => ({ openTopup: vi.fn(), dialog: null })
}));
vi.mock("@/features/shared/points-topup-cta", () => ({ PointsTopupCta: () => null }));
vi.mock("@/features/shared/rc-precheck", () => ({ RcPrecheckBanner: () => null }));
vi.mock("@/features/shared", () => ({
  handleAndReportError: vi.fn(() => true),
  error: vi.fn(),
  AvailableCredits: () => null
}));
vi.mock("@/features/support-ecency", async () => ({
  canFitBeneficiary: () => false,
  fitsBeneficiaryLimits: (await vi.importActual<typeof import("@/features/support-ecency")>("@/features/support-ecency")).fitsBeneficiaryLimits,
  isSupportEcencyRow: () => false,
  SUPPORT_ECENCY_ACCOUNT: "ecency",
  SUPPORT_ECENCY_DEFAULT_PERCENT: 1,
  useSupportEcencySettingsQuery: () => ({ data: undefined })
}));
vi.mock("@/app/publish/_utils/rc-shortfall", () => ({
  isShortfallStillRelevant: () => false,
  resolveRcShortfall: () => null
}));
// jsdom never fires Image.onload, so the image ratio probe would never settle.
vi.mock("@/features/entry-management/entry-metadata-manager/get-dimensions-from-data-url", () => ({
  getDimensionsFromDataUrl: async () => [0, 0]
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/publish",
  useSearchParams: () => null
}));

import { PublishStateProvider, usePublishState } from "@/app/publish/_hooks/use-publish-state";
import { PublishValidatePost } from "@/app/publish/_components/publish-validate-post";
import { error as feedbackError } from "@/features/shared";
import { renderWithQueryClient } from "@/specs/test-utils";

function renderComposer() {
  const state: { current: ReturnType<typeof usePublishState> | null } = { current: null };
  function Harness({ step }: { step: "edit" | "validation" }) {
    state.current = usePublishState();
    return step === "validation" ? (
      <PublishValidatePost onClose={() => {}} onSuccess={() => {}} />
    ) : null;
  }
  const tree = (step: "edit" | "validation") => (
    <PublishStateProvider>
      <Harness step={step} />
    </PublishStateProvider>
  );
  const { rerender } = renderWithQueryClient(tree("edit"));
  return { state, rerender, tree };
}

// An image only body: the summariser returns nothing for it, which is the case the
// validation step used to repair.
const IMAGE_BODY = "<center>![](https://i.ecency.com/DQmX/a.png)</center>";
const REWRITTEN = "Let me tell you a story about O.\n\nO is short for Orchestrator.";

const summaryOf = (content: string) => postBodySummary(content, SUBMIT_DESCRIPTION_MAX_LENGTH);

// Regression: the validation step generated a description and wrote it back as though the
// author had typed it, so a body edited afterwards published the older text.
describe("publish validation step description", () => {
  beforeEach(() => {
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "author" },
      username: "author",
      account: { name: "author", post_count: 10 },
      isLoading: false
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  it("keeps following the body after the validation step has been open", () => {
    const state: { current: ReturnType<typeof usePublishState> | null } = { current: null };
    function Harness({ step }: { step: "edit" | "validation" }) {
      state.current = usePublishState();
      return step === "validation" ? (
        <PublishValidatePost onClose={() => {}} onSuccess={() => {}} />
      ) : null;
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (step: "edit" | "validation") => (
      <QueryClientProvider client={queryClient}>
        <PublishStateProvider>
          <Harness step={step} />
        </PublishStateProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(tree("edit"));
    act(() => state.current!.setTitle("A photo"));
    act(() => state.current!.setContent(IMAGE_BODY));

    // Continue, then back to the editor, then rewrite the post and continue again.
    rerender(tree("validation"));
    rerender(tree("edit"));
    act(() => state.current!.setContent(REWRITTEN));
    rerender(tree("validation"));

    expect(state.current!.metaDescription).toBe(summaryOf(REWRITTEN));
    // No editor here any more: this keeps a new release from reloading the page.
    expect(document.querySelector("[data-unsaved]")).not.toBeNull();
  });

  it("warns of a large community share, also when it goes to another account", () => {
    const { state, rerender, tree } = renderComposer();
    act(() => state.current!.setTags(["hive-125125"]));
    act(() =>
      state.current!.setBeneficiaries([
        { account: "carol", weight: 3000, src: "COMMUNITY/hive-125125" }
      ])
    );
    rerender(tree("validation"));

    expect(screen.queryAllByText("publish.community-beneficiary.hint")).toHaveLength(1);
  });

  // Hashtags lifted from the body skipped the tag rules the selector applies.
  it("adds only the body hashtags the tag rules accept", () => {
    const { state, rerender, tree } = renderComposer();
    act(() => state.current!.setTags([]));
    act(() =>
      state.current!.setContent(
        "Trip #travel #my-first-post #2026recap #photo-walk #cryptocurrencytradinganalysis"
      )
    );
    rerender(tree("validation"));

    expect(state.current!.tags).toEqual(["travel", "photo-walk"]);
  });

  it("takes no tag from an address, a colour or code", () => {
    const { state, rerender, tree } = renderComposer();
    act(() => state.current!.setTags([]));
    act(() =>
      state.current!.setContent(
        [
          "[setup](https://github.com/a/b#installation) https://a.com/@b/c#comments",
          "`#include` and C#sharp",
          "```\n#define\n```",
          '<span style="color: #fff">white</span>',
          "(#travel) #one#two **#bold** #three/#four a/#five"
        ].join("\n\n")
      )
    );
    rerender(tree("validation"));

    expect(state.current!.tags).toEqual(["travel", "one", "two", "bold", "three", "four"]);
  });

  it("leaves off a tag the author took off, also after going back to the text", () => {
    const { state, rerender, tree } = renderComposer();
    act(() => state.current!.setTags([]));
    act(() => state.current!.setContent("Trip #travel #photo"));
    rerender(tree("validation"));
    act(() => state.current!.setTags(["travel"]));
    rerender(tree("edit"));
    act(() => state.current!.setContent("Trip #travel #photo #sea"));
    rerender(tree("validation"));
    expect(state.current!.tags).toEqual(["travel", "sea"]);

    // The next post starts anew.
    act(() => state.current!.clearAll());
    rerender(tree("edit"));
    act(() => state.current!.setContent("Another #photo"));
    rerender(tree("validation"));
    expect(state.current!.tags).toEqual(["photo"]);
  });

  it("adds one that had no place before once there is a place", () => {
    const { state, rerender, tree } = renderComposer();
    const nine = Array.from({ length: 9 }, (_, i) => `tag-${"abcdefghi"[i]}`);
    act(() => state.current!.setTags(nine));
    act(() => state.current!.setContent("Trip #travel #photo"));
    rerender(tree("validation"));
    expect(state.current!.tags).toEqual([...nine, "travel"]);

    act(() => state.current!.setTags(nine.slice(1)));
    rerender(tree("edit"));
    rerender(tree("validation"));
    expect(state.current!.tags).toEqual([...nine.slice(1), "photo"]);
  });
});

// Safari 12 has no String.prototype.matchAll (#1701): body hashtags must still be read.
describe("publish validation step hashtags without matchAll", () => {
  const nativeMatchAll = String.prototype.matchAll;
  beforeEach(() => {
    // @ts-expect-error simulating an engine without matchAll
    delete String.prototype.matchAll;
  });
  afterEach(() => {
    String.prototype.matchAll = nativeMatchAll;
  });

  it("adds the body hashtags", () => {
    const { state, rerender, tree } = renderComposer();
    act(() => state.current!.setTags([]));
    act(() => state.current!.setContent("Trip #travel #photo-walk"));
    rerender(tree("validation"));

    expect(state.current!.tags).toEqual(["travel", "photo-walk"]);
  });
});

describe("publish validation step tag check", () => {
  beforeEach(() => {
    publishApi.publish.mockClear();
    vi.mocked(feedbackError).mockClear();
    vi.mocked(useActiveAccount).mockReturnValue({
      activeUser: { username: "author" },
      username: "author",
      account: { name: "author", post_count: 10 },
      isLoading: false
    } as unknown as ReturnType<typeof useActiveAccount>);
  });

  function openWithTags(tags: string[], loadedDraftTags: string[] = []) {
    const composer = renderComposer();
    act(() => composer.state.current!.setTitle("A title"));
    act(() => composer.state.current!.setContent("Some words about travel."));
    act(() => composer.state.current!.setTags(tags));
    act(() => composer.state.current!.setLoadedDraftTags(loadedDraftTags));
    composer.rerender(composer.tree("validation"));
    return composer;
  }

  it("refuses to publish a tag the rules reject", async () => {
    openWithTags(["travel", "2026recap"]);

    await act(async () => fireEvent.click(screen.getByText("publish.publish-now")));

    expect(publishApi.publish).not.toHaveBeenCalled();
    expect(feedbackError).toHaveBeenCalledWith("tag-selector.limited_firstchar");
  });

  // Drafts are shared with mobile, which accepts tags such as 3speak.
  it("publishes the tags the draft was opened with", async () => {
    openWithTags(["travel", "3speak"], ["travel", "3speak"]);

    await act(async () => fireEvent.click(screen.getByText("publish.publish-now")));

    expect(feedbackError).not.toHaveBeenCalled();
    expect(publishApi.publish).toHaveBeenCalled();
  });

  // The step rewrites loaded tags on mount (lowercase, charset, length), so the
  // snapshot has to be compared in that form or the tag loses its exemption.
  it("keeps a draft tag exempt after the step normalises it", async () => {
    openWithTags(["travel", "Photo-"], ["travel", "Photo-"]);

    await act(async () => fireEvent.click(screen.getByText("publish.publish-now")));

    expect(feedbackError).not.toHaveBeenCalled();
    expect(publishApi.publish).toHaveBeenCalled();
  });

  describe("checks the poll before it is sent for good", () => {
    const poll = {
      title: "Tea?",
      choices: ["yes", "no"],
      voteChange: true,
      hideVotes: false,
      maxChoicesVoted: 1,
      filters: { accountAge: 1 },
      endTime: new Date(Date.now() + 86400_000),
      interpretation: "number_of_votes"
    };
    async function send(fields: object, schedule?: Date) {
      const { state } = openWithTags(["travel"]);
      act(() => state.current!.setPoll({ ...poll, ...fields }));
      act(() => state.current!.setSchedule(schedule));
      const label = schedule ? "publish.schedule-now" : "publish.publish-now";
      await act(async () => fireEvent.click(screen.getByText(label)));
    }

    it.each([
      ["one that is over", { endTime: new Date(Date.now() - 1000) }, "polls.over-too-early"],
      ["one without a question", { title: " " }, "polls.incomplete"],
      ["one with an empty answer", { choices: ["yes", ""] }, "polls.incomplete"],
      ["one with the same answer twice", { choices: ["yes", "yes "] }, "polls.incomplete"],
      ["one of an old draft without answers", { choices: undefined }, "polls.incomplete"]
    ])("refuses %s", async (_name, fields, message) => {
      await send(fields);
      expect(publishApi.publish).not.toHaveBeenCalled();
      expect(feedbackError).toHaveBeenCalledWith(message);
    });

    it("refuses one that is over before the post goes out", async () => {
      await send({}, new Date(Date.now() + 2 * 86400_000));
      expect(publishApi.schedule).not.toHaveBeenCalled();
      expect(feedbackError).toHaveBeenCalledWith("polls.over-too-early");
    });

    it("refuses one that is over when the date of the post is over, too", async () => {
      await send(
        { endTime: new Date(Date.now() - 1000) },
        new Date(Date.now() - 2 * 86400_000)
      );
      expect(publishApi.schedule).not.toHaveBeenCalled();
      expect(feedbackError).toHaveBeenCalledWith("polls.over-too-early");
    });

    it("sends one that can be voted on", async () => {
      await send({});
      expect(publishApi.publish).toHaveBeenCalled();
    });
  });

  it.each([
    [89, true],
    [90, false]
  ])("a video post that gives away %d%% more", async (percent, isSent) => {
    const { state } = openWithTags(["travel"]);
    act(() => state.current!.setContent("https://play.3speak.tv/embed?v=a/b"));
    act(() => state.current!.setBeneficiaries([{ account: "friend", weight: percent * 100 }]));
    await act(async () => fireEvent.click(screen.getByText("publish.publish-now")));

    expect(publishApi.publish).toHaveBeenCalledTimes(isSent ? 1 : 0);
    expect(vi.mocked(feedbackError).mock.calls).toEqual(
      isSent ? [] : [["beneficiary-editor.over-limits"]]
    );
  });

  it("drops the draft exemption when the composer is cleared", () => {
    const { state } = openWithTags(["travel"], ["3speak"]);

    act(() => state.current!.clearAll());

    expect(state.current!.loadedDraftTags).toEqual([]);
  });
});
