import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  uploads: [] as {
    file: string;
    signal: AbortSignal;
    end: (url?: string) => void;
    ask: (isAsking: boolean) => void;
  }[],
  sent: [] as any[]
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}));
vi.mock("next/image", () => ({ default: ({ src }: { src: string }) => <img src={src} alt="" /> }));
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
  UserAvatar: () => null,
  error: vi.fn()
}));
vi.mock("@/features/shared/login-required", () => ({ LoginRequired: () => null }));
vi.mock("@/features/shared/quest-streak-chip", () => ({ QuestStreakChip: () => null }));
vi.mock("@/features/shared/gallery", () => ({ GalleryDialog: () => null }));
vi.mock("@/features/shared/editor-toolbar/add-image", () => ({ AddImage: () => null }));
vi.mock("@/features/shared/video-upload-threespeak", () => ({
  VideoUpload: ({ onVideoUploaded }: any) => (
    <button
      onClick={() => onVideoUploaded("https://video.test/1", "https://images.test/frame.png")}
    >
      video
    </button>
  )
}));
vi.mock("@/api/sdk-mutations/upload-image-retry", () => ({
  // It may have its answer already when it is called off.
  uploadImageWithRetryPrompt: (
    file: File,
    _user: string,
    signal: AbortSignal,
    ask: (isAsking: boolean) => void
  ) => new Promise((resolve) => h.uploads.push({ file: file.name, signal, end: resolve, ask }))
}));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => vi.fn() }));
vi.mock("@/app/publish/_components/lazy-dictation-dialog", () => ({
  LazyDictationDialog: () => null
}));
vi.mock("@/features/waves", () => ({
  AVAILABLE_THREAD_HOSTS: ["ecency.waves"],
  useWaveSubmit: (_entry: unknown, _parent: unknown, onSuccess: (item: unknown) => void) => ({
    isPending: false,
    mutateAsync: async (body: unknown) => {
      h.sent.push(body);
      onSuccess({});
    }
  })
}));
vi.mock("@/features/waves/components/wave-form/wave-form-emoji-picker", () => ({
  WaveFormEmojiPicker: () => null
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-emoji-picker", () => ({
  DeckThreadsFormEmojiPicker: () => null
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-manager", async () => ({
  DeckThreadsFormContext: (await import("react")).createContext({})
}));
vi.mock("@/features/polls", async () => ({
  ...(await vi.importActual<object>("@/features/polls/hooks")),
  PollsCreation: () => null,
  PollWidget: () => null
}));

import { DeckThreadsForm } from "@/app/decks/_components/deck-threads-form";
import { WaveForm } from "@/features/waves/components/wave-form";

const composers = {
  waves: () => <WaveForm entry={undefined} />,
  decks: () => <DeckThreadsForm inline={true} />
};
const signIn = (username: string | null) =>
  vi.mocked(useActiveAccount).mockReturnValue({
    username,
    activeUser: username ? { username } : null,
    account: {},
    isLoading: false
  } as any);
const image = (name: string) => `https://images.test/${name}`;
const photo = (name: string) => new File(["x"], name, { type: "image/png" });
const end = (name: string, url?: string) =>
  act(async () => h.uploads.find(({ file }) => file === name)!.end(url));

const open = (Composer: () => React.ReactElement) => {
  const view = render(<Composer />);
  const form = view.container;
  const input = form.querySelector<HTMLInputElement>('input[type="file"]')!;
  const area = form.querySelector("textarea")!;
  fireEvent.change(area, { target: { value: "a small grey cat in the evening sun" } });
  return {
    ...view,
    input,
    show: () => view.rerender(<Composer />),
    submit: () =>
      screen.getByRole("button", {
        name: /^decks\.threads-form\.(login-and-)?publish$/
      }) as HTMLButtonElement,
    images: () => [...form.querySelectorAll("img")].map((img) => img.getAttribute("src")),
    pick: (name: string) =>
      act(async () => void fireEvent.change(input, { target: { files: [photo(name)] } })),
    paste: (name: string) =>
      act(async () => {
        fireEvent.paste(area, {
          clipboardData: {
            getData: () => "",
            items: [{ type: "image/png", getAsFile: () => photo(name) }]
          }
        });
      })
  };
};

