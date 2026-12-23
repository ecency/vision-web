import { Entry } from "@/entities";

/** Names the draft of a composer: a reply keeps one for every wave, a new wave has the only one. */
export const draftOf = (replySource?: Entry) =>
  replySource ? `_${replySource.author}_${replySource.permlink}` : "";

/** Takes the body of a published wave apart into the fields of a composer. */
export function splitWaveBody(body = "") {
  const [markup = "", imageName, image] = /!\[(.*)\]\((.+)\)/.exec(body) ?? [];

  return {
    text: body
      .replace(markup, "")
      .replace(/<br\s*\/?>\n?/gi, "\n")
      .replace(/<\/?p(\s[^>]*)?>/gi, "")
      .trimEnd(),
    image,
    imageName
  };
}
