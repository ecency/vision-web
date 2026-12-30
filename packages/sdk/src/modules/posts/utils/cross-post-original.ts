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

  // Trimmed, as the queries trim what they ask for: a list of posts that were taken
  // down must see the name that is read.
  const [author, permlink] = [meta.original_author, meta.original_permlink].map((name) =>
    typeof name === "string" ? name.trim() : ""
  );
  if (!author || !permlink) {
    return null;
  }

  return author === post.author && permlink === post.permlink ? null : { author, permlink };
}
