import { useMutation } from "@tanstack/react-query";
import { getPost } from "@ecency/sdk";
import pack from "../../../package.json";
import { useUpdateReply } from "./update-reply";
import { makeApp, parseJsonMetadata } from "@/utils/posting";
import { isTakenDownPost } from "@/core/dmca-posts";
import i18next from "i18next";
import { Entry, MetaData } from "@/entities";
import { error } from "@/features/shared";
import { formatError } from "@/api/format-error";

export function usePinReply(reply?: Entry, parent?: Entry) {
  const { mutateAsync: updateReply } = useUpdateReply(parent);

  return useMutation({
    mutationKey: ["reply-pin", reply, parent],
    mutationFn: async ({ pin }: { pin: boolean }) => {
      if (!reply || !parent) {
        throw new Error("No reply or parent provided");
      }

      // This re-broadcasts the PARENT POST, and a comment operation replaces its
      // json_metadata rather than merging into it. Building the metadata from
      // scratch here published `{tags, app, format, pinned_reply}` and dropped
      // everything else the post carried: its cover image, thumbnails, summary,
      // image ratios and any poll. Pinning a reply must change one field and
      // leave the rest of the post's metadata exactly as its author published it.
      // Read the metadata rather than spreading the cached value: the decks
      // notifications column fetches through condenser_api, which returns
      // json_metadata as a STRING, and spreading that publishes one key per
      // character. A post whose metadata cannot be read here is left alone,
      // because the alternative is broadcasting a wipe over it.
      // A takedown is the same hazard from the other direction: the filter
      // blanks json_metadata to {}, so what we hold is not what the author
      // published and spreading it would broadcast the wipe. Tested on the
      // LIST, not on emptiness: {} is metadata a post may genuinely carry, and
      // refusing every empty object would block pinning on those too (#1862).
      if (isTakenDownPost(parent.author, parent.permlink)) {
        throw new Error(i18next.t("entry-menu.pin-metadata-unreadable"));
      }

      // The page may be older than the author's last edit, and this writes all of
      // the post: ask for it as it is now, and leave it alone without an answer.
      // A node may not have an edit yet that was made here a moment ago.
      const read = await getPost(parent.author, parent.permlink);
      const post = read && parent.updated > read.updated ? parent : read;
      const existing = post && parseJsonMetadata(post.json_metadata);
      if (!existing) {
        throw new Error(i18next.t("entry-menu.pin-metadata-unreadable"));
      }

      const meta: MetaData = {
        ...existing,
        app: makeApp(pack.version),
        format: "markdown+html",
        pinned_reply: pin ? `${reply.author}/${reply.permlink}` : undefined
      };
      // The title goes with it for the same reason the metadata does: the operation
      // replaces it, and the default for this path is a comment's empty title.
      // A comment has no title. The one a node answers with is made up ("RE: ...").
      const title = post.parent_author ? "" : post.title;
      return updateReply({
        text: post.body,
        point: true,
        jsonMeta: meta,
        title,
        published: post as Entry
      });
    },
    onError: (e) => error(...formatError(e))
  });
}
