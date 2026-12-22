import { regexMatches } from "@/utils/regex-matches";
import { linkVideoToHive } from "./api";

/** Owner and permlink of an embed: `?v=owner/permlink` or `/embed/owner/permlink`. */
const EMBED_REF =
  /https?:\/\/[a-z.]*3speak\.tv\/embed(?:\?(?:[^\s<"'?]*&)?v=|\/)@?([a-z0-9.-]+)(?:\/|%2F)([\w-]+)(?![\w%-])/gi;

/**
 * If `body` embeds a 3Speak video of the author's, links that video to the
 * published Hive post so it appears in 3Speak's curated feeds (Shorts, etc.).
 *
 * Call this after a successful Hive broadcast. It is fire-and-forget —
 * failures are logged but never thrown.
 */
export function linkThreeSpeakEmbed(
  body: string,
  opts: {
    hiveAuthor: string;
    hivePermlink: string;
    hiveTitle?: string;
    hiveTags?: string[];
    isEditing?: boolean;
  }
): void {
  if (opts.isEditing) return;

  // Only the author's own upload: the link moves the video to this post.
  const own = regexMatches(body, EMBED_REF).find(([, owner]) => owner === opts.hiveAuthor);
  if (!own) return;

  linkVideoToHive({
    videoPermlink: own[2],
    hiveAuthor: opts.hiveAuthor,
    hivePermlink: opts.hivePermlink,
    hiveTitle: opts.hiveTitle,
    hiveTags: opts.hiveTags
  }).catch(() => {}); // non-critical
}
