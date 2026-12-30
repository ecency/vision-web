import {
  type Entry,
  getPostQueryOptions,
  updateEntryInCache,
} from '@ecency/sdk';
import type { QueryClient, QueryFunctionContext } from '@tanstack/react-query';

type PostText = Pick<Entry, 'title' | 'body' | 'json_metadata'>;

/** Until when a node may still answer with a post as it was before an update. */
const UPDATE_LIFETIME_MS = 60_000;

interface SentUpdate {
  text: PostText;
  /** The versions it replaced. Any other one in an answer is newer. */
  replaced: Set<string>;
  until: number;
}

/** The updates sent from here a moment ago, by `author/permlink`. */
const sentUpdates = new Map<string, SentUpdate>();

const versionOf = ({ title, body }: PostText) => JSON.stringify([title, body]);

/** The sent update of a post, as long as a node may not have it yet. */
function sentUpdateOf(id: string): SentUpdate | undefined {
  const sent = sentUpdates.get(id);
  if (sent && sent.until <= Date.now()) {
    sentUpdates.delete(id);
    return undefined;
  }
  return sent;
}

/**
 * Shows a post with the text its author just sent. An accepted broadcast is not
 * in a block yet, so the next reads may still answer with the text from before:
 * shown, it looks like a lost update, and opened in the editor it would be sent
 * over the new one.
 */
export function showSentUpdate(
  queryClient: QueryClient,
  author: string,
  permlink: string,
  text: PostText,
) {
  const id = `${author}/${permlink}`;
  const shown = updateEntryInCache(author, permlink, text, queryClient);
  if (!shown) return;

  sentUpdates.set(id, {
    text,
    replaced: new Set(sentUpdateOf(id)?.replaced).add(versionOf(shown)),
    until: Date.now() + UPDATE_LIFETIME_MS,
  });
}

/** A post by its address, with an update of its own that waits for a block. */
export function postQueryOptions(author: string, permlink: string) {
  const options = getPostQueryOptions(author, permlink);
  const read = options.queryFn as (context: unknown) => Promise<Entry | null>;

  return {
    ...options,
    queryFn: async (context: QueryFunctionContext<string[], never>) => {
      const entry = await read(context);
      const sent = sentUpdateOf(`${author}/${permlink}`);
      return entry && sent?.replaced.has(versionOf(entry))
        ? { ...entry, ...sent.text }
        : entry;
    },
  };
}
