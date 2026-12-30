import type { Entry } from "../types";

/**
 * The post a cross-post points at, or null when `post` is not one. Only a post
 * can be a cross-post, not a reply. Its author writes these fields, so they can
 * hold anything: also no text, or the post itself.
 */
export function getCrossPostOriginal(
  post: Pick<Entry, "author" | "permlink" | "parent_author" | "json_metadata"> | null | undefined
): { author: string; permlink: string } | null {
  const meta = post?.json_metadata;
  if (!meta || post.parent_author || !Array.isArray(meta.tags) || meta.tags[0] !== "cross-post") {
    return null;
  }

  const { original_author: author, original_permlink: permlink } = meta;
  if (typeof author !== "string" || typeof permlink !== "string" || !author || !permlink) {
    return null;
  }

  return author === post.author && permlink === post.permlink ? null : { author, permlink };
}
