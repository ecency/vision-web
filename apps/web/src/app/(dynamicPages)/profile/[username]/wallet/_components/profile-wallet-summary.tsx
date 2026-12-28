"use client";

import { useGlobalStore } from "@/core/global-store";
import { FormattedCurrency } from "@/features/shared";
import { type GeneralAssetInfo, getAccountWalletAssetInfoQueryOptions } from "@ecency/sdk";
import {
  getAccountWalletListQueryOptions
} from "@ecency/sdk/wallets";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import i18next from "i18next";
import useLocalStorage from "react-use/lib/useLocalStorage";

import clsx from "clsx";
import { TOKEN_COLORS_MAP } from "@/features/wallet";
import { StyledTooltip } from "@/features/ui";
import { ProfileWalletPendingEarnings } from "./profile-wallet-pending-earnings";
import { ProfileWalletTokensList } from "./profile-wallet-tokens-list";
import { PREFIX } from "@/utils/local-storage";
import { hasFiatValue } from "@/features/wallet/utils/has-fiat-value";

export function ProfileWalletSummary() {
  const { username } = useParams();
  const currency = useGlobalStore((state) => state.currency);
  const currencyRate = useGlobalStore((state) => state.currencyRate);
  const [showDetails, setShowDetails] = useLocalStorage(PREFIX + "_wallet_details", true);
  const detailsVisible = !!showDetails;
  const { data, isPending: isWalletListPending } = useQuery(
    getAccountWalletListQueryOptions((username as string).replace(/%40/g, ""), currency || "usd")
  );
  const queriesResult = useQueries({
    queries: (data ?? []).map((item: string) =>
      getAccountWalletAssetInfoQueryOptions((username as string).replace(/%40/g, ""), item, { refetch: false, currency: currency || "usd" })
    )
  });
  // Without one of these, or its price, a total would look like lost money.
  const isNeeded = (asset: string) => ["HIVE", "HP", "HBD"].includes(asset);
  const isTotalPending =
    isWalletListPending ||
    (data ?? []).some((asset: string, i) => {
      // The first count starts again with every read.
      const { isPending, failureCount, errorUpdateCount } = queriesResult[i];
      const hasFailed = failureCount > 0 || errorUpdateCount > 0;
      return isPending && hasFiatValue(asset) && (isNeeded(asset) || !hasFailed);
    });
  const isTotalUnknown =
    !data ||
    data.some((asset: string, i) => {
      const { data: info, isLoadingError } = queriesResult[i] ?? {};
      return (
        isNeeded(asset) && (isLoadingError || (!!info && info.accountBalance > 0 && !info.price))
      );
    });
  const totalBalance = useMemo(
    () =>
      queriesResult
        .map((query) => query.data as GeneralAssetInfo | undefined)
        .filter((data) => !data || hasFiatValue(data.name))
        .reduce(
          (acc, data) =>
            acc +
            (data
              ? (isNaN(data.accountBalance) ? 0 : data.accountBalance) *
                (data && isNaN(data.price) ? 0 : data.price)
              : 0),
          0
        ),
    [queriesResult]
  );
  const assetsParts = useMemo(
    () =>
      queriesResult
        .map((query) => query.data as GeneralAssetInfo | undefined)
        .filter((data) => data && hasFiatValue(data.name))
        .map((data) => {
          const fiatValue =
            (isNaN(data!.accountBalance) ? 0 : data!.accountBalance) *
            (data && isNaN(data.price) ? 0 : data!.price);

          return {
            asset: data!.name,
            percent:
              totalBalance > 0
                ? Math.round((fiatValue * 100) / totalBalance)
                : 0,
            fiatValue
          };
        })
        .reduce(
          (acc, item) => {
            const otherSection =
              acc.find(({ asset }) => asset === "Other") ?? {
                asset: "Other",
                percent: 0,
                fiatValue: 0
              };

            // Prices come in the user's currency; the limit is 75 US dollars.
            const shouldAggregateToOther = (item.fiatValue ?? 0) < 75 * currencyRate;

            if (shouldAggregateToOther) {
              otherSection.percent += item.percent;
              otherSection.fiatValue! += item.fiatValue ?? 0;

              return [
                ...acc.filter(({ asset }) => asset !== "Other"),
                otherSection
              ];
            }

            return [
              ...acc.filter(({ asset }) => asset !== "Other"),
              item,
              otherSection
            ];
          },
          [] as { asset: string; percent: number; fiatValue: number | undefined }[]
        )
        .filter((item) => item.asset !== "Other" || (item.fiatValue ?? 0) > 0),
    [totalBalance, queriesResult, currencyRate]
  );

  return (
    <div className="bg-white dark:bg-dark-200 rounded-xl p-3 mb-4 flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div className="text-gray-600 dark:text-gray-400 text-sm">Balance</div>
        <div className="text-xl font-bold text-blue-dark-sky">
          {isTotalPending ? (
            <div className="w-[80px] rounded-lg animate-pulse h-[28px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
          ) : isTotalUnknown ? (
            <span className="text-sm font-normal text-gray-600 dark:text-gray-400">
              {i18next.t("profile-wallet.balance-load-error")}
            </span>
          ) : (
            <FormattedCurrency value={totalBalance} skipConversion />
          )}
        </div>
      </div>
      <ProfileWalletPendingEarnings />
      <button
        onClick={() => setShowDetails(!detailsVisible)}
        className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors cursor-pointer self-start"
        aria-expanded={detailsVisible}
        aria-controls="wallet-details"
      >
        {detailsVisible
          ? i18next.t("wallet.hide-details", { defaultValue: "Hide details" })
          : i18next.t("wallet.show-details", { defaultValue: "Show details" })
        }
      </button>
      {detailsVisible && (
        <div id="wallet-details">
          <div className="flex w-full text-sm text-gray-400 dark:text-white rounded-lg overflow-hidden gap-0.5">
            {/* placeholders only while loading: a wallet of POINTS alone has no fiat distribution */}
            {assetsParts.length === 0 &&
              (isWalletListPending || queriesResult.some((q) => q.isPending)) && (
              <>
                <div className="w-[40%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
                <div className="w-[30%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
                <div className="w-[30%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
              </>
            )}
            {assetsParts.length > 0 &&
              assetsParts.map(({ asset, percent, fiatValue }) => (
                <StyledTooltip
                  style={{ width: `${percent}%` }}
                  key={asset}
                  content={
                    <div className="flex items-center gap-1">
                      {fiatValue && fiatValue > 0 && (
                        <>
                          <FormattedCurrency value={fiatValue} skipConversion />
                          <span>-</span>
                        </>
                      )}
                      <span>{asset}</span>
                    </div>
                  }
                >
                  <div
                    className={clsx(
                      "p-2",
                      TOKEN_COLORS_MAP[asset] ?? "bg-gradient-to-r from-[#fcc920] to-[#fcc920]/60"
                    )}
                  />
                </StyledTooltip>
              ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {assetsParts.length > 0 &&
              assetsParts.map(({ asset, fiatValue }) => (
                <div className="flex items-center gap-1 text-xs" key={asset}>
                  <div
                    className={clsx(
                      "w-3 h-3 rounded-full",
                      TOKEN_COLORS_MAP[asset] ?? "bg-gradient-to-r from-[#fcc920] to-[#fcc920]/60"
                    )}
                  />
                  {fiatValue && fiatValue > 0 && (
                    <>
                      <FormattedCurrency value={fiatValue} skipConversion />
                      <span>-</span>
                    </>
                  )}
                  <span>{asset}</span>
                </div>
              ))}
          </div>
          <ProfileWalletTokensList />
        </div>
      )}
    </div>
  );
}
