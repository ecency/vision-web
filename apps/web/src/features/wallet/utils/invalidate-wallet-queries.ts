import { getHiveEngineTokensBalancesQueryOptions } from "@ecency/sdk";
import { QueryClient } from "@tanstack/react-query";

const WALLET_QUERY_NAMESPACE = "ecency-wallets" as const;
const ASSETS_QUERY_NAMESPACE = "assets" as const;
const ASSET_GENERAL_INFO_SCOPE = "general-info" as const;

const USER_SCOPED_QUERY_KEY_PREFIXES = [
  [WALLET_QUERY_NAMESPACE, "asset-info"] as const,
  [WALLET_QUERY_NAMESPACE, "list"] as const,
  [WALLET_QUERY_NAMESPACE, "wallets"] as const,
  [WALLET_QUERY_NAMESPACE, "all-tokens-list"] as const
];

function invalidateWalletNamespaceQueries(
  queryClient: QueryClient,
  username: string
) {
  for (const queryKeyPrefix of USER_SCOPED_QUERY_KEY_PREFIXES) {
    queryClient.invalidateQueries({
      queryKey: [...queryKeyPrefix, username]
    });
  }
}

function invalidateAssetGeneralInfoQueries(
  queryClient: QueryClient,
  username: string
) {
  const generalInfoQueries = queryClient
    .getQueryCache()
    .findAll({ queryKey: [ASSETS_QUERY_NAMESPACE] })
    .filter(({ queryKey }) =>
      Array.isArray(queryKey) &&
      queryKey.includes(ASSET_GENERAL_INFO_SCOPE) &&
      queryKey[queryKey.length - 1] === username
    );

  for (const { queryKey } of generalInfoQueries) {
    queryClient.invalidateQueries({ queryKey });
  }
}

/** What balances are read out of: the next read asks for it anew, however fresh it is. */
export function outdateBalanceSources(queryClient: QueryClient, username: string) {
  for (const queryKey of [
    ["wallet", "portfolio", "v2", username],
    getHiveEngineTokensBalancesQueryOptions(username).queryKey
  ]) {
    queryClient.invalidateQueries({ queryKey, refetchType: "none" });
  }
}

export function invalidateWalletQueries(
  queryClient: QueryClient,
  username?: string
) {
  if (!username) {
    return;
  }

  setTimeout(() => {
    // First: the balances are read out of it.
    queryClient.invalidateQueries({ queryKey: ["wallet", "portfolio", "v2", username] });
    queryClient.invalidateQueries({
      queryKey: getHiveEngineTokensBalancesQueryOptions(username).queryKey
    });
    invalidateWalletNamespaceQueries(queryClient, username);
    invalidateAssetGeneralInfoQueries(queryClient, username);
  }, 6000);
  // The side chain can be further behind.
  setTimeout(() => {
    queryClient.invalidateQueries({
      queryKey: getHiveEngineTokensBalancesQueryOptions(username).queryKey
    });
  }, 20_000);
}
