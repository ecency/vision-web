import React from "react";
import { ThreadItemEntry } from "../deck-threads-manager";
import { EcencySourceBadge, UserAvatar } from "@/features/shared";
import Link from "next/link";
import i18next from "i18next";
import { dateToRelative, makeEntryPath } from "@/utils";
import { useActiveAccount } from "@/core/hooks/use-active-account";

interface Props {
  entry: ThreadItemEntry;
  hasParent: boolean;
  pure: boolean;
}

export const DeckThreadItemHeader = ({ entry, hasParent, pure }: Props) => {
  const { activeUser } = useActiveAccount();

  return (
    <div className="thread-item-header">
      <UserAvatar size="deck-item" username={entry.author} />
      <div className="username truncate">
        <Link href={`/@${entry.author}`}>{entry.author}</Link>
        {activeUser?.username === entry.author && (
          <span className="you">{`(${i18next.t("g.you")})`}</span>
        )}
        {hasParent && !pure && (
          <>
            <span>{i18next.t("decks.columns.replied-to")}</span>
            <Link href={`/@${entry.parent_author}`}>{entry.parent_author}</Link>
          </>
        )}
      </div>
      <div className="host">
        <Link target="_blank" href={`/created/${entry.category}`}>
          #{entry.host}
        </Link>
      </div>

      <EcencySourceBadge app={entry.json_metadata?.app} className="ml-1" />

      <div className="date">
        <Link target="_blank" href={makeEntryPath(entry.category, entry.author, entry.permlink)}>
          {`${dateToRelative(entry.created)}`}
        </Link>
      </div>
    </div>
  );
};
