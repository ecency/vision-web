"use client";

import React, { useContext } from "react";
import { Entry } from "@/entities";
import { EntryPageNsfwRevealing } from "./entry-page-nsfw-revealing";
import { EntryPageContext } from "./context";

interface Props {
  entry: Entry;
  original?: Entry | null;
  children: React.ReactNode;
}

export function EntryPageNsfwBodyWrapper({ entry, original, children }: Props) {
  const { showIfNsfw } = useContext(EntryPageContext);

  return (
    <EntryPageNsfwRevealing entry={entry} original={original} showIfNsfw={showIfNsfw}>
      {children}
    </EntryPageNsfwRevealing>
  );
}
