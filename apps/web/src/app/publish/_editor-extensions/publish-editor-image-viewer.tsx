import { useUploadImageMutation } from "@/api/sdk-mutations";
import { nextUploadId, useOptionalUploadTracker } from "../_hooks/use-upload-tracker";
import { error } from "@/features/shared";
import { extForImageType } from "@/utils";
import { Button, Popover, PopoverContent } from "@/features/ui";
import { proxifyImageSrc } from "@ecency/render-helper";
import i18next from "i18next";
import Paragraph from "@tiptap/extension-paragraph";
import { Placeholder } from "@tiptap/extensions";
import Text from "@tiptap/extension-text";
import {
  EditorContent,
  Node,
  NodeViewProps,
  NodeViewWrapper,
  useEditor,
  type Editor
} from "@tiptap/react";
import { UilSpinner, UilTrash } from "@tooni/iconscout-unicons-react";
import clsx from "clsx";
import Image from "next/image";
import { useEffect } from "react";

/** Uploads of pasted images, by the blob: address the image was inserted with. */
const pastedUploads = new Map<string, { url: Promise<string>; controller: AbortController }>();

function findImages(doc: Editor["state"]["doc"], src: string) {
  const found: { pos: number; node: typeof doc }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "image" && node.attrs.src === src) {
      found.push({ pos, node });
    }
  });
  return found;
}

/**
 * Points every copy of a pasted image at its uploaded address, or removes them all
 * when there is none. Looked up in the document rather than through the node view,
 * which is replaced when the image is moved. Kept out of the undo history: undo
 * would bring the blob: address back. Returns how many copies there were.
 */
function settlePastedImage(editor: Editor, src: string, uploaded?: string): number {
  if (editor.isDestroyed) {
    return 0;
  }
  const images = findImages(editor.state.doc, src);
  if (images.length) {
    editor.commands.command(({ tr }) => {
      // Last one first, so a removal does not shift the ones still to do.
      for (const { pos, node } of images.reverse()) {
        if (uploaded) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: uploaded });
        } else {
          tr.delete(pos, pos + node.nodeSize);
        }
      }
      tr.setMeta("addToHistory", false);
      return true;
    });
  }
  return images.length;
}

