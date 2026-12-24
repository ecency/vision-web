import type { DynamicProps } from "@/modules/core";
import { callRPC } from "@/modules/core/hive-tx";
import { getAccountFullQueryOptions } from "@/modules/accounts";
import { getDynamicPropsQueryOptions, getQueryClient } from "@/modules/core";
import type { FullAccount } from "@/modules/accounts";
import { queryOptions } from "@tanstack/react-query";
import type { GeneralAssetInfo } from "../types";
import { parseAsset } from "@/modules/core/utils";

export function getHiveAssetGeneralInfoQueryOptions(username: string) {
  return queryOptions({
    queryKey: ["assets", "hive", "general-info", username],
    staleTime: 60000,
    refetchInterval: 90000,
    queryFn: async () => {
      await getQueryClient().prefetchQuery(getDynamicPropsQueryOptions());
      await getQueryClient().prefetchQuery(
        getAccountFullQueryOptions(username)
      );

      const dynamicProps = getQueryClient().getQueryData<DynamicProps>(
        getDynamicPropsQueryOptions().queryKey
      );
      const accountData = getQueryClient().getQueryData<FullAccount>(
        getAccountFullQueryOptions(username).queryKey
      );

      if (!accountData) {
        throw new Error("[SDK][Wallet] - the balance could not be read");
      }

      const marketTicker = (await callRPC("condenser_api.get_ticker", [])
        .catch(() => undefined)) as { latest?: string } | undefined;

      const marketPrice = Number.parseFloat(marketTicker?.latest ?? "");

      const liquidBalance = parseAsset(accountData.balance).amount;
      const savingsBalance = parseAsset(accountData.savings_balance).amount;

      return {
        name: "HIVE",
        title: "Hive",
        price: Number.isFinite(marketPrice)
          ? marketPrice
          : dynamicProps
            ? dynamicProps.base / dynamicProps.quote
            : 0,
        accountBalance: liquidBalance + savingsBalance,
        parts: [
          {
            name: "current",
            balance: liquidBalance,
          },
          {
            name: "savings",
            balance: savingsBalance,
          },
        ],
      } satisfies GeneralAssetInfo;
    },
  });
}
