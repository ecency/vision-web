"use client";

import React, { useState } from "react";
import i18next from "i18next";
import { useQuery } from "@tanstack/react-query";
import { getModeratedAuthorsQueryOptions } from "@ecency/sdk";
import { Button } from "@ui/button";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { Entry } from "@/entities";

interface Props {
  entry: Entry;
  children: React.ReactNode;
}

/**
 * A post or comment by an account on Ecency's mute list or the hiveio blacklist
 * (accounts posting phishing links), opened on its own page: the body starts
 * collapsed behind the same warning the thread shows. Never the reader's own.
 *
 * The list is read on the client only, so the server render and the edge cache
 * stay as they are. Until it arrives, or if it fails, the body shows.
 */
export function EntryPageFlaggedAccountGate({ entry, children }: Props) {
  const { activeUser } = useActiveAccount();
  const { data: moderatedAuthors } = useQuery(getModeratedAuthorsQueryOptions());
  // Which entry the reader opened, so the choice does not carry over when a
  // client navigation reuses this component for another flagged post.
  const entryId = `${entry.author}/${entry.permlink}`;
  const [revealedId, setRevealedId] = useState<string | null>(null);

  const isFlagged =
    activeUser?.username !== entry.author && !!moderatedAuthors?.includes(entry.author);
  if (!isFlagged) {
    return <>{children}</>;
  }

  const isCollapsed = revealedId !== entryId;
  return (
    <>
      <div className="hidden-warning m-3 md:m-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <span>{i18next.t("discussion.flagged-account-warning")}</span>
        </div>
        <Button
          size="sm"
          appearance="link"
          className="ml-auto"
          aria-expanded={!isCollapsed}
          onClick={() => setRevealedId(isCollapsed ? entryId : null)}
        >
          {i18next.t(isCollapsed ? "entry.flagged-reveal" : "entry.flagged-hide")}
        </Button>
      </div>
      {!isCollapsed && children}
    </>
  );
}
