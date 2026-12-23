import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, setupModalContainers } from "@/specs/test-utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
vi.mock("@/config", () => ({ EcencyConfigManager: { Conditional: () => null } }));
vi.mock("@/features/shared", () => ({
  AvailableCredits: () => null,
  LoginRequired: () => null,
  ProfileLink: () => null,
  UserAvatar: () => null
}));
vi.mock("@/features/shared/login-required", () => ({ LoginRequired: () => null }));
vi.mock("@/features/shared/quest-streak-chip", () => ({ QuestStreakChip: () => null }));
vi.mock("@/features/shared/video-upload-threespeak", () => ({ VideoUpload: () => null }));
vi.mock("@/api/sdk-mutations/upload-image-retry", () => ({ uploadImageWithRetryPrompt: vi.fn() }));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => vi.fn() }));
vi.mock("@/app/publish/_components/lazy-dictation-dialog", () => ({ LazyDictationDialog: () => null }));
vi.mock("@/features/waves", () => ({
  AVAILABLE_THREAD_HOSTS: ["ecency.waves"],
  useWaveSubmit: () => ({ isPending: false, mutateAsync: vi.fn() })
}));
vi.mock("@/features/waves/components/wave-form/wave-form-toolbar-image-picker", () => ({
  WaveFormToolbarImagePicker: () => null
}));
vi.mock("@/features/waves/components/wave-form/wave-form-emoji-picker", () => ({
  WaveFormEmojiPicker: () => null
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-toolbar-image-picker", () => ({
  DeckThreadsFormToolbarImagePicker: () => null
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-emoji-picker", () => ({
  DeckThreadsFormEmojiPicker: () => null
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-manager", async () => ({
  DeckThreadsFormContext: (await import("react")).createContext({})
}));
vi.mock("@/features/polls", async () => ({
  ...(await vi.importActual<object>("@/features/polls/hooks")),
  ...(await vi.importActual<object>("@/features/polls/components/polls-creation")),
  PollWidget: ({ poll }: { poll: { title: string } }) => <i>{poll.title}</i>
}));

import { DeckThreadsForm } from "@/app/decks/_components/deck-threads-form";
import { PollsCreation, PollsManager } from "@/features/polls";
import { WaveForm } from "@/features/waves/components/wave-form";

const composers: Record<string, (props: { entry: any; replySource?: any }) => React.ReactNode> = {
  waves: (props) => <WaveForm {...props} />,
  decks: (props) => <DeckThreadsForm {...props} inline={true} />
};
const waveWithPoll = mockEntry({
  author: "alice",
  permlink: "w1",
  body: "published",
  json_metadata: {
    content_type: "poll",
    question: "Coffee?",
    choices: ["yes", "no"],
    end_time: 1_900_000_000
  } as any
});
const pollButton = () => screen.queryByRole("button", { name: "polls.add-poll" });
const openPollDialog = async () => {
  await act(async () => void fireEvent.click(pollButton()!));
  return screen.getAllByPlaceholderText<HTMLInputElement>("polls.title-placeholder")[0];
};

beforeEach(() => {
  localStorage.clear();
  setupModalContainers();
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    activeUser: { username: "alice" },
    account: {},
    isLoading: false
  } as any);
});

describe.each(Object.entries(composers))("the wave composer of %s", (_, composer) => {
  it("keeps a half typed poll while a wave with a poll is edited", async () => {
    const draft = render(composer({ entry: undefined }));
    fireEvent.change(await openPollDialog(), { target: { value: "Half a question" } });
    draft.unmount();

    const edit = render(composer({ entry: waveWithPoll }));
    expect(edit.container.textContent).toContain("Coffee?");
    // As in the post editor: votes are cast on the poll as it was published.
    expect(pollButton()).toBeNull();
    edit.unmount();

    render(composer({ entry: undefined }));
    expect((await openPollDialog()).value).toBe("Half a question");
  });

  it("does not offer a half typed poll of a new wave in a reply", async () => {
    const draft = render(composer({ entry: undefined }));
    fireEvent.change(await openPollDialog(), { target: { value: "Half a question" } });
    draft.unmount();

    const reply = render(composer({ entry: undefined, replySource: waveWithPoll }));
    const title = await openPollDialog();
    expect(title.value).toBe("");
    fireEvent.change(title, { target: { value: "Another one" } });
    reply.unmount();

    render(composer({ entry: undefined }));
    expect((await openPollDialog()).value).toBe("Half a question");
  });
});

it("shows a poll that came with a draft of the server as it was attached", () => {
  const poll = {
    title: "Tea?",
    choices: ["yes", "no", "later"],
    endTime: new Date(2100, 0, 2, 10, 30),
    voteChange: false,
    hideVotes: true,
    maxChoicesVoted: 2,
    filters: { accountAge: 30 },
    interpretation: "tokens" as const
  };
  const onAdd = vi.fn();
  render(
    <PollsManager storageKey="poll" persist={false}>
      <PollsCreation
        show={true}
        setShow={() => {}}
        existingPoll={poll}
        onAdd={onAdd}
        onDeletePoll={() => {}}
      />
    </PollsManager>
  );
  fireEvent.click(screen.getByText("polls.update"));
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(poll);
});
