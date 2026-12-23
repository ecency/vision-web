import { act, fireEvent, render, screen } from "@testing-library/react";
import React, { useContext } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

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
vi.mock("@/features/shared", () => ({ ProfileLink: () => null, UserAvatar: () => null }));
vi.mock("@/features/shared/quest-streak-chip", () => ({ QuestStreakChip: () => null }));
vi.mock("@/features/shared/video-upload-threespeak", () => ({ VideoUpload: () => null }));
vi.mock("@/api/sdk-mutations/upload-image-retry", () => ({ uploadImageWithRetryPrompt: vi.fn() }));
vi.mock("@/features/polls", async () => ({
  ...(await vi.importActual<object>("@/features/polls/hooks/polls-manager")),
  PollWidget: ({ poll }: { poll: { title: string } }) => <i>{poll.title}</i>,
  useEntryPollExtractor: () => undefined
}));
vi.mock("@/features/waves/components/wave-form/wave-form-toolbar", () => ({
  WaveFormToolbar: ({ submit, onAddImage, onAddVideo }: any) => {
    const { setActivePoll, setForm } = useContext(PollsContext);
    const addPoll = () => {
      setForm({ title: "Tea?" } as any);
      setActivePoll({ title: "Tea?", endTime: new Date() } as any);
    };
    return (
      <>
        <button onClick={() => onAddImage("https://images.test/new.png", "new.png")}>image</button>
        <button onClick={() => onAddVideo("https://video.test/1")}>video</button>
        <button onClick={addPoll}>poll</button>
        {submit}
      </>
    );
  }
}));
vi.mock("@/features/waves", () => ({
  useWaveSubmit: (_entry: unknown, _parent: unknown, onSuccess: (item: unknown) => void) => ({
    isPending: false,
    mutateAsync: async (body: unknown) => {
      sent.push(body);
      onSuccess({});
    }
  })
}));

import { PollsContext } from "@/features/polls";
import { WaveForm } from "@/features/waves/components/wave-form";

const sent: any[] = [];
const wave = (permlink: string, body = "") =>
  mockEntry({ author: "bob", permlink, body }) as unknown as WaveEntry;

const open = (props: Partial<React.ComponentProps<typeof WaveForm>> = {}) => {
  const view = render(<WaveForm entry={undefined} {...props} />);
  const form = view.container;
  return {
    ...view,
    text: () => form.querySelector("textarea")!.value,
    images: () => [...form.querySelectorAll("img")].map((image) => image.getAttribute("src")),
    hasVideo: () => form.textContent!.includes("video-upload.video-attached"),
    hasPoll: () => form.textContent!.includes("Tea?"),
    type: (value: string) =>
      fireEvent.change(form.querySelector("textarea")!, { target: { value } }),
    send: () => act(async () => void fireEvent.click(screen.getAllByRole("button").at(-1)!))
  };
};

beforeEach(() => {
  localStorage.clear();
  sent.length = 0;
  vi.mocked(useActiveAccount).mockReturnValue({ username: "alice", account: {}, isLoading: false } as any);
});

describe("the draft of a new wave", () => {
  const startDraft = () => {
    const form = open();
    form.type("half a thought");
    ["image", "video", "poll"].forEach((name) => fireEvent.click(screen.getByText(name)));
    form.unmount();
  };
  const expectDraft = () => {
    const form = open();
    expect(form.text()).toBe("half a thought");
    expect(form.images()).toEqual(["https://images.test/new.png"]);
    expect(form.hasVideo()).toBe(true);
    expect(form.hasPoll()).toBe(true);
    return form;
  };

  it("waits for the reader until it is sent", async () => {
    startDraft();
    const form = expectDraft();
    await form.send();
    expect(sent[0]).toMatchObject({
      text: "half a thought",
      image: "https://images.test/new.png",
      imageName: "new.png",
      video: "https://video.test/1"
    });
    expect(form.text()).toBe("");
    expect(JSON.stringify(localStorage)).not.toContain("Tea?");
    form.unmount();
    expect(open().text()).toBe("");
  });

  it("is not in a reply, and a sent reply leaves it alone", async () => {
    startDraft();
    const reply = open({ replySource: wave("w1") });
    expect([reply.text(), reply.images(), reply.hasVideo(), reply.hasPoll()]).toEqual([
      "",
      [],
      false,
      false
    ]);
    reply.type("nice");
    await reply.send();
    expect(sent[0].text).toBe("nice");
    expect(sent[0].image || sent[0].video).toBeFalsy();
    reply.unmount();
    expectDraft();
  });

  it("is not in an edit, and opening an edit leaves it alone", async () => {
    startDraft();
    const edit = open({ entry: wave("w1", "published<br>![cat.png](https://images.test/cat.png)") });
    expect(edit.text()).toBe("published");
    expect(edit.images()).toEqual(["https://images.test/cat.png"]);
    expect([edit.hasVideo(), edit.hasPoll()]).toEqual([false, false]);
    edit.unmount();
    expectDraft();
  });

  it("does not start from an edited wave", () => {
    open({ entry: wave("w1", "published") }).unmount();
    expect(open().text()).toBe("");
  });
});

describe("a reply", () => {
  it("keeps its text when the form is closed, for its own wave only", async () => {
    const reply = open({ replySource: wave("w1") });
    reply.type("to the first");
    reply.unmount();

    const other = open({ replySource: wave("w2") });
    expect(other.text()).toBe("");
    other.unmount();

    const again = open({ replySource: wave("w1") });
    expect(again.text()).toBe("to the first");
    await again.send();
    again.unmount();
    expect(open({ replySource: wave("w1") }).text()).toBe("");
  });

  it("starts over when its form is used for another wave", () => {
    const reply = open({ replySource: wave("w1") });
    reply.type("to the first");
    reply.rerender(<WaveForm entry={undefined} replySource={wave("w2")} />);
    expect(reply.text()).toBe("");
  });
});

describe("an edit", () => {
  const body = "published<br>![cat.png](https://images.test/cat.png)";

  it("keeps what was typed when the wave changes meanwhile", () => {
    const edit = open({ entry: wave("w1", body) });
    edit.type("better words");
    edit.rerender(<WaveForm entry={{ ...wave("w1", body), children: 4 }} />);
    expect(edit.text()).toBe("better words");
  });

  it("takes out the paragraphs of the wave and no other markup", () => {
    const edit = open({ entry: wave("w1", '<p>see</p><p class="a">this</p><pre>code</pre>') });
    expect(edit.text()).toBe("seethis<pre>code</pre>");
  });

  it("sends the image with its name, and lets the reader take it out", async () => {
    const edit = open({ entry: wave("w1", body) });
    await edit.send();
    expect(sent[0]).toMatchObject({
      text: "published",
      image: "https://images.test/cat.png",
      imageName: "cat.png"
    });

    edit.unmount();
    const again = open({ entry: wave("w1", body) });
    fireEvent.click(screen.getByRole("button", { name: "g.clear" }));
    expect(again.images()).toEqual([]);
  });
});

it("posts to the container of Ecency, whatever an older version stored", async () => {
  localStorage.setItem("ecency_wf_th", JSON.stringify("peak.snaps"));
  const form = open();
  form.type("hello");
  await form.send();
  expect(sent[0].host).toBe("ecency.waves");
});
