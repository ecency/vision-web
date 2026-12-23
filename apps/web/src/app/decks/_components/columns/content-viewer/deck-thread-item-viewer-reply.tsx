import { ThreadItem } from "../deck-items";
import { DeckThreadsForm } from "../../deck-threads-form";
import React, { useState } from "react";
import "./_deck-thread-item-viewer-reply.scss";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { classNameObject } from "@ui/util";
import i18next from "i18next";
import { Entry, WaveEntry } from "@/entities";
import { entryKey } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";

interface Props {
  entry: WaveEntry;
  isHighlighted?: boolean;
  /** A reply was added to this comment or somewhere below it. */
  onReplied: (reply: Entry) => void;
}

export const DeckThreadItemViewerReply = ({
  entry: initialEntry,
  isHighlighted,
  onReplied
}: Props) => {
  const { data: entry } = useQuery(EcencyEntriesCacheManagement.getEntryQuery(initialEntry));
  const { addToRepliesCount } = EcencyEntriesCacheManagement.useUpdateRepliesCount(entry);

  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div
      className={classNameObject({
        "deck-thread-item-viewer-reply": true,
        highlighted: isHighlighted
      })}
    >
      <ThreadItem
        pure={true}
        initialEntry={entry!}
        onMounted={() => {}}
        onResize={() => {}}
        sequenceItem={isExpanded}
        onEntryView={() => setIsExpanded(!isExpanded)}
        commentsSlot={isExpanded ? <>{i18next.t("decks.columns.hide-replies")}</> : undefined}
      />
      {isExpanded && (
        <DeckThreadsForm
          inline={true}
          placeholder={i18next.t("decks.threads-form.write-your-reply")}
          replySource={entry}
          onSuccess={onReplied}
        />
      )}
      {isExpanded && (
        <div className="deck-thread-item-viewer-reply-sequence">
          {/* Not those of the cached entry, which are only named there. */}
          {initialEntry.replies.map((reply) => (
            <DeckThreadItemViewerReply
              key={entryKey(reply)}
              entry={reply}
              onReplied={(answer) => {
                addToRepliesCount(1);
                onReplied(answer);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
