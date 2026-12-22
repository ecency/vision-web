"use client";

import React, { useMemo } from "react";
import {
    DetectBottom,
    EntryListContent,
    EntryListLoadingItem,
    LinearProgress
} from "@/features/shared";
import { getAccountVoteHistoryInfiniteQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery } from "@tanstack/react-query";
import { hiveTxUtils } from "@ecency/sdk";
import { Account, Entry } from "@/entities";
import { ListStyle } from "@/enums";
import { useGlobalStore } from "@/core/global-store";
import { useBottomPagination } from "@/core/hooks/use-bottom-pagination";
import type { InfiniteData } from "@tanstack/react-query";

interface Props {
    section: string;
    account: Account;
}

const limit = 20;
const days = 7.0;

// matches the page shape returned by getAccountVoteHistoryQuery
type VoteHistoryPage = {
    lastDate: number;
    lastItemFetched: number;
    entries: Entry[];
};

export function CurationTrail({ account, section }: Props) {
    const listStyle = useGlobalStore((s) => s.listStyle);
    // Create filters with BigInt polyfill fallback for older browsers
    const filters = useMemo<(string | null)[]>(() => {
        try {
            // Try to create the bitmask filter (requires BigInt support)
            return hiveTxUtils.makeBitMaskFilter([hiveTxUtils.operations.vote]);
        } catch (error) {
            // Fallback for browsers without BigInt support (Safari < 14, older browsers)
            // Using empty array means no filter - will return all operations,
            // but the query still filters for votes in the result processing
            console.warn("BigInt not supported, using fallback filter", error);
            return [];
        }
    }, []);

    // cast the hook result to an infinite query over VoteHistoryPage
    const result = useInfiniteQuery(
        getAccountVoteHistoryInfiniteQueryOptions(account.name, {
            limit,
            filters,
            dayLimit: days
        })
    );

    const { isLoading } = result;
    const data = result.data as InfiniteData<VoteHistoryPage, unknown> | undefined;
    const isWithinLimit = (data?.pages.at(-1)?.lastDate ?? 0) <= days;
    const loadMore = useBottomPagination({ ...result, hasNextPage: result.hasNextPage && isWithinLimit });

    const entries = useMemo(
        () => data?.pages?.reduce<Entry[]>((acc, page) => acc.concat(page.entries), []) ?? [],
        [data?.pages]
    );

    return (
        <div className="entry-list">
            <div className={`entry-list-body ${listStyle === ListStyle.grid ? "grid-view" : ""}`}>
                <EntryListContent
                    username={account.name}
                    loading={isLoading}
                    isPromoted={false}
                    sectionParam={section}
                    entries={entries}
                />
                {isLoading && (
                    <>
                        <EntryListLoadingItem />
                        <LinearProgress />
                    </>
                )}
                <DetectBottom onBottom={loadMore} />
            </div>
        </div>
    );
}
