import type { QueryClient } from "@tanstack/react-query";
import { QueryKeys } from "@/modules/core";
import { getAccountFullQueryOptions } from "../queries";
import type { FullAccount } from "../types";
import { parseProfileMetadata } from "../utils/profile-metadata";

/** For this long after a change of our own a node may still answer the profile before it. */
const INDEXING_LAG_MS = 15_000;

/** The last change of each account from here, and what its metadata was before that. */
const ownChanges = new Map<string, { at: number; before: string[]; after: string }>();

function recentChange(username: string) {
  const change = ownChanges.get(username);
  return change && Date.now() - change.at < INDEXING_LAG_MS ? change : undefined;
}

/** To call when the metadata of an account was sent. */
export function rememberMetadataChange(username: string, before: string, after: string) {
  const earlier = recentChange(username);
  ownChanges.set(username, {
    at: Date.now(),
    before: [...(earlier ? [...earlier.before, earlier.after] : []), before],
    after,
  });
}

/**
 * The account as it is now, for a change that writes its whole metadata back.
 *
 * It is read from the chain, but two answers are not taken at their word, because the change
 * would delete what they lack: the metadata from before a change that was just sent from
 * here, and a row without any metadata when some is known.
 */
export async function fetchAccountToUpdate(
  client: QueryClient,
  username: string
): Promise<FullAccount | null> {
  const options = getAccountFullQueryOptions(username);
  const known = client.getQueryData<FullAccount>(options.queryKey);
  const read = await client.fetchQuery({ ...options, staleTime: 0 });
  const change = recentChange(username);

  const metadata = read?.posting_json_metadata;
  let newer = metadata ? undefined : known?.posting_json_metadata;
  if (change && (!metadata || change.before.includes(metadata))) {
    newer = change.after;
  }
  const row = read ?? known;
  if (!row || !newer) {
    return read;
  }

  const account = { ...row, posting_json_metadata: newer, profile: parseProfileMetadata(newer) };
  client.setQueryData<FullAccount | null>(QueryKeys.accounts.full(username), account);
  return account;
}
