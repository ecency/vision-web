import { useActiveAccount } from "@/core/hooks/use-active-account";
import type { BeneficiaryRoute } from "@/entities";
import { isCommunity, normalizeBeneficiaryWeight } from "@/utils";
import { isValidAccountName, normalizeAccountName } from "@/utils/hive-account-name";
import { getAccountFullQueryOptions, getAccountsQueryOptions } from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { usePrevious } from "react-use";
import { withCommunityShare } from "../_utils/community-share";
import { usePublishState } from "./use-publish-state";

/**
 * The share that the owner of a community asks for. It is stored in the profile of the
 * community's own account, hive-xxxxxx, and goes to the account named there, or to the community
 * when none is named. Null when nobody is to be paid, undefined while that is not known.
 */
function useCommunityShare(community: string | undefined): BeneficiaryRoute | null | undefined {
  const { username } = useActiveAccount();

  const { data: owner } = useQuery({
    ...getAccountFullQueryOptions(community ?? ""),
    enabled: !!community
  });
  const stored = owner?.profile?.beneficiary;
  const named = isValidAccountName(stored?.account)
    ? normalizeAccountName(stored?.account)
    : community;

  // The chain refuses a post that pays an account that does not exist.
  const isToCheck = !!owner && !!named && named !== community;
  const { data: found } = useQuery({
    ...getAccountsQueryOptions([named ?? ""]),
    enabled: isToCheck
  });

  const weight = Math.round(normalizeBeneficiaryWeight(stored?.weight) ?? 0);
  const isFound = !isToCheck || found?.some(({ name }) => name === named);

  return useMemo(() => {
    if (!community || !named || owner === undefined) return undefined;
    if (weight < 1 || weight > 10000) return null;
    if (isFound === undefined) return undefined;
    const account = isFound ? named : community;
    return account === username ? null : { account, weight };
  }, [community, isFound, named, owner, username, weight]);
}

/** Keeps the share of the community on the post, whichever community is chosen. */
export function useDefaultBeneficiary() {
  const { tags, beneficiaries, setBeneficiaries } = usePublishState();
  const community = isCommunity(tags?.[0]) ? tags[0] : undefined;
  const previousCommunity = usePrevious(community);
  const share = useCommunityShare(community);

  useEffect(() => {
    if (previousCommunity && previousCommunity !== community) {
      setBeneficiaries((rows) => rows.filter(({ account }) => account !== previousCommunity));
    }
  }, [community, previousCommunity, setBeneficiaries]);

  // It comes back when the author takes it out
  useEffect(() => {
    setBeneficiaries((rows) => withCommunityShare(rows, community, share));
  }, [beneficiaries, community, setBeneficiaries, share]);
}
