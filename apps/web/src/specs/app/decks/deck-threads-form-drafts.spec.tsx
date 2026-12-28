import { act, fireEvent, render, screen } from "@testing-library/react";
import React, { useContext } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry } from "@/specs/test-utils";
import type { ThreadItemEntry } from "@/app/decks/_components/columns/deck-threads-manager";

vi.mock("next/image", () => ({ default: ({ src }: { src: string }) => <img src={src} alt="" /> }));
vi.mock("@/utils", () => ({ isBlankBody: (body?: string) => !body?.trim(), random: vi.fn() }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => vi.fn() }));
const mocks = vi.hoisted(() => ({ error: vi.fn(), stage: vi.fn(), openInNewTab: vi.fn() }));
vi.mock("@/features/shared", () => ({
  AvailableCredits: () => null,
  UserAvatar: () => null,
  error: mocks.error
}));
vi.mock("@/utils/open-in-new-tab", () => ({ openInNewTab: mocks.openInNewTab }));
vi.mock("@/features/waves", () => ({ AVAILABLE_THREAD_HOSTS: ["ecency.waves"] }));
vi.mock("@/app/publish/_hooks", () => ({ usePublishHandoffWriter: () => mocks.stage }));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-manager", async () => ({
  DeckThreadsFormContext: (await import("react")).createContext({})
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-created-recently", () => ({
  DeckThreadsCreatedRecently: () => null
}));
vi.mock("@/features/polls", async () => ({
  ...(await vi.importActual<object>("@/features/polls/hooks/polls-manager")),
  ...(await vi.importActual<object>("@/features/polls/hooks/use-entry-poll-extractor")),
  PollWidget: ({ poll }: { poll: { title: string } }) => <i>{poll.title}</i>
}));
vi.mock("@/app/decks/_components/deck-threads-form/deck-threads-form-toolbar", () => ({
  DeckThreadsFormToolbar: ({ onAddImage, onAddVideo }: any) => {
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
      </>
    );
  }
}));

import { PollsContext } from "@/features/polls";
import { DeckThreadsForm } from "@/app/decks/_components/deck-threads-form";
import { DeckThreadsFormContext } from "@/app/decks/_components/deck-threads-form/deck-threads-form-manager";

const create = vi.fn();
const createReply = vi.fn();
const wave = (permlink: string, body = "", json_metadata = {}) =>
  mockEntry({ author: "bob", permlink, body, json_metadata }) as unknown as ThreadItemEntry;

const open = (props: React.ComponentProps<typeof DeckThreadsForm> = {}) => {
  const view = render(
    <DeckThreadsFormContext.Provider value={{ create, createReply, setShow: vi.fn(), show: true }}>
      <DeckThreadsForm {...props} />
    </DeckThreadsFormContext.Provider>
  );
  const form = view.container;
  return {
    ...view,
    text: () => form.querySelector("textarea")!.value,
    attached: () => [...form.querySelectorAll(".type")].map((label) => label.textContent),
    hasPoll: () => form.textContent!.includes("Tea?"),
    type: (value: string) =>
      fireEvent.change(form.querySelector("textarea")!, { target: { value } }),
    send: () =>
      act(async () => {
        fireEvent.click(form.querySelector(".deck-toolbar-threads-form-submit")!);
      })
  };
};

const startDraft = () => {
  const form = open({ persistable: true } as any);
  form.type("half a thought");
  ["image", "video", "poll"].forEach((name) => fireEvent.click(screen.getByText(name)));
  form.unmount();
};
const expectDraft = () => {
  const form = open({ persistable: true } as any);
  expect(form.text()).toBe("half a thought");
  expect(form.attached()).toEqual(["image", "video"]);
  expect(form.hasPoll()).toBe(true);
  return form;
};

beforeEach(() => {
  localStorage.clear();
  create.mockReset().mockImplementation(async () => mockEntry());
  createReply.mockReset().mockImplementation(async () => mockEntry());
  vi.mocked(useActiveAccount).mockReturnValue({ activeUser: { username: "alice" } } as any);
});

