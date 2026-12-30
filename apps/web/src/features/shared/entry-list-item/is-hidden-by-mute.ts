import { isAuthorMuted } from "@ecency/sdk";

export interface Authored {
  author?: string;
  original_entry?: { author?: string };
}

/** A cross-post shows the post it points at, so the author of that one counts too. */
export const isHiddenByMute = (entry: Authored, mutedAuthors: string[] | undefined): boolean =>
  isAuthorMuted(entry.author, mutedAuthors) ||
  isAuthorMuted(entry.original_entry?.author, mutedAuthors);
