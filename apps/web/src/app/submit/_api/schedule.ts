import { useMutation, useQueryClient } from "@tanstack/react-query";
import { enforceThreeSpeakBeneficiary } from "@/api/threespeak-embed";
import { addSchedule } from "@ecency/sdk";
import { useContext } from "react";
import { PollsContext } from "@/app/submit/_hooks/polls-manager";
import { EntryMetadataManagement } from "@/features/entry-management";
import { usePollsCreationManagement } from "@/features/polls";
import { ensureValidToken, isCommunity, makeCommentOptions } from "@/utils";
import { descriptionToPublish } from "@/app/publish/_utils/content";
import {
  findPermlinkForLater,
  forgetPermlinkForLater
} from "@/app/publish/_utils/find-free-permlink";
import { ensureEcencyMayPost, scheduleError } from "@/app/publish/_utils/scheduling";
import { SUBMIT_DESCRIPTION_MAX_LENGTH } from "@/app/submit/_consts";
import { EcencyAnalytics } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";

export function useScheduleApi(onClear: () => void) {
  const { activeUser } = useActiveAccount();
  const queryClient = useQueryClient();
  const { activePoll, clearActivePoll } = useContext(PollsContext);

  const { clearAll } = usePollsCreationManagement();
  const { mutateAsync: recordActivity } = EcencyAnalytics.useRecordActivity(
    activeUser?.username,
    "legacy-post-scheduled"
  );

  return useMutation({
    mutationKey: ["schedule"],
    mutationFn: async ({
      title,
      tags,
      body,
      reward,
      reblogSwitch,
      beneficiaries,
      schedule,
      description,
      selectedThumbnail
    }: Record<string, any>) => {
      // make sure active user and schedule date has set
      if (!activeUser || !schedule) {
        return;
      }

      let author = activeUser.username;
      await ensureEcencyMayPost(queryClient, author);
      const permlink = await findPermlinkForLater(queryClient, author, title, body);

      const jsonMetaBuilder = await EntryMetadataManagement.EntryMetadataManager.shared
        .builder()
        .default()
        .extractFromBody(body)
        .withTags(tags)
        // Use the author's description unless it is empty or too short to be meaningful
        .withSummary(descriptionToPublish(description, body, SUBMIT_DESCRIPTION_MAX_LENGTH))
        .withPoll(activePoll)
        .withSelectedThumbnail(selectedThumbnail);
      const jsonMeta = jsonMetaBuilder.build();
      const finalBeneficiaries = enforceThreeSpeakBeneficiary(beneficiaries ?? [], body);

      let options = makeCommentOptions(author, permlink, reward, finalBeneficiaries);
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

      const reblog = isCommunity(tags[0]) && reblogSwitch;

      try {
        const token = await ensureValidToken(author);
        await addSchedule(
          token,
          permlink,
          title,
          body,
          jsonMeta,
          options,
          schedule,
          reblog
        );
        forgetPermlinkForLater(author, title, body);
        onClear();
        clearActivePoll();
      } catch (e) {
        // The caller shows it.
        throw scheduleError(e);
      }
    },
    onSuccess: () => {
      recordActivity();
      clearAll();
    }
  });
}
