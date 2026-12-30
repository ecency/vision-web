"use client";

import { useDebounce } from "react-use";
import { LinearProgress, SearchBox } from "@/features/shared";
import i18next from "i18next";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useGlobalStore } from "@/core/global-store";
import clsx from "clsx";
import { ListStyle } from "@/enums";

interface Props {
  username: string;
}

export function ProfileSearch({ username }: Props) {
  const router = useRouter();
  const query = useSearchParams()?.get("query") ?? "";

  const listStyle = useGlobalStore((s) => s.listStyle);

  const [search, setSearch] = useState(query);
  const [typing, setTyping] = useState(false);

  const pathname = usePathname();
  const section = useMemo(() => pathname?.split("/")[2] ?? "posts", [pathname]);

  // Where the last search was sent. The address follows later, and the reader may have typed on by
  // then; any other address is a page the reader went to, and the box shows the search of that one.
  const address = `${pathname}?${query}`;
  const searchedRef = useRef(address);

  useEffect(() => {
    if (address === searchedRef.current) return;
    searchedRef.current = address;
    setSearch(query);
    setTyping(false);
  }, [address, query]);

  const handleChangeSearch = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    setSearch(value);
    setTyping(value.length !== 0);
  }, []);

  useDebounce(
    () => {
      setTyping(false);
      const next = `${pathname}?${search}`;
      if (next === searchedRef.current) return;
      searchedRef.current = next;
      router.push(search ? `${pathname}/?query=${encodeURIComponent(search)}` : `${pathname}`);
    },
    3000,
    [search]
  );

  if (!["blog", "", "posts", "comments"].includes(section)) {
    return <></>;
  }

  return (
    <div
      className={clsx(
        "reading-profile-search bg-white p-2 md:p-4",
        listStyle === ListStyle.grid ? "sm:rounded-xl mb-4" : "sm:rounded-t-xl"
      )}
    >
      <SearchBox
        placeholder={i18next.t("search-comment.search-placeholder")}
        value={search}
        onChange={handleChangeSearch}
        autoComplete="off"
        showcopybutton={true}
        username={`@${username}`}
        filter={section}
        queryName="query"
      />

      {typing && (
        <div className="mt-3">
          <LinearProgress />
        </div>
      )}
    </div>
  );
}
