"use client";
import { SearchListItem } from "@/features/shared";
import i18next from "i18next";
import React from "react";
import { SearchResult } from "@/entities";

interface Props {
  /** Undefined when the search did not answer. */
  items?: SearchResult[];
}

export function ProfileSearchContent({ items }: Props) {
  return items?.length ? (
    <div className="search-list">
      {items.map((res) => (
        <SearchListItem key={`${res.author}-${res.permlink}-${res.id}`} res={res} />
      ))}
    </div>
  ) : (
    <div role={items ? "status" : "alert"}>
      {i18next.t(items ? "g.no-matches" : "search-comment.error-failed")}
    </div>
  );
}
