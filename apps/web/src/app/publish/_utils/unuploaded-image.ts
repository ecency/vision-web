import { simpleMarkdownToHTML } from "@ecency/render-helper";
import i18next from "i18next";

// The renderer drops blob: addresses, so they are looked for under a stand-in.
const STAND_IN = "https://blob.invalid/";
// What the toolbar of the classic editor puts there until the picture is uploaded.
const TOOLBAR_PLACEHOLDER = /!\[Uploading [^\n]* #\d+\]\(\)/;
const TAG_WITH_STAND_IN = /<[a-z]+\s[^>]*\bsrc="https:\/\/blob\.invalid\//i;

/**
 * Whether the body shows an image that is not on the image server yet. A pasted one's
 * blob: address works only in this browser tab, for everyone else it is a broken image.
 * The body is rendered to tell an image from code or text about one.
 */
export function hasUnuploadedImage(content?: string | null): boolean {
  if (content && TOOLBAR_PLACEHOLDER.test(content)) return true;
  if (!content || !/blob:https?:/i.test(content)) {
    return false;
  }
  return TAG_WITH_STAND_IN.test(
    simpleMarkdownToHTML(content.replace(/blob:https?:\/\//gi, STAND_IN))
  );
}

export function assertImagesUploaded(content?: string | null) {
  if (hasUnuploadedImage(content)) {
    throw new Error(i18next.t("publish.image-not-uploaded"));
  }
}
