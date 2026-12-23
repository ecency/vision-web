"use client";

import { useUpdateReply } from "@/api/mutations";
import { Entry } from "@/entities";
import { useSigningHere } from "@/providers/sdk/use-signing-here";
import { makeJsonMetaDataReply } from "@/utils";
import * as ls from "@/utils/local-storage";
import i18next from "i18next";
import { Ref, useState } from "react";
import { useMountedState } from "react-use";
import appPackage from "../../../../package.json";
import { Comment } from "./index";

interface Props {
  entry: Entry;
  root?: Entry;
  /** The edit is on the chain. */
  onDone: () => Promise<void> | void;
  onCancel: () => void;
  inputRef?: Ref<HTMLTextAreaElement>;
}

/** The editor of a published comment. It keeps the text until the chain has it, not only until it is sent. */
export function CommentEditForm({ entry, root, onDone, onCancel, inputRef }: Props) {
  const isMounted = useMountedState();
  const [sentAt, setSentAt] = useState(0);
  // Handed to another tab or app, the request never answers this page: the form is free again.
  const isSending = useSigningHere(
    ([name, op]) =>
      name === "comment" && op.author === entry.author && op.permlink === entry.permlink,
    { isPending: sentAt > 0, submittedAt: sentAt }
  );
  const { mutateAsync: updateReply } = useUpdateReply(
    entry,
    async () => {
      // Closed meanwhile, and maybe opened again for another change.
      if (!isMounted()) return;
      ls.remove(`edit_text_${entry.author}_${entry.permlink}`);
      await onDone();
    },
    () => setSentAt(0),
    root
  );

  const submit = async (text: string) => {
    setSentAt(Date.now());
    try {
      await updateReply({
        text,
        point: true,
        jsonMeta: makeJsonMetaDataReply(entry.json_metadata?.tags || ["ecency"], appPackage.version)
      });
    } catch (e) {
      setSentAt(0);
      throw e;
    }
  };

  return (
    <Comment
      isEdit={true}
      submitText={i18next.t("g.update")}
      entry={entry}
      onSubmit={submit}
      clearOnSubmit={false}
      cancellable={true}
      onCancel={onCancel}
      inProgress={isSending}
      autoFocus={true}
      inputRef={inputRef}
    />
  );
}
