import { postBodySummary } from "@ecency/render-helper";
import { Entry } from "@/entities";

export const crossPostMessage = (body: string | null | undefined) => {
  // Each part stops at its own closing character, so a match is a single pass.
  const crossPostRegex =
    /^This is a cross post of \[@[^\]\/\n]*\/[^\]\n]*\]\(\/[^)@\n]*@[^)\n]*\) by @[^\s<]*\.<br>/;

  if (body && body.match(crossPostRegex)) {
    const message = body.replace(crossPostRegex, "");
    return postBodySummary(message);
  }

  return null;
};

export const makeCrossPostMessage = (entry: Entry, poster: string, message: string) => {
  return `This is a cross post of [@${entry.author}/${entry.permlink}](/@${entry.author}/${entry.permlink}) by @${poster}.<br><br>${message}`;
};
