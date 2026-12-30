"use client";

import { SearchBox } from "@/features/shared/search-box";
import { FormControl } from "@ui/input";
import i18next from "i18next";
import { useRouter } from "next/navigation";
import { ChangeEvent, useEffect, useRef, useState, useTransition } from "react";
import { useDebounce } from "react-use";

interface Props {
  sort: string;
  query: string;
}

/** Search and sort of the list. Both are in the address, so one component writes it. */
export function CommunitiesListFilters({ sort: shownSort, query: shownQuery }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [sort, setSort] = useState(shownSort);
  const [query, setQuery] = useState(shownQuery);
  // What was asked for last. The page follows later, and the reader may have typed on by then.
  const asked = useRef({ sort, query });

  // The page shows something else than was asked for: the reader went back or followed a link.
  useEffect(() => {
    if (shownSort === asked.current.sort && shownQuery === asked.current.query) return;
    asked.current = { sort: shownSort, query: shownQuery };
    setSort(shownSort);
    setQuery(shownQuery);
  }, [shownSort, shownQuery]);

  const ask = (next: { sort: string; query: string }, how: "push" | "replace") => {
    asked.current = next;
    const params = new URLSearchParams();
    if (next.query) params.set("q", next.query);
    if (next.sort !== "rank") params.set("sort", next.sort);
    const search = params.toString();
    startTransition(() => router[how](`/communities${search && `?${search}`}`));
  };

  useDebounce(
    () => {
      if (query !== asked.current.query) ask({ sort, query }, "replace");
    },
    1000,
    [query]
  );

  return (
    <div className="flex flex-col sm:flex-row gap-4 justify-between">
      <SearchBox
        placeholder={i18next.t("g.search")}
        value={query}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
      />
      <div>
        <FormControl
          type="select"
          value={sort}
          onChange={(e: ChangeEvent<HTMLSelectElement>) => {
            setSort(e.target.value);
            ask({ sort: e.target.value, query }, "push");
          }}
          disabled={isPending}
        >
          <option value="hot">{i18next.t("communities.sort-hot")}</option>
          <option value="rank">{i18next.t("communities.sort-rank")}</option>
          <option value="subs">{i18next.t("communities.sort-subs")}</option>
          <option value="new">{i18next.t("communities.sort-new")}</option>
        </FormControl>
      </div>
    </div>
  );
}