export function PublishEditorImageViewer({
  node: {
    attrs: { src, alt, class: alignClass }
  },
  editor,
  updateAttributes,
  deleteNode,
  selected
}: NodeViewProps) {
  const captionEditor = useEditor({
    // This node view only renders in the browser. TipTap 3 defaults to a
    // deferred first render under Next.js; create the caption editor at once
    // as TipTap 2 did.
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    content: alt ?? "",
    extensions: [
      Node.create({
        name: "oneLine",
        topNode: true,
        content: "block"
      }),
      Paragraph,
      Placeholder.configure({
        placeholder: ({ node }) => {
          return "Caption";
        }
      }),
      Text
    ],
    onUpdate({ editor }) {
      const text = editor.getText();
      updateAttributes({
        alt: text
      });
    }
  });

  const { mutateAsync: uploadImage } = useUploadImageMutation();
  const { registerUpload, markComplete, markFailed } = useOptionalUploadTracker() ?? {};
  const isBlob = typeof src === "string" && src.startsWith("blob");
  const isEcencyImage = (() => {
    if (typeof src !== "string") return false;
    try {
      return ["i.ecency.com", "images.ecency.com"].includes(new URL(src).hostname);
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    if (!isBlob) {
      return;
    }

    let upload = pastedUploads.get(src);
    if (!upload) {
      const controller = new AbortController();
      const uploadId = nextUploadId("paste");
      registerUpload?.(uploadId, controller);

      const url = (async () => {
        const response = await fetch(src, { signal: controller.signal });
        const blob = await response.blob();
        // Pasted images carry no name; `alt` is the caption (often empty), so
        // deriving the filename from it produced an extension-less upload that
        // the image server rejects with 400. Always build a valid name+ext.
        const file = new File([blob], `pasted-image-${Date.now()}.${extForImageType(blob.type)}`, {
          type: blob.type
        });
        return (await uploadImage({ file, signal: controller.signal })).url;
      })();
      upload = { url, controller };
      pastedUploads.set(src, upload);

      // The body changes before the tracker lets go, so a save that waited for
      // the upload never reads the blob: address.
      url.then(
        (uploaded) => {
          settlePastedImage(editor, src, uploaded);
          markComplete?.(uploadId);
        },
        () => {
          pastedUploads.delete(src);
          // Left in place it could never be saved, so it goes, and the author is told.
          // Nothing to tell when the author deleted it first.
          if (settlePastedImage(editor, src)) {
            error(i18next.t("publish.pasted-image-failed"));
          }
          markFailed?.(uploadId);
        }
      );
    } else {
      // The same image again: a copy, or a cut that was undone after the upload.
      upload.url.then((uploaded) => settlePastedImage(editor, src, uploaded)).catch(() => undefined);
    }

    const { controller } = upload;
    return () => {
      // A moved image unmounts here and mounts again; only one that left the body
      // for good stops its upload.
      setTimeout(() => {
        if (!editor.isDestroyed && !findImages(editor.state.doc, src).length) {
          controller.abort();
        }
      });
    };
  }, [isBlob, src, editor, uploadImage, registerUpload, markComplete, markFailed]);

  return (
    <NodeViewWrapper
      onClick={() => captionEditor?.chain().selectTextblockEnd().focus().run()}
      className={clsx(
        "publish-editor-image-viewer cursor-grab border hover:border-blue-dark-sky inline-flex relative",
        selected ? "border-blue-dark-sky" : "border-transparent",
        alignClass === "pull-left" && "float-left mr-2",
        alignClass === "pull-right" && "float-right ml-2"
      )}
      data-drag-handle
    >
      <Popover
        className="inline-flex"
        directContent={
          <div
            className={clsx("inline-flex flex-col items-center", isBlob && "animate-fade-in-up")}
          >
            <div
              className={clsx(
                "absolute top-0 left-0 w-full h-full items-center justify-center",
                  isBlob ? "flex" : "hidden"
              )}
            >
              <UilSpinner className="size-12 text-white animate-spin" />
            </div>
            <Image
              className={clsx("w-auto max-w-full", isBlob && "grayscale blur-sm")}
              src={src}
              width={200}
              height={200}
              alt={alt}
            />
            <div className="flex items-center justify-center text-sm font-sans text-center leading-relaxed py-4">
              <EditorContent editor={captionEditor} className="cursor-text" />
            </div>
          </div>
        }
        behavior="hover"
      >
        <PopoverContent>
          <div className="flex gap-2">
            {isEcencyImage && (
              <Button
                noPadding={true}
                size="xs"
                appearance="gray-link"
                className="!h-auto"
                onClick={() =>
                  updateAttributes({
                    src: proxifyImageSrc(src, 200, 200, "match")
                  })
                }
              >
                Small
              </Button>
            )}
            {isEcencyImage && (
              <Button
                noPadding={true}
                size="xs"
                appearance="gray-link"
                className="!h-auto"
                onClick={() =>
                  updateAttributes({
                    src: proxifyImageSrc(src, 400, 400, "match")
                  })
                }
              >
                Medium
              </Button>
            )}
            {isEcencyImage && (
              <Button
                noPadding={true}
                size="xs"
                appearance="gray-link"
                className="!h-auto"
                onClick={() =>
                  updateAttributes({
                    src: proxifyImageSrc(src, 0, 0, "match")
                  })
                }
              >
                Original
              </Button>
            )}
            <div className="h-[36px] -my-2 w-[1px] bg-[--border-color]" />
            <Button
              noPadding={true}
              className="!h-auto"
              icon={<UilTrash />}
              size="xs"
              appearance="gray-link"
              onClick={deleteNode}
              aria-label={i18next.t("g.delete", { defaultValue: "Delete" })}
            />
          </div>
        </PopoverContent>
      </Popover>
    </NodeViewWrapper>
  );
}
