import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const publishState = vi.hoisted(() => ({
  content: "",
  setContent: vi.fn(),
  createDefaultPoll: vi.fn()
}));
vi.mock("next/dynamic", () => ({
  default: (load: () => unknown) =>
    load.toString().includes("VideoByLink")
      ? ({ onAdd }: { onAdd: (link: string) => void }) => (
          <input data-testid="video-link" onChange={(e) => onAdd(e.target.value)} />
        )
      : () => null
}));
vi.mock("@/app/publish/_hooks/use-publish-state", () => ({ usePublishState: () => publishState }));
vi.mock("@/app/publish/_hooks/use-publish-links-attach", () => ({
  usePublishLinksAttach: () => undefined
}));
vi.mock("@/app/publish/_hooks/use-editor-drag-drop", () => ({
  useEditorDragDrop: () => undefined
}));
vi.mock("@/app/publish/_hooks", () => ({
  usePublishState: () => publishState,
  useUploadAndInsertImages: () => vi.fn()
}));
vi.mock("@/app/publish/_editor-extensions", () => ({ PublishEditorImageViewer: () => null }));
vi.mock("@/features/shared", () => ({
  error: vi.fn(),
  UserAvatar: () => null,
  LoginRequired: ({ children }: { children: React.ReactNode }) => children
}));
vi.mock("@/features/shared/video-upload-threespeak", () => ({ VideoUpload: () => null }));
vi.mock("@ui/emoji-picker/lazy-emoji-picker", () => ({ EmojiPicker: () => null }));
vi.mock("@/app/publish/_components/lazy-dictation-dialog", () => ({
  LazyDictationDialog: () => null
}));
vi.mock("@/app/publish/_components/publish-editor-table-toolbar", () => ({
  PublishEditorTableToolbar: () => null
}));
vi.mock("@/app/publish/_components/publish-editor-toolbar-fragments", () => ({
  PublishEditorToolbarFragments: () => null
}));

import { renderPostBody } from "@ecency/render-helper";
import { PublishEditorToolbar } from "@/app/publish/_components/publish-editor-toolbar";
import { usePublishEditor } from "@/app/publish/_hooks/use-publish-editor";

const A = "https://i.ecency.com/a.png";
let editor: Editor;
function Composer(props: { allowPollAndPlace?: boolean }) {
  const { editor: current } = usePublishEditor(() => undefined);
  if (!current) {
    return null;
  }
  editor = current;
  return <PublishEditorToolbar editor={current} {...props} />;
}

const body = () => publishState.setContent.mock.calls.at(-1)![0] as string;
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const type = (content: Parameters<Editor["commands"]["insertContent"]>[0]) =>
  act(() => void editor.chain().focus("end").insertContent(content).run());
const enter = () => act(() => void editor.commands.splitBlock());
const picture = { type: "image", attrs: { src: A } };

async function open(content = "", props = {}) {
  publishState.content = content;
  publishState.setContent.mockClear();
  render(<Composer {...props} />);
  await waitFor(() => expect(button("publish.action-bar.align-left")).toBeTruthy());
}

beforeEach(() => vi.clearAllMocks());

describe("a picture below a block made in the toolbar", () => {
  it.each([
    ["publish.action-bar.heading", "publish.heading 1"],
    ["publish.action-bar.list", "publish.bullet-list"],
    ["g.menu", "publish.quote"]
  ])("%s, %s: stands on its own line, not at the side", async (menu, item) => {
    await open();
    await press(menu);
    await act(async () => void fireEvent.click(screen.getByText(item)));
    type("First");
    enter();
    type(picture);

    expect(body()).toContain(A);
    expect(body()).not.toContain("pull-left");
    expect(body()).not.toContain("text-align");
  });

  it("does so, too, below a text that went from the middle back to the left", async () => {
    await open();
    type("First");
    await press("publish.action-bar.align-center");
    await press("publish.action-bar.align-left");
    enter();
    type(picture);

    expect(body()).toMatch(/^First\n\n<img /);
  });

  it("can still be put at the left side", async () => {
    await open(`![](${A})`);
    act(() => void editor.commands.setNodeSelection(1));
    await press("publish.action-bar.align-left");

    expect(body()).toContain(`<div class="pull-left"><img src="${A}"`);
  });
});

describe("the button for the left side", () => {
  it("takes a picture that the caret stands beside", async () => {
    await open(`![](${A})`);
    act(() => void editor.commands.setTextSelection(2));
    await press("publish.action-bar.align-left");

    expect(body()).toContain(`<div class="pull-left"><img src="${A}"`);
  });

  it("takes every text that is selected", async () => {
    await open("Hello world\n\nمرحبا بالعالم");
    act(() => void editor.commands.selectAll());
    await press("publish.action-bar.align-left");

    expect(body()).toMatch(/^Hello world\n/);
    expect(body()).toMatch(/<p [^>]*data-align="left"[^>]*>مرحبا بالعالم<\/p>/);
  });
});

// The browser decides it by the first letter or mark that has a direction.
it.each([
  ["in Arabic", "مرحبا بالعالم"],
  ["in Adlam", "𞤀𞤣𞤤𞤢𞤥"],
  ["by a mark", "\u200FEcency"]
])("a text that runs from right to left (%s) can be put at the left", async (_case, text) => {
  await open();
  type(text);
  await press("publish.action-bar.align-left");

  expect(body()).toMatch(new RegExp(`<p [^>]*data-align="left"[^>]*>${text}</p>`));
});

it("a text that a mark makes run from left to right needs nothing", async () => {
  await open();
  type("\u200Eمرحبا");
  await press("publish.action-bar.align-left");

  expect(body()).not.toContain("data-align");
});

describe("a video by its link", () => {
  it.each([
    ["https://vimeo.com/123456789", "player.vimeo.com/video/123456789"],
    ["https://www.twitch.tv/some_channel", "player.twitch.tv/?channel=some_channel"],
    ["https://3speak.tv/watch?v=some_user/abcd_efg", "play.3speak.tv/watch?v=some_user/abcd_efg"],
    ["https://youtu.be/dQw4w9WgXcQ", "youtube.com/embed/dQw4w9WgXcQ"]
  ])("%s plays in the post", async (link, player) => {
    await open();
    await act(async () => {
      fireEvent.change(screen.getByTestId("video-link"), { target: { value: link } });
    });

    expect(renderPostBody(body(), false)).toContain(player);
  });
});

describe("poll and place", () => {
  it("are offered for a new post", async () => {
    await open();
    await press("publish.action-bar.poll");
    expect(publishState.createDefaultPoll).toHaveBeenCalled();
  });

  // An edit does not send them.
  it("are not offered for a published one", async () => {
    await open("", { allowPollAndPlace: false });
    expect(screen.queryByRole("button", { name: "publish.action-bar.poll" })).toBeNull();
    expect(screen.queryByRole("button", { name: "publish.action-bar.geotag" })).toBeNull();
  });
});
