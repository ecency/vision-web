import { simpleMarkdownToHTML } from "@ecency/render-helper";
import i18next from "i18next";

// The renderer drops blob: addresses, so they are looked for under a stand-in.
const STAND_IN = "https://blob.invalid/";
// What the toolbar of the classic editor puts there until the picture is uploaded: the name of
// the file as it is, which can hold "](". It ends before a finished picture and before another one.
const TOOLBAR_PLACEHOLDER = /!\[Uploading (?:(?!\]\(https?:|!\[Uploading )[^\n])*? #\d+\]\(\)(\n\n)?/g;
const TAG_WITH_STAND_IN = /<[a-z]+\s[^>]*\bsrc="https:\/\/blob\.invalid\//i;

/**
 * Whether the body shows an image that is not on the image server yet. A pasted one's
 * blob: address works only in this browser tab, for everyone else it is a broken image.
 * The body is rendered to tell an image from code or text about one.
 */
export function hasUnuploadedImage(content?: string | null): boolean {
  if (!content || !/blob:https?:|!\[Uploading /i.test(content)) {
    return false;
  }
  return showsStandIn(
    content
      .replace(/blob:https?:\/\//gi, STAND_IN)
      .replace(TOOLBAR_PLACEHOLDER, (_, gap = "") => `![](${STAND_IN})${gap}`)
  );
}

const showsStandIn = (content: string) => TAG_WITH_STAND_IN.test(simpleMarkdownToHTML(content));

/**
 * A stored text without what the toolbar left there for an upload that ended with its page.
 * Nothing will ever take its place, and the post could not be sent.
 */
export function withoutUploadLeftovers(content: string): string {
  if (!hasUnuploadedImage(content)) return content;
  // Each on its own: one of them may be an example in code, and that stays.
  return content.replace(TOOLBAR_PLACEHOLDER, (all, gap = "", at: number) => {
    const [before, after] = [content.slice(0, at), content.slice(at + all.length)];
    return showsStandIn(`${before}![](${STAND_IN})${gap}${after}`) ? "" : all;
  });
}

export function assertImagesUploaded(content?: string | null) {
  if (hasUnuploadedImage(content)) {
    throw new Error(i18next.t("publish.image-not-uploaded"));
  }
}