beforeEach(() => {
  localStorage.clear();
  h.uploads.length = 0;
  h.sent.length = 0;
  signIn("alice");
});

describe.each(Object.entries(composers))("a picture for a wave in %s", (_, composer) => {
  it("is waited for", async () => {
    const form = open(composer);
    expect(form.submit()).toBeEnabled();
    await form.pick("cat.png");
    expect(form.submit()).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("ecency-images.uploading");

    await end("cat.png", image("cat.png"));
    expect(form.submit()).toBeEnabled();
    expect(screen.queryByRole("status")).toBeNull();
    expect(form.images()).toEqual([image("cat.png")]);
  });

  it("does not hold the wave back when its upload failed or was given up", async () => {
    const form = open(composer);
    await form.pick("cat.png");
    await end("cat.png");
    expect([form.submit().disabled, form.images()]).toEqual([false, []]);

    await form.pick("dog.png");
    fireEvent.click(screen.getByRole("button", { name: "g.cancel" }));
    expect(form.submit()).toBeEnabled();
    expect(h.uploads.at(-1)!.signal.aborted).toBe(true);
    await end("dog.png", image("dog.png"));
    expect(form.images()).toEqual([]);
  });

  it("does not hold the wave back while the reader is asked to try again", async () => {
    const form = open(composer);
    await form.pick("cat.png");
    const { ask, signal } = h.uploads[0];
    act(() => ask(true));
    expect([form.submit().disabled, screen.queryByRole("status")]).toEqual([false, null]);
    act(() => ask(false));
    expect(form.submit()).toBeDisabled();
    act(() => ask(true));

    // One that is chosen meanwhile is the one that counts.
    await form.pick("dog.png");
    expect(signal.aborted).toBe(true);
    act(() => ask(true));
    expect(form.submit()).toBeDisabled();
  });

  it("goes when the account changes", async () => {
    const form = open(composer);
    await form.pick("cat.png");
    signIn(null);
    form.show();
    expect(form.submit()).toBeEnabled();
    await end("cat.png", image("cat.png"));
    expect(form.images()).toEqual([]);
  });

  it("does not come into the draft of a closed form", async () => {
    const form = open(composer);
    await form.pick("cat.png");
    form.unmount();
    await end("cat.png", image("cat.png"));
    expect(JSON.stringify(localStorage)).not.toContain("cat.png");
  });

  it("is one: the last that was chosen", async () => {
    const form = open(composer);
    expect(form.input.multiple).toBe(false);
    await form.pick("cat.png");
    await form.pick("dog.png");
    await end("dog.png", image("dog.png"));
    await end("cat.png", image("cat.png"));
    expect([form.submit().disabled, form.images()]).toEqual([false, [image("dog.png")]]);
  });
});

it("waits for a pasted picture, and sends it with the wave", async () => {
  const form = open(composers.waves);
  await form.paste("cat.png");
  fireEvent.click(form.submit());
  expect(h.sent).toEqual([]);
  await end("cat.png", image("cat.png"));
  await act(async () => void fireEvent.click(form.submit()));
  expect(h.sent).toMatchObject([{ image: image("cat.png"), imageName: "cat.png" }]);
});

describe("the frame of a video", () => {
  it("goes with a video that is taken out", async () => {
    const form = open(composers.waves);
    fireEvent.click(screen.getByText("video"));
    fireEvent.click(screen.getByRole("button", { name: "g.clear" }));
    expect(JSON.stringify(localStorage)).not.toContain("frame.png");
    await act(async () => void fireEvent.click(form.submit()));
    expect(h.sent).toMatchObject([{ video: "", videoThumbnail: "" }]);
  });

  it("stays behind when an older draft holds it alone", async () => {
    localStorage.setItem("ecency_wf_vt", JSON.stringify(image("frame.png")));
    const form = open(composers.waves);
    await act(async () => void fireEvent.click(form.submit()));
    expect(h.sent[0].videoThumbnail).toBeFalsy();
  });

  it("is sent with its video", async () => {
    const form = open(composers.waves);
    fireEvent.click(screen.getByText("video"));
    await act(async () => void fireEvent.click(form.submit()));
    expect(h.sent).toMatchObject([
      { video: "https://video.test/1", videoThumbnail: image("frame.png") }
    ]);
  });
});
