import { Editor } from "@tiptap/core";
import { ClipboardStrategy } from "./clipboard-strategy";

export class ClipboardPluginImageStrategy implements ClipboardStrategy {
  private editor: Editor | null = null;
  private createdBlobUrls: Set<string> = new Set();

  constructor() {}

  handle(event: ClipboardEvent): boolean | void {
    const allFiles = Array.from(event.clipboardData?.files ?? []);
    const chain = this.editor?.chain();

    allFiles
      // Formats the browser can preview from a blob URL. HEIC is left out on
      // purpose: it would show a broken preview until the upload lands.
      .filter((file) =>
        ["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/avif"].includes(
          file.type
        )
      )
      .forEach((file) => {
        // A preview only: PublishEditorImageViewer uploads it and swaps in the
        // server URL, or removes the image when the upload fails.
        const blobUrl = URL.createObjectURL(file);
        this.createdBlobUrls.add(blobUrl);

        chain?.insertContent([
          {
            type: "image",
            attrs: { alt: "", src: blobUrl }
          },
          { type: "paragraph" },
          { type: "paragraph" }
        ]);
      });

    chain?.run();

    event.preventDefault();
    return true;
  }

  withEditor(editor: Editor | null) {
    this.editor = editor;
    return this;
  }

  /**
   * Clean up all blob URLs created by this strategy.
   * Should be called when the editor is destroyed or the component unmounts.
   */
  destroy() {
    this.createdBlobUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    this.createdBlobUrls.clear();
  }
}
