"use client";

import { useDataLimit } from "@/utils/data-limit";
import { getAccountReputationsQueryOptions } from "@ecency/sdk";
import defaults from "@/defaults";
import { Community, Reputations } from "@/entities";
import { SuggestionList, UserAvatar } from "@/features/shared";
import { accountReputation } from "@/utils";
import { getCommunitiesQueryOptions, getTrendingTagsQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@ui/badge";
import i18next from "i18next";
import { usePathname, useRouter } from "next/navigation";
import React, { ReactElement, useCallback, useEffect, useMemo, useState } from "react";
import { useLatest, usePrevious } from "react-use";
import { makePathProfile } from "../profile-link";
import { makePathTag } from "../tag";

/** How long a pause in typing is before the nodes are asked. */
const TYPING_PAUSE_MS = 250;

export interface SuggestionGroup<T = any> {
  header?: string;
  items: T[];
  renderer?: (item: T) => React.ReactNode;
  onSelect?: (item: T) => void;
}

interface Props {
  value: string;
  children: ReactElement;
  containerClassName?: string;
  changed: boolean;
  extraSuggestions?: (value: string) => SuggestionGroup[];
}

export function SearchSuggester({
  changed,
  value,
  children,
  containerClassName,
  extraSuggestions
}: Props) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const previousPathname = usePrevious(pathname);
  const dataLimit = useDataLimit();

  const [suggestions, setSuggestions] = useState<string[] | Community[]>([]);
  const [_, setMode] = useState("");
  const [suggestionWithMode, setSuggestionWithMode] = useState<SuggestionGroup[]>([]);

  const { data: trendingTagsPages } = useInfiniteQuery(getTrendingTagsQueryOptions(250));
  const trendingTags = useMemo(() => trendingTagsPages?.pages[0] ?? [], [trendingTagsPages?.pages]);

  useEffect(() => {
    if (previousPathname !== pathname) {
      setSuggestions([]);
      setMode("");
    }
  }, [pathname, previousPathname]);

  const accountSelected = useCallback(
    (name: string) => {
      const loc = makePathProfile(name);
      router.push(loc);
    },
    [router]
  );

  const tagSelected = useCallback(
    (tag: string) => {
      const loc = makePathTag(defaults.filter, tag);
      router.push(loc);
    },
    [router]
  );

  const communitySelected = useCallback(
    (item: Community) => {
      const loc = makePathTag(defaults.filter, item.name);
      router.push(loc);
    },
    [router]
  );

  const suggest = useLatest(async (isCurrent: () => boolean) => {
    const extraSuggestionGroups = extraSuggestions?.(value) ?? [];

    const applySuggestionGroups = (
      groups: SuggestionGroup[],
      suggestionItems: string[] | Community[] = []
    ) => {
      const combinedGroups = [...extraSuggestionGroups, ...groups];

      if (combinedGroups.length > 0) {
        setSuggestionWithMode(combinedGroups);
        setSuggestions(suggestionItems);
        return true;
      }

      setSuggestionWithMode([]);
      setSuggestions([]);
      return false;
    };

    // # Tags
    if (value.startsWith("#")) {
      const tag = value.replace("#", "");
      const suggestions = trendingTags
        .filter((x: string) => x.toLowerCase().indexOf(tag.toLowerCase()) === 0)
        .filter((x: string) => x.indexOf("hive-") === -1)
        .map((x) => `#${x}`)
        .slice(0, 20);

      const suggestionWithMode = [
        {
          header: i18next.t("search.header-tag"),
          onSelect: (i: string) => {
            tagSelected(i.replace("#", ""));
          },
          items: suggestions
        }
      ];
      setMode("tag");
      applySuggestionGroups(suggestionWithMode, suggestions);
      return;
    }

    // Account
    if (value.startsWith("@")) {
      const name = value.replace("@", "");
      const r = await queryClient
        .fetchQuery(getAccountReputationsQueryOptions(name, 20))
        .catch(() => []);
      if (!isCurrent()) return;
      const validReputations = r || [];
      validReputations.sort((a, b) => (a.reputation > b.reputation ? -1 : 1));
      const suggestions = validReputations.map((x) => `${x.account}`);
      const suggestionWithMode = [
        {
          header: i18next.t("search.header-account"),
          renderer: (i: Reputations) => {
            return (
              <>
                <UserAvatar username={i.account} size="medium" />
                <span style={{ marginLeft: "8px" }}>{i.account}</span>
                <span style={{ marginLeft: "8px" }}>({accountReputation(i.reputation)})</span>
              </>
            );
          },
          onSelect: (i: Reputations) => accountSelected(i.account),
          items: validReputations
        }
      ];
      setMode("account");
      applySuggestionGroups(suggestionWithMode, suggestions);
      return;
    }

    // Community
    if (value.startsWith("$")) {
      const q = value.replace("$", "");
      const r = await queryClient
        .fetchQuery(getCommunitiesQueryOptions("rank", q, dataLimit))
        .catch(() => []);
      if (!isCurrent()) return;
      const suggestionWithMode = [
        {
          header: i18next.t("search.header-community"),
          renderer: (i: Community) => i.title,
          onSelect: (i: Community) => communitySelected(i),
          items: r
        }
      ];
      setMode("comm");
      applySuggestionGroups(suggestionWithMode, r);
      return;
    }

    // Search ALL
    if (!!value) {
      // tags
      const tags_suggestions = trendingTags
        .filter((x: string) => x.toLowerCase().indexOf(value.toLowerCase()) === 0)
        .filter((x: string) => x.indexOf("hive-") === -1)
        .map((x) => `#${x}`)
        .slice(0, 2);
      const [lookup_accounts, get_communities] = await Promise.all([
        queryClient.fetchQuery(getAccountReputationsQueryOptions(value, 20)).catch(() => []),
        queryClient.fetchQuery(getCommunitiesQueryOptions("rank", value, 2)).catch(() => [])
      ]);
      if (!isCurrent()) return;
      // account
      const accountsug = (lookup_accounts || [])
        .sort((a, b) => (a.reputation > b.reputation ? -1 : 1))
        .slice(0, 3);
      // Community
      const communities_suggestions = get_communities || [];
      const suggestionWithMode = [
        {
          header: i18next.t("search.header-tag"),
          onSelect: (i: string) => tagSelected(i.replace("#", "")),
          items: tags_suggestions
        },
        {
          header: i18next.t("search.header-account"),
          renderer: (i: Reputations) => {
            return (
              <>
                <UserAvatar username={i.account} size="medium" />
                <span className="mx-2">{i.account}</span>
                <Badge>{accountReputation(i.reputation)}</Badge>
              </>
            );
          },
          onSelect: (i: Reputations) => accountSelected(i.account),
          items: accountsug
        },
        {
          header: i18next.t("search.header-community"),
          renderer: (i: Community) => {
            return i.title;
          },
          onSelect: (i: Community) => communitySelected(i),
          items: communities_suggestions
        }
      ];
      setMode("all");
      applySuggestionGroups(suggestionWithMode);
    } else {
      if (extraSuggestionGroups.length > 0) {
        setMode("custom");
        setSuggestionWithMode(extraSuggestionGroups);
        setSuggestions([]);
      } else {
        setMode("");
        setSuggestionWithMode([]);
        setSuggestions([]);
      }
    }
  });

  useEffect(() => {
    if (!changed) return;

    let isCurrent = true;
    // Tags come from the page itself and an emptied box closes the list: neither waits.
    const pause = !value || value.startsWith("#") ? 0 : TYPING_PAUSE_MS;
    const timer = setTimeout(() => suggest.current(() => isCurrent), pause);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [value, changed, suggest]);

  return (
    <SuggestionList
      searchValue={value}
      items={suggestions}
      modeItems={suggestionWithMode}
      containerClassName={containerClassName}
    >
      {children}
    </SuggestionList>
  );
}
