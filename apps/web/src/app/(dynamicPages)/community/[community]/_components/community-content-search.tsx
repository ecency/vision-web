"use client";

import i18next from "i18next";
import { SearchBox } from "@/features/shared";
import { ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDebounce } from "react-use";
import { Community } from "@/entities";

interface Props {
  community: Community;
  filter: string;
}

export function CommunityContentSearch({ community, filter }: Props) {
  const query = useSearchParams()?.get("q") ?? "";
  const router = useRouter();
  const [search, setSearch] = useState(query);
  // What is searched for. The address follows later, and the reader may have typed on by then.
  const searchedRef = useRef(query);

  useEffect(() => {
    if (query === searchedRef.current) return;
    searchedRef.current = query;
    setSearch(query);
  }, [query]);

  const handleChangeSearch = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value),
    []
  );

  useDebounce(
    () => {
      if (search === searchedRef.current) return;
      searchedRef.current = search;
      router.push(`/${filter}/${community.name}${search ? `?q=${encodeURIComponent(search)}` : ""}`);
    },
    2000,
    [search]
  );

  return (
    <SearchBox
      placeholder={i18next.t("search-comment.search-placeholder")}
      value={search}
      onChange={handleChangeSearch}
      autoComplete="off"
      showcopybutton={true}
      filter={`${community!!.name}`}
      username={filter}
    />
  );
}
