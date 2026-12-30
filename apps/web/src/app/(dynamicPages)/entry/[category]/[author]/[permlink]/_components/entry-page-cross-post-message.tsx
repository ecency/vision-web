"use client";

import { PropsWithChildren, useContext } from "react";
import { useGlobalStore } from "@/core/global-store";
import { Entry } from "@/entities";
import { hasNsfwTag } from "@/utils/nsfw-detection";
import { EntryPageContext } from "./context";
import { EntryPageFlaggedAccountGate } from "./entry-page-flagged-account-gate";

interface Props {
  entry: Entry;
}

/**
 * The cross-poster's own words, behind the same questions as the body below:
 * adult content waits until the reader said yes there, and those of a flagged
 * account start collapsed.
 */
export function EntryPageCrossPostMessage({ entry, children }: PropsWithChildren<Props>) {
  const globalNsfw = useGlobalStore((s) => s.nsfw);
  const { showIfNsfw } = useContext(EntryPageContext);

  if (hasNsfwTag(entry) && !showIfNsfw && !globalNsfw) {
    return null;
  }

  return <EntryPageFlaggedAccountGate entry={entry}>{children}</EntryPageFlaggedAccountGate>;
}
