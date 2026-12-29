import { useMutation } from "@tanstack/react-query";
import { formatError } from "@/api/format-error";
import { reportRcRejection } from "@/api/rc-shortfall-report";
import { useCommentMutation } from "@/api/sdk-mutations";
import dayjs from "@/utils/dayjs";
import { EntryBodyManagement, EntryMetadataManagement } from "@/features/entry-management";
import { Entry } from "@/entities";
import { correctIsoDate, makeEntryPath } from "@/utils";
import { error, success } from "@/features/shared";
import i18next from "i18next";
import { useRouter } from "next/navigation";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { useValidatePostUpdating } from "@/api/mutations/validate-post-updating";
import { postBodySummary } from "@ecency/render-helper";
import { assertImagesUploaded } from "@/app/publish/_utils/unuploaded-image";
import { descriptionToPublish } from "@/app/publish/_utils/content";
import { withHiddenLinesOf } from "@/app/publish/_utils/hidden-lines";
import { EcencyAnalytics } from "@ecency/sdk";
import { SUBMIT_DESCRIPTION_MAX_LENGTH } from "@/app/submit/_consts";
import { useActiveAccount } from "@/core/hooks/use-active-account";

export function usePostEdit(entry: Entry | undefined) {
  const { activeUser } = useActiveAccount();
  const router = useRouter();

  const { mutateAsync: validatePostUpdating } = useValidatePostUpdating();
  const { updateEntryQueryData } = EcencyEntriesCacheManagement.useUpdateEntry();

  const { mutateAsync: recordActivity } = EcencyAnalytics.useRecordActivity(
    activeUser?.username,
    "post-updated"
  );
  const { mutateAsync: commentMutation } = useCommentMutation();

  return useMutation({
    mutationKey: ["update-entry", entry?.author, entry?.permlink],
    mutationFn: async ({
      title,
      tags,
      body: editedBody,
      description,
      selectedThumbnail
    }: {
      title: string;
      tags: string[];
      body: string;
      description?: string;
      selectedThumbnail?: string;
    }) => {
      if (!entry) {
        return;
      }

      const { author, permlink, category, json_metadata } = entry;
      if (author !== activeUser?.username) {
        throw new Error(i18next.t("publish.edit-other-author"));
      }
      if (!editedBody || !editedBody.trim()) {
        throw new Error(i18next.t("submit.empty-body-alert"));
      }
      assertImagesUploaded(editedBody);
      const body = withHiddenLinesOf(entry.body, editedBody);

      const newBody = EntryBodyManagement.EntryBodyManager.shared
        .builder()
        .buildPatchFrom(entry, body);

      const metaBuilder = await EntryMetadataManagement.EntryMetadataManager.shared
        .builder()
        .extend(entry)
        .withImagesOfEdit(entry.body, body)
        // The author's description, unless it is empty or too short to be meaningful
        .withSummary(descriptionToPublish(description, body, SUBMIT_DESCRIPTION_MAX_LENGTH))
        .withTags(tags)
        .withPoll()
        .withSelectedThumbnail(selectedThumbnail);

      const jsonMeta = metaBuilder.build();

      await commentMutation({
        author,
        permlink,
        parentAuthor: "",
        parentPermlink: category,
        title,
        body: newBody,
        jsonMetadata: jsonMeta,
        isUpdate: true
      });

      try {
        await validatePostUpdating({ entry, title, text: body });
      } catch (e) {}

      updateEntryQueryData([
        {
          ...entry,
          title,
          body,
          category: tags[0],
          json_metadata: jsonMeta,
          updated: correctIsoDate(dayjs().toISOString())
        }
      ]);

      recordActivity();

      success(i18next.t("submit.updated"));
      const newLoc = makeEntryPath(category, author, permlink);
      router.push(newLoc);
    },
    onError: (e) => {
      reportRcRejection(e, "post", activeUser?.username);
      error(...formatError(e));
    }
  });
}
