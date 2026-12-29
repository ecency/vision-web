import { Button } from "@/features/ui";
import {
  AssetOperation,
  parseAsset,
  vestsToHp,
  getAccountWalletAssetInfoQueryOptions,
} from "@ecency/sdk";
import { getBadActorsQueryOptions,
  getDynamicPropsQueryOptions, getHiveEngineBalancesWithUsdQueryOptions,
  getHiveEngineTokenDelegationQueryOptions } from "@ecency/sdk";
import { yupResolver } from "@hookform/resolvers/yup";
import { useQuery } from "@tanstack/react-query";
import { UilArrowRight } from "@tooni/iconscout-unicons-react";
import i18next from "i18next";
import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import * as yup from "yup";
import { WalletOperationCard } from "./wallet-opearation-card";
import { WalletOperationAmountForm } from "./wallet-operation-amount-form";
import { formatNumber } from "@/utils";
import { callRPC } from "@ecency/sdk";
import { hpToVests } from "@/features/shared/transfer/hp-to-vests";
import {
  amountStep,
  enginePrecisionStatus,
  isEngineLayer,
  operationAssetPrecision,
  truncateAmount
} from "./operation-amount";
import { isKeyInMemo, operationCarriesMemo, prepareOperationMemo } from "./operation-memo";
import { error as showError } from "@/features/shared";
import { formatError } from "@/api/format-error";

interface Props {
  to?: string;
  data?: Record<string, any>;
  asset: string;
  username: string;
  showSubmit: boolean;
  showMemo?: boolean;
  operation: AssetOperation;
  onSubmit: (data: { to: string; amount: string; memo?: string | undefined; from: string }) => void;
}

