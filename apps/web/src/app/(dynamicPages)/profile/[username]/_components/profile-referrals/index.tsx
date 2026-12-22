"use client";
import React, { useMemo, useState } from "react";
import "./index.scss";
import { ProfileReferralsTable } from "@/app/(dynamicPages)/profile/[username]/_components/profile-referrals/profile-referrals-table";
import { Pagination } from "@ui/index";
import { Account } from "@/entities";
import { ProfileReferralHeader } from "@/app/(dynamicPages)/profile/[username]/_components/profile-referrals/profile-referral-header";
import { LinearProgress } from "@/features/shared";
import { getReferralsInfiniteQueryOptions, getReferralsStatsQueryOptions } from "@ecency/sdk";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

interface Props {
  account: Account;
}

export function ProfileReferrals({ account }: Props) {
  const { data, fetchNextPage, hasNextPage, isFetching } = useInfiniteQuery(
    getReferralsInfiniteQueryOptions(account.name)
  );
  const { data: stats } = useQuery(getReferralsStatsQueryOptions(account.name));

  const [page, setPage] = useState(1);
  const pageSize = 20;

  const referrals = useMemo(
    () => data?.pages?.reduce((acc, item) => [...acc, ...item], []) ?? [],
    [data?.pages]
  );

  // The server is read in order, so a page further down needs all that comes before it.
  const openPage = async (page: number) => {
    setPage(page);
    let loaded = referrals.length;
    let hasMore = hasNextPage;
    while (hasMore && loaded < page * pageSize) {
      const result = await fetchNextPage({ cancelRefetch: false });
      if (result.isError) return;
      loaded = result.data?.pages.flat().length ?? 0;
      hasMore = result.hasNextPage;
    }
  };

  return (
    <div className="flex flex-col">
      <ProfileReferralHeader account={account} />
      {isFetching && <LinearProgress />}
      <div className="w-full overflow-x-auto">
        <ProfileReferralsTable account={account} page={page} pageSize={pageSize} />

        {referrals.length >= pageSize && (
          <Pagination
            className="mt-4"
            dataLength={stats?.total ?? 0}
            pageSize={pageSize}
            maxItems={4}
            page={page}
            onPageChange={openPage}
            showLastNo={false}
          />
        )}
      </div>
    </div>
  );
}
