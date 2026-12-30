"use client";

import { useGlobalStore } from "@/core/global-store";
import { Entry } from "@/entities";
import { EntryPageNsfwWarning } from "@/app/(dynamicPages)/entry/[category]/[author]/[permlink]/_components/entry-page-nsfw-warning";
import { hasNsfwTag } from "@/utils/nsfw-detection";
import React from "react";

interface Props {
  entry: Entry;
  /** The post that `entry` is a cross-post of, which the page shows. */
  original?: Entry | null;
  showIfNsfw: boolean;
  children: React.ReactNode;
}

export function EntryPageNsfwRevealing({ entry, original, showIfNsfw, children }: Props) {
  const globalNsfw = useGlobalStore((s) => s.nsfw);

  const showNsfwWarning = hasNsfwTag(entry, original) && !showIfNsfw && !globalNsfw;

  return showNsfwWarning ? <EntryPageNsfwWarning /> : children;
}
