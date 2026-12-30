import { CommunitiesListFilters } from "@/app/communities/_components/communities-list-filters";
import { CommunityCard } from "@/app/discover/@communities/_components/community-card";
import CommunityCardAnimated from "@/app/discover/@communities/_components/community-card-animated-client";
import { getCommunityCache } from "@/core/caches";
import { getQueryClient, prefetchQuery } from "@/core/react-query";
import { Communities, getCommunitiesQueryOptions } from "@ecency/sdk";
import i18next from "i18next";

interface Props {
  sort: string;
  query: string;
}

export async function CommunitiesList({ sort, query }: Props) {
  let list = getQueryClient().getQueryData<Communities>(
    getCommunitiesQueryOptions(sort, query).queryKey
  );

  const isEmpty = list?.length === 0;
  const ecencyCommunity =
    list?.find((x) => x.name === "hive-125125") ??
    (await prefetchQuery(getCommunityCache("hive-125125")));

  if (ecencyCommunity) {
    list = [ecencyCommunity, ...(list?.filter((x) => x.name !== "hive-125125") ?? [])];
  }

  return (
    <>
      <CommunitiesListFilters sort={sort} query={query} />
      <div className="list-items">
        {isEmpty && (
          <div className="no-results">{i18next.t("communities.no-results")}</div>
        )}
        <div className="grid grid-cols-12 gap-4 mt-4">
          {list?.map((x, i) => (
            <CommunityCardAnimated
              className="col-span-12 sm:col-span-6 md:col-span-4 xl:col-span-3"
              key={x.name}
              i={i}
            >
              <CommunityCard i={i} community={x} />
            </CommunityCardAnimated>
          ))}
        </div>
      </div>
    </>
  );
}