export function WalletOperationsTransfer({
  data,
  to: toProp,
  asset,
  username,
  operation,
  onSubmit,
  showSubmit,
  showMemo = false
}: Props) {
  const shouldDefaultToSelf = useMemo(
    () =>
      [
        AssetOperation.Stake,
        AssetOperation.Unstake,
        AssetOperation.WithdrawFromSavings,
        AssetOperation.ClaimInterest,
        AssetOperation.Convert
      ].includes(operation),
    [operation]
  );

  const [to, setTo] = useState<string>(
    data?.to ?? toProp ?? (shouldDefaultToSelf ? username : "")
  );

  const { data: accountWallet } = useQuery(
    getAccountWalletAssetInfoQueryOptions(username, asset)
  );

  const { data: dynamicProps } = useQuery(getDynamicPropsQueryOptions());
  const hivePerMVests = dynamicProps?.hivePerMVests ?? 0;
  // A delegation is signed in VESTS worked out from HP: never without the chain's rate.
  const isHpRateMissing =
    asset === "HP" && operation === AssetOperation.Delegate && !(hivePerMVests > 0);

  const sanitizedTo = useMemo(() => to?.replace(/^@/, "") ?? "", [to]);

  useEffect(() => {
    if (data?.to) {
      setTo(data.to);
      return;
    }

    if (toProp) {
      setTo(toProp);
      return;
    }

    if (shouldDefaultToSelf) {
      setTo(username);
    }
  }, [data?.to, operation, shouldDefaultToSelf, toProp, username]);

  // The portfolio declares "engine"; compare without case either way.
  const isEngineToken = isEngineLayer(accountWallet?.layer);
  // A Hive Engine token has its own precision (up to 8 decimals); everything
  // else here uses 3 (#2127).
  const { data: engineBalances, fetchStatus: engineBalancesFetch } = useQuery({
    ...getHiveEngineBalancesWithUsdQueryOptions(username, dynamicProps),
    enabled: isEngineToken && !!username
  });
  const knownPrecision = useMemo(
    () => operationAssetPrecision(isEngineToken, engineBalances, asset),
    [asset, engineBalances, isEngineToken]
  );
  // Until an engine token's precision is known, nothing can be submitted.
  const precision = knownPrecision ?? 3;
  const step = amountStep(precision);
  const liquidBalance = useMemo(() => {
    const balance = accountWallet?.parts?.find((part) =>
      ["current", "liquid"].includes(part.name)
    )?.balance;

    if (balance !== undefined && balance !== null) {
      const parsed = Number(balance);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }

    const fallback = Number(accountWallet?.accountBalance ?? 0);
    return Number.isFinite(fallback) ? fallback : 0;
  }, [accountWallet?.accountBalance, accountWallet?.parts]);
  const stakedBalance = useMemo(
    () =>
      Number(
        accountWallet?.parts?.find((part) => part.name === "staked")?.balance ?? 0
      ),
    [accountWallet?.parts]
  );
  const savingsBalance = useMemo(
    () =>
      Number(
        accountWallet?.parts?.find((part) => part.name === "savings")?.balance ?? 0
      ),
    [accountWallet?.parts]
  );
  const delegatingBalance = useMemo(
    () =>
      Number(
        accountWallet?.parts?.find((part) =>
          ["outgoing_delegations", "delegating"].includes(part.name)
        )?.balance ?? 0
      ),
    [accountWallet?.parts]
  );
  const hpBalance = useMemo(
    () =>
      Number(
        accountWallet?.parts?.find((part) => part.name === "hp_balance")?.balance ??
          accountWallet?.accountBalance ??
          0
      ),
    [accountWallet?.accountBalance, accountWallet?.parts]
  );
  const poweringDownBalance = useMemo(
    () =>
      Number(
        accountWallet?.parts?.find((part) =>
          ["pending_power_down", "powering_down"].includes(part.name)
        )?.balance ?? 0
      ),
    [accountWallet?.parts]
  );

  const shouldFetchExistingDelegation =
    asset === "HP" &&
    operation === AssetOperation.Delegate &&
    !isHpRateMissing &&
    Boolean(username) &&
    Boolean(sanitizedTo);

  const { data: existingDelegationHp, isFetchedAfterMount, isSuccess } =
    useQuery({
      queryKey: [
        "wallets",
        "hp",
        "delegation",
        username,
        sanitizedTo,
        hivePerMVests,
      ],
      enabled: shouldFetchExistingDelegation,
      // A delegation replaces the running one: what it was before the last change is not offered.
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
      queryFn: async () => {
        const delegations = (await callRPC(
          "condenser_api.get_vesting_delegations",
          [username, sanitizedTo, 1]
        )) as { delegatee: string; vesting_shares: string }[];

        const matched = delegations.find(
          (delegation) => delegation.delegatee === sanitizedTo
        );

        return matched
          ? vestsToHp(parseAsset(matched.vesting_shares).amount, hivePerMVests)
          : null;
      },
    });

  // A read that failed is no answer: the amount would become 0, which takes the delegation away.
  const isExistingDelegationFetched = isFetchedAfterMount && isSuccess;

  const isEngineUndelegation = isEngineToken && operation === AssetOperation.Undelegate;
  const engineDelegation = useQuery({
    ...getHiveEngineTokenDelegationQueryOptions(username, sanitizedTo, asset),
    enabled: isEngineUndelegation && Boolean(username) && Boolean(sanitizedTo)
  });
  // Only what was read now, not before the last change: unknown is not the same as nothing.
  const delegatedToRecipient =
    engineDelegation.isFetchedAfterMount && engineDelegation.isSuccess
      ? Number(engineDelegation.data)
      : undefined;

  const { displayBalance, maxAmount } = useMemo(() => {
    if (!accountWallet) {
      return { displayBalance: undefined as number | undefined, maxAmount: 0 };
    }

    if (!isEngineToken) {
      if (asset === "HP") {
        if (operation === AssetOperation.Delegate) {
          const available = Math.max(hpBalance - delegatingBalance, 0);
          const otherDelegations = Math.max(
            delegatingBalance - (existingDelegationHp ?? 0),
            0
          );
          const capacity = Math.max(
            existingDelegationHp ?? 0,
            hpBalance - poweringDownBalance - otherDelegations
          );

          return { displayBalance: available, maxAmount: capacity };
        }

        if (operation === AssetOperation.PowerDown) {
          const available = Math.max(hpBalance - delegatingBalance, 0);

          return { displayBalance: available, maxAmount: available };
        }
      }

      if (
        [
          AssetOperation.Transfer,
          AssetOperation.TransferToSavings,
          AssetOperation.PowerUp,
        ].includes(operation)
      ) {
        return { displayBalance: liquidBalance, maxAmount: liquidBalance };
      }

      if (
        [
          AssetOperation.WithdrawFromSavings,
          AssetOperation.ClaimInterest,
        ].includes(operation)
      ) {
        return { displayBalance: savingsBalance, maxAmount: savingsBalance };
      }

      const total = Number(accountWallet.accountBalance ?? 0);

      return { displayBalance: total, maxAmount: total };
    }

    if (
      [AssetOperation.Transfer, AssetOperation.PowerUp, AssetOperation.Stake].includes(
        operation
      )
    ) {
      return { displayBalance: liquidBalance, maxAmount: liquidBalance };
    }

    if (operation === AssetOperation.Undelegate) {
      // The own stake no longer holds what is delegated, and each account gives back only its part.
      return { displayBalance: delegatedToRecipient, maxAmount: delegatedToRecipient ?? 0 };
    }

    if ([AssetOperation.Unstake, AssetOperation.Delegate].includes(operation)) {
      return { displayBalance: stakedBalance, maxAmount: stakedBalance };
    }

    const total = Number(accountWallet.accountBalance ?? 0);

    return { displayBalance: total, maxAmount: total };
  }, [
    accountWallet,
    asset,
    delegatedToRecipient,
    delegatingBalance,
    existingDelegationHp,
    hpBalance,
    isEngineToken,
    liquidBalance,
    operation,
    poweringDownBalance,
    savingsBalance,
    stakedBalance,
  ]);

  const validationMax = maxAmount || step;

  const minAmount = useMemo(
    () => (asset === "HP" && operation === AssetOperation.Delegate ? 0 : step),
    [asset, operation, step]
  );

  const recipientBalance = useMemo(() => {
    if (!accountWallet || !isEngineToken) {
      return undefined;
    }

    if (sanitizedTo !== username) {
      return undefined;
    }

    if ([AssetOperation.Stake, AssetOperation.Unstake].includes(operation)) {
      return stakedBalance;
    }

    return undefined;
  }, [
    accountWallet,
    isEngineToken,
    operation,
    sanitizedTo,
    stakedBalance,
    username,
  ]);

  const defaultAmount = useMemo(() => {
    const fallbackAmount =
      data?.amount ?? (operation === AssetOperation.ClaimInterest ? 0.001 : 0);

    if (asset === "HP" && operation === AssetOperation.Delegate) {
      const parsed =
        typeof fallbackAmount === "string"
          ? parseFloat(fallbackAmount)
          : Number(fallbackAmount);

      if (Number.isFinite(parsed)) {
        return Number(formatNumber(parsed, 3));
      }

      return 0;
    }

    return fallbackAmount;
  }, [asset, data?.amount, operation]);

  const methods = useForm({
    resolver: yupResolver(
      yup.object({
        amount: yup
          .number()
          .required(i18next.t("validation.required"))
          .min(minAmount)
          .max(validationMax),
        // A private key must never go out as a memo: memos are public on chain.
        memo: yup
          .string()
          .test("not-a-key", i18next.t("transfer.memo-error"), (value) => !isKeyInMemo(value ?? ""))
      })
    ),
    defaultValues: {
      amount: defaultAmount,
      memo: data?.memo ?? ""
    }
  });

  // Read while rendering: the form keeps it up to date only for whoever reads it.
  const isAmountTouched = !!methods.formState.dirtyFields.amount;

  useEffect(() => {
    if (
      asset !== "HP" ||
      operation !== AssetOperation.Delegate ||
      !shouldFetchExistingDelegation ||
      !isExistingDelegationFetched
    ) {
      return;
    }

    if (isAmountTouched) {
      return;
    }

    methods.setValue(
      "amount",
      Number(formatNumber(existingDelegationHp ?? 0, 3)),
      {
        shouldDirty: false,
      }
    );
  }, [
    asset,
    existingDelegationHp,
    isAmountTouched,
    isExistingDelegationFetched,
    methods,
    operation,
    shouldFetchExistingDelegation,
  ]);

  const hasValidRecipient = Boolean(sanitizedTo);
  // Belongs to the recipient, not to the name field, which is gone once the name is accepted.
  const { data: badActors } = useQuery(getBadActorsQueryOptions());
  const isBadActor = !!badActors?.has(sanitizedTo.toLowerCase());
  const allowSubmitWithoutBalance =
    asset === "HP" &&
    operation === AssetOperation.Delegate &&
    Boolean(existingDelegationHp && existingDelegationHp > 0);
  // Fetching or paused (offline, it runs on reconnect): still on its way.
  // "Unavailable" only once a lookup has ended without the details.
  const precisionStatus =
    enginePrecisionStatus(isEngineToken, knownPrecision, engineBalancesFetch !== "idle") ??
    enginePrecisionStatus(
      isEngineUndelegation && hasValidRecipient,
      delegatedToRecipient ?? null,
      engineDelegation.fetchStatus !== "idle"
    );
  const isSubmitDisabled =
    knownPrecision === null ||
    isHpRateMissing ||
    // The amount shown is not yet the one delegated to this account.
    (shouldFetchExistingDelegation && !isExistingDelegationFetched && !isAmountTouched) ||
    !hasValidRecipient ||
    (maxAmount <= 0 && !allowSubmitWithoutBalance);

  return (
    <div className="grid">
      <div className="grid grid-cols-1 md:grid-cols-2">
        <WalletOperationCard
          label="from"
          asset={asset}
          balance={displayBalance}
          username={username}
          onBalanceClick={
            // Unknown precision: a fallback of 3 would cut an 8-decimal balance.
            knownPrecision === null
              ? undefined
              : () => methods.setValue("amount", +truncateAmount(displayBalance ?? 0, knownPrecision) || 0, { shouldDirty: true })
          }
        />
        <WalletOperationCard
          label="to"
          asset={asset}
          balance={recipientBalance}
          username={to ?? ""}
          onUsernameSubmit={(v) => setTo(v ?? "")}
          editable={
            showSubmit &&
            ![
              AssetOperation.Unstake,
              AssetOperation.ClaimInterest,
              AssetOperation.Convert
            ].includes(operation)
          }
          onBalanceClick={
            // Unknown precision: a fallback of 3 would cut an 8-decimal balance.
            knownPrecision === null
              ? undefined
              : () => methods.setValue("amount", +truncateAmount(recipientBalance ?? displayBalance ?? 0, knownPrecision) || 0, { shouldDirty: true })
          }
        />
      </div>

      {isBadActor && (
        <div className="px-4 pb-4 text-warning-ink dark:text-warning-default text-sm" role="alert">
          {i18next.t("transfer.to-bad-actor")}
        </div>
      )}

      <FormProvider {...methods}>
        <form
          className="block"
          onSubmit={methods.handleSubmit(async (data) => {
            if (isHpRateMissing) return;
            // A memo starting with # goes out encrypted for the recipient, as
            // in the shared Transfer dialog.
            let memo = data.memo ?? "";
            try {
              // Only operations that carry a memo on chain.
              if (showMemo && operationCarriesMemo(operation)) {
                memo = await prepareOperationMemo(memo, username, sanitizedTo);
              }
            } catch (e) {
              showError(...formatError(e));
              return;
            }
            const amountString =
              asset === "HP" && operation === AssetOperation.Delegate
                ? hpToVests(Number(data.amount), hivePerMVests)
                : `${truncateAmount(Number(data.amount), precision)} ${asset}`;

            onSubmit({
              ...data,
              memo,
              amount: amountString,
              from: username,
              to: sanitizedTo,
            });
          })}
        >
          <div className="border-y border-[--border-color] flex flex-col py-4 gap-4 font-mono">
            <WalletOperationAmountForm readonly={!showSubmit} showMemo={showMemo} step={step} />
          </div>

          <div className="flex justify-between items-center p-4">
            <div className="flex flex-col text-sm">
              <div className="uppercase text-xs font-semibold text-gray-600 dark:text-gray-400">
                {i18next.t("transfer.fee")}
              </div>
              <div className="text-black dark:text-white font-semibold">0.0%</div>
            </div>
            {showSubmit && (
              <Button
                type="submit"
                disabled={isSubmitDisabled}
                icon={<UilArrowRight />}
              >
                {i18next.t("g.continue")}
              </Button>
            )}
          </div>
          {showSubmit && (
            // Mounted empty first, so a screen reader announces the message
            // when it appears.
            <div className="px-4 pb-4 empty:p-0 text-sm text-gray-600 dark:text-gray-400" role="status">
              {precisionStatus &&
                i18next.t(
                  precisionStatus === "loading"
                    ? "transfer.token-details-loading"
                    : "transfer.token-details-unavailable"
                )}
            </div>
          )}
        </form>
      </FormProvider>
    </div>
  );
}
