import { act, render, screen, waitFor } from "@testing-library/react";
import { ReactNodeViewRenderer, EditorContent, useEditor, type Editor } from "@tiptap/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  upload: vi.fn(),
  error: vi.fn(),
  editor: { current: null as unknown }
}));

vi.mock("@/utils", async () => ({
  ...(await vi.importActual<typeof import("@/utils")>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/api/sdk-mutations", () => ({
  useUploadImageMutation: () => ({ mutateAsync: h.upload })
}));
vi.mock("@/features/shared", () => ({ error: h.error, info: vi.fn() }));
vi.mock("next/image", () => ({ default: ({ src }: { src: string }) => <img src={src} alt="" /> }));

import { PublishEditorImageViewer } from "@/app/publish/_editor-extensions/publish-editor-image-viewer";
import {
  UploadTrackerProvider,
  useUploadTracker
} from "@/app/publish/_hooks/use-upload-tracker";
import { PublishImage, PublishStarterKit } from "@/features/tiptap-editor";

function Composer() {
  const { hasPendingUploads } = useUploadTracker();
  const editor = useEditor({
    immediatelyRender: true,
    extensions: [
      PublishStarterKit,
      PublishImage.extend({
        addNodeView() {
          return ReactNodeViewRenderer(PublishEditorImageViewer);
        }
      })
    ]
  });
  h.editor.current = editor;
  return (
    <>
      <output>{String(hasPendingUploads)}</output>
      <EditorContent editor={editor} />
    </>
  );
}

let sequence = 0;
const nextBlobUrl = () => `blob:https://ecency.com/image-${++sequence}`;
const editor = () => h.editor.current as Editor;
const pending = () => screen.getByRole("status").textContent;

async function paste(...srcs: string[]) {
  await act(async () => {
    editor()
      .chain()
      .insertContent([
        { type: "paragraph", content: [{ type: "text", text: "words" }] },
        ...srcs.map((src) => ({ type: "image", attrs: { alt: "", src } }))
      ])
      .run();
  });
}

describe("a pasted image", () => {
  let settle: { resolve: (v: { url: string }) => void; reject: (e: Error) => void };

  beforeEach(() => {
    h.error.mockReset();
    h.upload.mockReset();
    h.upload.mockImplementation(
      () => new Promise((resolve, reject) => (settle = { resolve, reject }))
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ blob: async () => new Blob(["x"], { type: "image/png" }) }))
    );
    render(
      <UploadTrackerProvider>
        <Composer />
      </UploadTrackerProvider>
    );
  });

  it("counts as an upload in progress until its address is in the body", async () => {
    const src = nextBlobUrl();
    await paste(src);
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(1));
    expect(pending()).toBe("true");

    await act(async () => settle.resolve({ url: "https://images.ecency.com/a.png" }));

    await waitFor(() => expect(pending()).toBe("false"));
    expect(editor().getHTML()).toContain("https://images.ecency.com/a.png");
    expect(editor().getHTML()).not.toContain("blob:");
  });

  it("replaces every copy of the image from one upload", async () => {
    const src = nextBlobUrl();
    await paste(src, src);
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(1));

    await act(async () => settle.resolve({ url: "https://images.ecency.com/a.png" }));

    await waitFor(() => expect(editor().getHTML()).not.toContain("blob:"));
  });

  it("is removed with a message when the upload fails, and blocks nothing", async () => {
    await paste(nextBlobUrl());
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(1));

    await act(async () => settle.reject(new Error("upload failed")));

    await waitFor(() => expect(pending()).toBe("false"));
    expect(editor().getHTML()).not.toContain("blob:");
    expect(editor().getText()).toContain("words");
    expect(h.error).toHaveBeenCalledWith("publish.pasted-image-failed");
  });

  it("stops its upload when the author deletes it", async () => {
    await paste(nextBlobUrl());
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(1));
    const { signal } = h.upload.mock.calls[0][0] as { signal?: AbortSignal };
    signal?.addEventListener("abort", () => settle.reject(new Error("aborted")));

    await act(async () => {
      editor().commands.clearContent();
    });

    await waitFor(() => expect(signal?.aborted).toBe(true));
    await waitFor(() => expect(pending()).toBe("false"));
    expect(h.error).not.toHaveBeenCalled();
  });
});
