"use client";

import { useUpdateReply } from "@/api/mutations";
import { Entry } from "@/entities";
import { makeJsonMetaDataReply } from "@/utils";
import i18next from "i18next";
import { Ref, useState } from "react";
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
  const [isSending, setIsSending] = useState(false);
  const { mutateAsync: updateReply } = useUpdateReply(
    entry,
    async () => onDone(),
    () => setIsSending(false),
    root
  );

  const submit = async (text: string) => {
    setIsSending(true);
    try {
      await updateReply({
        text,
        point: true,
        jsonMeta: makeJsonMetaDataReply(entry.json_metadata?.tags || ["ecency"], appPackage.version)
      });
    } catch (e) {
      setIsSending(false);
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
