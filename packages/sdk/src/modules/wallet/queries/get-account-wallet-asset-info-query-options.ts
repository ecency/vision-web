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

/** The portfolio is there, but one of its wallets did not answer in time. */
class UnansweredWalletError extends Error {}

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
      const sameSymbol = portfolio.wallets.filter(
        (item: PortfolioWalletItem) =>
          item.symbol.toUpperCase() === asset.toUpperCase()
      );
      // Anybody can give a token of the side chain any symbol: it only counts when nothing else has it.
      const others = sameSymbol.filter((item) => item.layer !== "engine");
      const items = others.length > 0 ? others : sameSymbol;
      const assetItem = items.find((item) => !item.error);

      if (!assetItem) {
        // With an error its balance is a zero that nobody has read. The next try asks for another
        // portfolio: this one stays as it is for a minute.
        if (items.length > 0) {
          queryClient.invalidateQueries({ queryKey: portfolioQuery.queryKey, refetchType: "none" });
          throw new UnansweredWalletError("[SDK][Wallet] - the balance could not be read");
        }
        return undefined;
      }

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
    } catch (error) {
      if (error instanceof UnansweredWalletError) throw error;
      return undefined;
    }
  };

  const queryKey = ["ecency-wallets", "asset-info", username, asset, currency];

  return queryOptions({
    queryKey,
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
      // Without any other price the last one, in the currency of the user already, is still the best
      // that is known. Not that of a coin for a token of the side chain with the same symbol.
      const last = queryClient.getQueryData<GeneralAssetInfo>(queryKey);
      const known = portfolioAssetInfo ?? last;
      const isToken = (info: GeneralAssetInfo) => info.layer?.toLowerCase() === "engine";
      const withPrice = (info: GeneralAssetInfo, price: number) => ({
        ...info,
        price: price || (last && isToken(last) === isToken(info) ? last.price : 0),
      });
      // The portfolio knows the balance: without a price it is still worth showing.
      const orPortfolio = (error: unknown) => {
        if (portfolioAssetInfo) return { ...portfolioAssetInfo, price: 0 };
        throw error;
      };

      const chainAssetInfo = {
        HIVE: getHiveAssetGeneralInfoQueryOptions,
        HP: getHivePowerAssetGeneralInfoQueryOptions,
        HBD: getHbdAssetGeneralInfoQueryOptions,
      }[asset];

      if (chainAssetInfo) {
        assetInfo = await fetchQuery(chainAssetInfo(username)).catch(orPortfolio);
      } else if (known && !isToken(known)) {
        // A coin of another chain: the side chain can only have a token with the same symbol.
        if (portfolioAssetInfo) return withPrice(portfolioAssetInfo, 0);
        throw new Error("[SDK][Wallet] - the balance could not be read");
      } else {
        // Check if it's a Hive Engine token
        const balances = await queryClient
          .fetchQuery(getHiveEngineTokensBalancesQueryOptions(username))
          .catch((error) => {
            if (portfolioAssetInfo) return [];
            throw error;
          });

        if (balances.some((balance) => balance.symbol === asset)) {
          assetInfo = await fetchQuery(
            getHiveEngineTokenGeneralInfoQueryOptions(username, asset)
          ).catch(orPortfolio);
        } else if (portfolioAssetInfo) {
          // Unknown asset but portfolio has data — use it as-is
          return withPrice(portfolioAssetInfo, 0);
        } else {
          throw new Error(
            `[SDK][Wallet] – unrecognized asset "${asset}"`
          );
        }
      }

      // If portfolio had rich data (parts, balance) but zero price,
      // merge the fallback price into the portfolio data
      const converted = (await convertPriceToUserCurrency(assetInfo))!;
      return withPrice(portfolioAssetInfo ?? converted, converted.price);
    },
  });
}
