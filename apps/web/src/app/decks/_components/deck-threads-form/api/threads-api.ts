import { v4 } from "uuid";
import { ThreadItemEntry } from "../../columns/deck-threads-manager";
import type { PollSnapshot } from "@/features/polls";
import { Entry, FullAccount } from "@/entities";
import { createReplyPermlink, tempEntry } from "@/utils";
import {
  readPublishedWave,
  waveMetadataBuilder,
  withEdit
} from "@/features/waves/components/wave-form/api/published-wave";
import { useCommentMutation } from "@/api/sdk-mutations";
import type { CommentPayload } from "@ecency/sdk";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { useActiveAccount } from "@/core/hooks";
import { useQueryClient } from "@tanstack/react-query";
import { getQueryClient } from "@/core/react-query";
import { getAccountFullQueryOptions } from "@ecency/sdk";

export function useThreadsApi() {
  const { username, account, isLoading } = useActiveAccount();
  const queryClient = useQueryClient();

  const { getRepliesCount, addToRepliesCount } =
    EcencyEntriesCacheManagement.useUpdateRepliesCount();
  const { updateEntryQueryData } = EcencyEntriesCacheManagement.useUpdateEntry();
  const { mutateAsync: sdkComment } = useCommentMutation();

  const request = async (
    entry: Entry,
    raw: string,
    editingEntry?: ThreadItemEntry,
    poll?: PollSnapshot
  ) => {
    if (!username) {
      throw new Error("No user");
    }

    // Wait for account data if still loading
    let authorData: FullAccount;
    if (isLoading) {
      const accountData = await getQueryClient().fetchQuery(getAccountFullQueryOptions(username));
      if (!accountData) {
        throw new Error("[Deck][Thread-API] – Failed to load account data");
      }
      authorData = accountData;
    } else if (!account) {
      throw new Error("[Deck][Thread-API] – Account data not available");
    } else {
      authorData = account;
    }

    const published = editingEntry && (await readPublishedWave(editingEntry, username));
    const parentAuthor = published?.parent_author ?? entry.author;
    const parentPermlink = published?.parent_permlink ?? entry.permlink;
    const author = username;
    const permlink = editingEntry?.permlink ?? createReplyPermlink(entry.author);
    // The poll of an edited wave stays as it was published.
    const jsonMeta = waveMetadataBuilder(raw, published)
      .withPoll(published ? undefined : poll)
      .build();
    const tags = jsonMeta.tags!;

    // Build SDK comment payload
    const commentPayload: CommentPayload = {
      author,
      permlink,
      parentAuthor,
      parentPermlink,
      // A wave has none. The title a node answers with is made up ("RE: ...").
      title: "",
      body: raw,
      jsonMetadata: jsonMeta,
      rootAuthor: published ? parentAuthor : entry.author,
      rootPermlink: published ? parentPermlink : entry.permlink,
      isUpdate: !!published
    };

    const repliesCount = getRepliesCount(entry);
    await sdkComment(commentPayload);

    if (editingEntry) {
      const edited = withEdit(queryClient, editingEntry, {
        parent_author: parentAuthor,
        parent_permlink: parentPermlink,
        body: raw,
        json_metadata: jsonMeta
      });
      // The rows read it there, and a wave of an older day is not loaded again.
      updateEntryQueryData([edited]);
      return edited;
    }

    const nReply = tempEntry({
      author: authorData,
      permlink,
      parentAuthor,
      parentPermlink,
      title: "",
      body: raw,
      tags,
      description: null,
      jsonMeta,
      post_id: v4()
    });

    addToRepliesCount(1, entry, repliesCount);

    return nReply;
  };

  return { request };
}
