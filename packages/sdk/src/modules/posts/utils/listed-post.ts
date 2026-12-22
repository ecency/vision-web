import { isDmcaCurationPath } from "@/modules/curation/dmca";
import type { CommentHistory } from "../types/comment-history";

/** What a listed post's history reads as: its stored versions are never requested. */
export const EMPTY_COMMENT_HISTORY: CommentHistory = { meta: { count: 0 }, list: [] };

/** Lists hold chain paths (lower case, no "@" on the author); a caller may hold what a URL carried. */
export function isListedPost(author: string, permlink: string): boolean {
  return isDmcaCurationPath(author.trim().replace(/^@+/, "").toLowerCase(), permlink.trim().toLowerCase());
}