describe("the wave composer of decks", () => {
  it("keeps its draft until it is sent, and nothing of it afterwards", async () => {
    startDraft();
    const form = expectDraft();
    await form.send();
    expect(create).toHaveBeenCalledExactlyOnceWith(
      "ecency.waves",
      "half a thought<br>![new.png](https://images.test/new.png)<br>https://video.test/1",
      undefined,
      expect.objectContaining({ title: "Tea?" })
    );
    expect([form.text(), form.attached(), form.hasPoll()]).toEqual(["", [], false]);
    expect(JSON.stringify(localStorage)).not.toContain("Tea?");
    form.unmount();
    expect(open().attached()).toEqual([]);
  });

  it("does not share its draft with a reply", async () => {
    startDraft();
    const parent = wave("w1");
    const reply = open({ inline: true, replySource: parent });
    expect([reply.text(), reply.attached(), reply.hasPoll()]).toEqual(["", [], false]);
    reply.type("nice");
    await reply.send();
    expect(createReply).toHaveBeenCalledExactlyOnceWith(parent, "nice", undefined, undefined);
    reply.unmount();
    expectDraft();
  });

  it("does not share its draft with an edit, which keeps the poll of its wave", async () => {
    startDraft();
    const published = wave("w1", "published<br>line two", {
      content_type: "poll",
      question: "Coffee?",
      choices: ["yes", "no"],
      end_time: 1_800_000_000
    });
    const edit = open({ inline: true, entry: published });
    expect([edit.text(), edit.attached(), edit.hasPoll()]).toEqual(["published\nline two", [], false]);
    edit.type("better");
    await edit.send();
    expect(create).toHaveBeenCalledExactlyOnceWith(
      "ecency.waves",
      "better",
      published,
      expect.objectContaining({ title: "Coffee?" })
    );
    edit.unmount();
    expectDraft();
  });
});

it("keeps the text of a reply when its form is closed, for its own wave only", () => {
  const reply = open({ inline: true, replySource: wave("w1") });
  reply.type("to the first");
  reply.unmount();
  expect(open({ inline: true, replySource: wave("w2") }).text()).toBe("");
  expect(open({ inline: true, replySource: wave("w1") }).text()).toBe("to the first");
});

it("keeps what was typed into an edit when the wave changes meanwhile", () => {
  const edit = open({ inline: true, entry: wave("w1", "published") });
  edit.type("better words");
  edit.rerender(
    <DeckThreadsFormContext.Provider value={{ create, createReply, setShow: vi.fn(), show: true }}>
      <DeckThreadsForm inline={true} entry={{ ...wave("w1", "published"), children: 4 }} />
    </DeckThreadsFormContext.Provider>
  );
  expect(edit.text()).toBe("better words");
});

describe("a text over 250 characters", () => {
  const long = "a".repeat(300);
  beforeEach(() => Object.values(mocks).forEach((mock) => mock.mockReset()));

  it("becomes a post when it is a new wave", async () => {
    const form = open();
    form.type(long);
    expect(form.container.textContent).toContain("decks.threads-form.create-regular-post");
    await form.send();
    expect(mocks.stage).toHaveBeenCalledWith(long);
    expect(mocks.openInNewTab).toHaveBeenCalledWith("/publish");
    expect(create).not.toHaveBeenCalled();
  });

  it("is saved when it is an edit, at the source of its wave", async () => {
    localStorage.setItem("ecency_dtf_th", '"dbuzz"');
    const published = { ...wave("w1", "b".repeat(300)), host: "peak.snaps" };
    const edit = open({ inline: true, entry: published });
    edit.type(long);
    await edit.send();
    expect(create).toHaveBeenCalledExactlyOnceWith("peak.snaps", long, published, undefined);
    expect(mocks.openInNewTab).not.toHaveBeenCalled();
  });

  it("is sent when it is a reply, up to 750", async () => {
    const parent = wave("w1");
    const reply = open({ inline: true, replySource: parent });
    reply.type(long);
    expect(reply.container.textContent).toContain("decks.threads-form.publish");
    expect(reply.container.textContent).not.toContain("create-regular-post");
    await reply.send();
    expect(createReply).toHaveBeenCalledExactlyOnceWith(parent, long, undefined, undefined);

    reply.type("a".repeat(751));
    await reply.send();
    expect(createReply).toHaveBeenCalledTimes(1);
    expect(mocks.error).toHaveBeenCalledTimes(1);
    expect(mocks.openInNewTab).not.toHaveBeenCalled();
    expect(reply.text()).toHaveLength(751);
  });
});

it("closes when a wave is saved without a change", async () => {
  const onSuccess = vi.fn();
  const published = wave("w1", "published");
  await open({ inline: true, entry: published, onSuccess }).send();
  expect(onSuccess).toHaveBeenCalledExactlyOnceWith(published);
  expect(create).not.toHaveBeenCalled();
});

it("counts to 750 for an edit, and speaks of a long post only for a new wave", async () => {
  const edit = open({ inline: true, entry: wave("w1", "published") });
  edit.type("a".repeat(300));
  expect(edit.container.querySelector(".length-prompt")!.textContent).toBe("300/750");
  expect(screen.queryByText("decks.threads-form.max-length")).toBeNull();
  edit.unmount();

  const fresh = open({ inline: true });
  fresh.type("a".repeat(251));
  expect(fresh.container.querySelector(".length-prompt")!.textContent).toBe("251/250");
  expect(screen.getByText("decks.threads-form.max-length")).toBeTruthy();
});
