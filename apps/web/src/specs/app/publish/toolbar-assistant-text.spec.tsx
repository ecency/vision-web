import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

const content = "## Trip\n\n![](https://i.ecency.com/a.png) and [a link](https://s.com/x)";

vi.mock("next/dynamic", () => ({
  default: (load: () => unknown) =>
    load.toString().includes("AiAssistDialog")
      ? ({ initialText }: { initialText: string }) => <pre data-testid="sent">{initialText}</pre>
      : () => null
}));
vi.mock("@/features/shared", () => ({
  error: vi.fn(),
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
vi.mock("@tiptap/react", () => ({ useEditorState: () => ({}) }));
vi.mock("@/features/tiptap-editor", () => ({ YOUTUBE_REGEX: /x/ }));
vi.mock("@/app/publish/_hooks", () => ({
  usePublishState: () => ({ content, setAiTools: vi.fn() }),
  useUploadAndInsertImages: () => ({})
}));

import { PublishEditorToolbar } from "@/app/publish/_components/publish-editor-toolbar";

// The bare text has no pictures, links or headings, and the answer replaces the post.
test("the assistant gets the post as it is written, not its bare text", async () => {
  const editor = {
    getText: () => "Trip and a link",
    getAttributes: () => ({}),
    isActive: () => false,
    on: vi.fn(),
    off: vi.fn()
  };
  render(<PublishEditorToolbar editor={editor as never} />);
  fireEvent.click(screen.getByRole("button", { name: "ai-assist.toolbar-button" }));
  expect((await screen.findByTestId("sent")).textContent).toBe(content);
});
