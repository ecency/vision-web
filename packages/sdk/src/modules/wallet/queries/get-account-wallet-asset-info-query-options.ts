import { getQueryClient } from "@/modules/core";
import { getCurrencyRate } from "@/modules/market";
import { queryOptions } from "@tanstack/react-query";
import type { GeneralAssetInfo } from "../types";
import { getHiveAssetGeneralInfoQueryOptions } from "./get-hive-asset-general-info-query-options";
import { getHbdAssetGeneralInfoQueryOptions } from "./get-hbd-asset-general-info-query-options";
import { getHivePowerAssetGeneralInfoQueryOptions } from "./get-hive-power-asset-general-info-query-options";
import { getHiveEngineTokensBalancesQueryOptions } from "@/modules/hive-engine/queries";
import { getHiveEngineTokenGeneralInfoQueryOptions } from "@/modules/hive-engine/queries";
import { getPointsAssetGeneralInfoQueryOptions } from "@/modules/points/queries";
import {
  getPortfolioQueryOptions,
  type PortfolioResponse,
  type PortfolioWalletItem,
} from "./get-portfolio-query-options";

interface Options {
  refetch?: boolean;
  currency?: string;
}

export function getAccountWalletAssetInfoQueryOptions(
  username: string,
  asset: string,
  options: Options = { refetch: false }
) {
  const queryClient = getQueryClient();
  const currency = options.currency ?? "usd";

  const fetchQuery = async (qo: any) => {
    if (options.refetch) {
      await queryClient.fetchQuery(qo);
    } else {
      await queryClient.prefetchQuery(qo);
    }
    const assetInfo = queryClient.getQueryData<GeneralAssetInfo>(qo.queryKey);
    if (!assetInfo) {
      throw new Error("[SDK][Wallet] - the balance could not be read");
    }
    return assetInfo;
  };

  const convertPriceToUserCurrency = async (
    assetInfo: GeneralAssetInfo | undefined
  ): Promise<GeneralAssetInfo | undefined> => {
    if (!assetInfo || currency === "usd") {
      return assetInfo;
    }

    try {
      const conversionRate = await getCurrencyRate(currency);
      return {
        ...assetInfo,
        price: assetInfo.price * conversionRate,
      };
    } catch (error) {
      console.warn(`Failed to convert price from USD to ${currency}:`, error);
      // A price in dollars would be shown as one in the user's currency.
      return { ...assetInfo, price: 0 };
    }
  };

  const portfolioQuery = getPortfolioQueryOptions(username, currency, true);

  const getPortfolioAssetInfo = async () => {
    try {
      const portfolio: PortfolioResponse = await queryClient.fetchQuery(portfolioQuery);
      const assetItem = portfolio.wallets.find(
        (item: PortfolioWalletItem) =>
          item.symbol.toUpperCase() === asset.toUpperCase()
      );

      // With an error its balance is a zero that nobody has read.
      if (!assetItem || assetItem.error) return undefined;

      const parts: Array<{ name: string; balance: number }> = [];

      if (assetItem.liquid !== undefined && assetItem.liquid !== null) {
        parts.push({ name: "liquid", balance: assetItem.liquid });
      }

      if (assetItem.staked !== undefined && assetItem.staked !== null && assetItem.staked > 0) {
        parts.push({ name: "staked", balance: assetItem.staked });
      }

      if (assetItem.savings !== undefined && assetItem.savings !== null && assetItem.savings > 0) {
        parts.push({ name: "savings", balance: assetItem.savings });
      }

      if (assetItem.extraData && Array.isArray(assetItem.extraData)) {
        for (const extraItem of assetItem.extraData) {
          if (!extraItem || typeof extraItem !== "object") continue;

          const dataKey = extraItem.dataKey;
          const value = extraItem.value;

          if (typeof value === "string") {
            const cleanValue = value.replace(/,/g, "");
            const match = cleanValue.match(/[+-]?\s*(\d+(?:\.\d+)?)/);
            if (match) {
              const numValue = Math.abs(Number.parseFloat(match[1]));

              if (dataKey === "delegated_hive_power") {
                parts.push({ name: "outgoing_delegations", balance: numValue });
              } else if (dataKey === "received_hive_power") {
                parts.push({ name: "incoming_delegations", balance: numValue });
              } else if (dataKey === "powering_down_hive_power") {
                parts.push({ name: "pending_power_down", balance: numValue });
              }
            }
          }
        }
      }

      return {
        name: assetItem.symbol,
        title: assetItem.name,
        price: assetItem.fiatRate,
        accountBalance: assetItem.balance,
        apr: assetItem.apr?.toString(),
        layer: assetItem.layer,
        pendingRewards: assetItem.pendingRewards,
        parts,
      } as GeneralAssetInfo;
    } catch {
      return undefined;
    }
  };

  return queryOptions({
    queryKey: ["ecency-wallets", "asset-info", username, asset, currency],
    // An operation on another page only marks it as stale.
    refetchOnMount: true,
    queryFn: async () => {
      const portfolioAssetInfo = await getPortfolioAssetInfo();

      // Ecency Points carry no fiat value: ignore any rate the portfolio sends and never look one up elsewhere.
      if (asset.toUpperCase() === "POINTS") {
        if (portfolioAssetInfo) {
          return { ...portfolioAssetInfo, price: 0 };
        }
        return fetchQuery(getPointsAssetGeneralInfoQueryOptions(username));
      }

      if (portfolioAssetInfo && portfolioAssetInfo.price > 0) {
        return portfolioAssetInfo;
      }

      let assetInfo: GeneralAssetInfo | undefined;

      const chainAssetInfo = {
        HIVE: getHiveAssetGeneralInfoQueryOptions,
        HP: getHivePowerAssetGeneralInfoQueryOptions,
        HBD: getHbdAssetGeneralInfoQueryOptions,
      }[asset];

      if (chainAssetInfo) {
        assetInfo = await fetchQuery(chainAssetInfo(username)).catch((error) => {
          // The portfolio knows the balance: without a price it is still worth showing.
          if (portfolioAssetInfo) return { ...portfolioAssetInfo, price: 0 };
          throw error;
        });
      } else {
        // Check if it's a Hive Engine token
        const balances = await queryClient.ensureQueryData(
          getHiveEngineTokensBalancesQueryOptions(username)
        );

        if (balances.some((balance) => balance.symbol === asset)) {
          assetInfo = await fetchQuery(
            getHiveEngineTokenGeneralInfoQueryOptions(username, asset)
          );
        } else if (portfolioAssetInfo) {
          // Unknown asset but portfolio has data — use it as-is
          return portfolioAssetInfo;
        } else {
          throw new Error(
            `[SDK][Wallet] – unrecognized asset "${asset}"`
          );
        }
      }

      // If portfolio had rich data (parts, balance) but zero price,
      // merge the fallback price into the portfolio data
      if (portfolioAssetInfo && assetInfo) {
        const converted = await convertPriceToUserCurrency(assetInfo);
        return {
          ...portfolioAssetInfo,
          price: converted!.price,
        };
      }

      return await convertPriceToUserCurrency(assetInfo);
    },
  });
}
