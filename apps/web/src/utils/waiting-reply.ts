import type { Entry } from "@/entities";

/**
 * A thread with a reply that was sent a moment ago, unless it is there already: the thread may have
 * been read again in the meantime. It is marked as waiting for a block, so that the SDK keeps it when
 * a node answers without it.
 */
export function withWaitingReply(thread: Entry[] | undefined, reply: Entry): Entry[] {
  const entries = thread ?? [];
  return entries.some((x) => x.author === reply.author && x.permlink === reply.permlink)
    ? entries
    : [...entries, { ...reply, is_optimistic: true }];
}
