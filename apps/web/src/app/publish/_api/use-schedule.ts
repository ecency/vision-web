import { addSchedule } from "@ecency/sdk";
import { formatError } from "@/api/format-error";
import { getQueryClient } from "@/core/react-query";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { CommentOptions, FullAccount } from "@/entities";
import { error, info } from "@/features/shared";
import { ensureValidToken, isCommunity } from "@/utils";
import { buildPublishOperation } from "../_utils/build-publish-operation";
import { findFreePermlink } from "../_utils/find-free-permlink";
import { assertImagesUploaded } from "../_utils/unuploaded-image";
import { useMutation } from "@tanstack/react-query";
import { AxiosError } from "axios";
import i18next from "i18next";
import { usePublishState } from "../_hooks";
import { EcencyAnalytics } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks";

export function useScheduleApi() {
  const { username, account, isLoading } = useActiveAccount();
  const {
    title,
    content,
    tags,
    metaDescription,
    selectedThumbnail,
    reward,
    beneficiaries,
    isReblogToCommunity,
    poll,
    postLinks,
    location,
    decentMemes,
    aiTools
  } = usePublishState();

  const { mutateAsync: recordActivity } = EcencyAnalytics.useRecordActivity(
    username ?? undefined,
    "post-scheduled"
  );

  return useMutation({
    mutationKey: ["schedule-2.0"],
    mutationFn: async (schedule: Date) => {
      // Ensure user is logged in and account data is available
      if (!username) {
        throw new Error("[Schedule] No active user");
      }
      assertImagesUploaded(content);

      // Wait for account data if still loading
      let authorData: FullAccount;
      if (isLoading) {
        const accountData = await getQueryClient().fetchQuery(getAccountFullQueryOptions(username));
        if (!accountData) {
          throw new Error("[Schedule] Failed to load account data");
        }
        authorData = accountData;
      } else if (!account) {
        throw new Error("[Schedule] Account data not available");
      } else {
        authorData = account;
      }

      const author = username;

      const permlink = await findFreePermlink(getQueryClient(), author, title!);

      // The operation a publish would broadcast, so a scheduled post keeps the same
      // metadata, tags and enforced beneficiaries.
      const operation = await buildPublishOperation({
        author,
        permlink,
        title: title!,
        content: content!,
        tags: tags!,
        metaDescription,
        selectedThumbnail,
        reward,
        beneficiaries,
        poll,
        postLinks,
        location,
        decentMemes,
        aiTools
      });

      if (operation.beneficiariesDropped) {
        info(i18next.t("decentmemes.beneficiaries-trimmed"));
      }

      let options: CommentOptions | null = operation.options;
      if (!options) {
        options = {
          allow_curation_rewards: true,
          allow_votes: true,
          author,
          permlink,
          max_accepted_payout: "1000000.000 HBD",
          percent_hbd: 10000,
          extensions: []
        };
      }

      const reblog = Boolean(isCommunity(tags?.[0]) && isReblogToCommunity);

      try {
        const token = await ensureValidToken(author);
        await addSchedule(
          token,
          permlink,
          title!,
          operation.op.body,
          operation.jsonMetadata,
          options,
          schedule.toISOString(),
          reblog
        );
        await recordActivity();
      } catch (e) {
        const [formattedMessage] = formatError(e);
        const message =
          (e instanceof AxiosError && e.response?.data?.message) ||
          formattedMessage ||
          i18next.t("g.server-error");
        error(message);
        // Rethrow so callers can handle failure correctly
        throw e;
      }
    }
  });
}
