import i18next from "i18next";

// An image or link target in markdown, or a src attribute, that points at a blob: URL.
const BLOB_TARGET = /(?:\]\(\s*<?|\bsrc\s*=\s*["']?)blob:https?:/i;

// Code is text about an address, not an image: fenced blocks, then inline code.
const FENCED_CODE = /^ {0,3}(```+|~~~+)[^\n]*\n[\s\S]*?(?:^ {0,3}\1|$(?![\s\S]))/gm;
const INLINE_CODE = /(`+)(?:[^`]|[^`](?:(?!\n\s*\n)[\s\S])*?[^`])\1(?!`)/g;

/**
 * Whether the body shows a pasted image that is not on the image server yet. Its
 * blob: address works only in this browser tab, for everyone else it is a broken image.
 */
export function hasUnuploadedImage(content?: string | null): boolean {
  return (
    !!content &&
    BLOB_TARGET.test(content) &&
    BLOB_TARGET.test(content.replace(FENCED_CODE, "").replace(INLINE_CODE, ""))
  );
}

export function assertImagesUploaded(content?: string | null) {
  if (hasUnuploadedImage(content)) {
    throw new Error(i18next.t("publish.image-not-uploaded"));
  }
}
