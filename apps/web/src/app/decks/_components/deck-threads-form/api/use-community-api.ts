import { withoutControlCharacters } from "@/utils/control-characters";
import type { PollSnapshot } from "@/features/polls";
import { Entry, FullAccount } from "@/entities";
import { createPermlink, makeCommentOptions, tempEntry } from "@/utils";
import { EntryMetadataManagement } from "@/features/entry-management";
import { useCommentMutation } from "@/api/sdk-mutations";
import type { CommentPayload } from "@ecency/sdk";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { useActiveAccount } from "@/core/hooks";
import { getQueryClient } from "@/core/react-query";
import { getAccountFullQueryOptions } from "@ecency/sdk";

export function useCommunityApi() {
  const { username, account, isLoading } = useActiveAccount();

  const { updateEntryQueryData } = EcencyEntriesCacheManagement.useUpdateEntry();
  const { mutateAsync: sdkComment } = useCommentMutation();

  const request = async (
    host: string,
    raw: string,
    editingEntry?: Entry,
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
        throw new Error("[Deck][Community-API] – Failed to load account data");
      }
      authorData = accountData;
    } else if (!account) {
      throw new Error("[Deck][Community-API] – Account data not available");
    } else {
      authorData = account;
    }

    let hostTag = "";

    if (host === "dbuzz") {
      hostTag = "hive-193084";
    }

    // clean body
    const cleanedRaw = withoutControlCharacters(raw);
    const author = username;
    const permlink = editingEntry?.permlink ?? createPermlink("", true);
    const options = makeCommentOptions(author, permlink, "default");

    const jsonMeta = EntryMetadataManagement.EntryMetadataManager.shared
      .builder()
      .default()
      .extractFromBody(raw)
      .withTags([
        hostTag,
        ...(raw.match(/\#[a-zA-Z0-9]+/g)?.map((tag) => tag.replace("#", "")) ?? ["ecency"])
      ])
      .withPoll(poll)
      .build();

    // Build SDK comment payload
    const commentPayload: CommentPayload = {
      author,
      permlink,
      parentAuthor: "",
      parentPermlink: hostTag,
      title: "",
      body: cleanedRaw,
      jsonMetadata: jsonMeta
    };

    // Convert legacy CommentOptions to SDK format
    if (options) {
      const extractBeneficiaries = (extensions: any[]): Array<{ account: string; weight: number }> => {
        if (!Array.isArray(extensions)) return [];
        for (const ext of extensions) {
          if (Array.isArray(ext) && ext[1]?.beneficiaries) {
            return ext[1].beneficiaries.map((b: any) => ({
              account: b.account,
              weight: b.weight
            }));
          }
        }
        return [];
      };

      commentPayload.options = {
        maxAcceptedPayout: options.max_accepted_payout,
        percentHbd: options.percent_hbd,
        allowVotes: options.allow_votes,
        allowCurationRewards: options.allow_curation_rewards,
        beneficiaries: extractBeneficiaries(options.extensions)
      };
    }

    await sdkComment(commentPayload);

    const entry = {
      ...tempEntry({
        author: authorData,
        permlink,
        parentAuthor: "",
        parentPermlink: "",
        title: "",
        body: cleanedRaw,
        tags: [hostTag],
        description: ""
      }),
      max_accepted_payout: options?.max_accepted_payout ?? "1000000.000 HBD",
      percent_hbd: options?.percent_hbd ?? 10000
    };
    updateEntryQueryData([entry]);

    return entry;
  };

  return { request };
}
