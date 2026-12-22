"use client";

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { useState } from "react";
import { hpToVests } from "@/features/shared/transfer/hp-to-vests";
import type { TransferAsset, TransferMode } from "@/features/shared/transfer";
import { getDynamicPropsQueryOptions } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { invalidateWalletQueries } from "@/features/wallet/utils/invalidate-wallet-queries";
import { getLoginType } from "@/utils/user-token";
import { reportRcRejection } from "@/api/rc-shortfall-report";
import {
  useTransferMutation,
  useTransferPointMutation,
  useTransferToSavingsMutation,
  useTransferFromSavingsMutation,
  useTransferToVestingMutation,
  useWithdrawVestingMutation,
  useConvertMutation,
  useClaimInterestMutation,
  useDelegateVestingSharesMutation,
  useTransferEngineTokenMutation,
} from "@/api/sdk-mutations";

/**
 * VESTS to sign for an HP amount, at the chain's own rate: never at a
 * placeholder one, which is off by hundreds of times. Without a rate this
 * throws, so nothing is signed. 0 (stop) is 0 at any rate.
 */
async function vestsToSign(queryClient: QueryClient, hp: number): Promise<string> {
  if (hp === 0) {
    return "0.000000 VESTS";
  }
  const props = await queryClient.fetchQuery(getDynamicPropsQueryOptions()).catch(() => undefined);
  const hivePerMVests = props?.hivePerMVests ?? 0;
  if (!(hivePerMVests > 0)) {
    throw new Error(i18next.t("wallet.hp-rate-unavailable"));
  }
  return hpToVests(hp, hivePerMVests);
}

export interface SignTransferPayload {
  to: string;
  amount: string;
  memo: string;
  /** Overrides the hook-level asset for this call. Use when the desired asset
   *  may differ from the one captured by the hook (e.g. after a state update
   *  that hasn't triggered a re-render yet). */
  asset?: TransferAsset;
}

/**
 * Unified sign-transfer hook.
 *
 * Dispatches to the appropriate SDK mutation based on `mode` and `asset`.
 * Auth is handled entirely by the SDK adapter (showAuthUpgradeUI for web,
 * stored keys for mobile). No more KeyOrHot — single "Sign" button.
 */
export function useSignTransfer(mode: TransferMode, asset: TransferAsset) {
  const { activeUser } = useActiveAccount();
  const queryClient = useQueryClient();
  // From the first step on: the HP rate or a memo key may take a while before
  // any of the mutations below starts.
  const [isSigning, setIsSigning] = useState(false);

  // All SDK mutation hooks (lightweight — just useMutation wrappers)
  const transfer = useTransferMutation();
  const transferPoint = useTransferPointMutation();
  const toSavings = useTransferToSavingsMutation();
  const fromSavings = useTransferFromSavingsMutation();
  const toVesting = useTransferToVestingMutation();
  const withdrawVesting = useWithdrawVestingMutation();
  const convert = useConvertMutation();
  const claimInterest = useClaimInterestMutation();
  const delegate = useDelegateVestingSharesMutation();
  const transferEngine = useTransferEngineTokenMutation();

  const isPending =
    isSigning ||
    transfer.isPending ||
    transferPoint.isPending ||
    toSavings.isPending ||
    fromSavings.isPending ||
    toVesting.isPending ||
    withdrawVesting.isPending ||
    convert.isPending ||
    claimInterest.isPending ||
    delegate.isPending ||
    transferEngine.isPending;

  const sign = async ({ to, amount, memo, asset: overrideAsset }: SignTransferPayload) => {
    const effectiveAsset = overrideAsset ?? asset;

    // Only encrypt for flows that actually carry a memo on-chain.
    // Convert/power-up/power-down/delegate don't, so skip the
    // (interactive) encryption step there — otherwise users would be
    // prompted for a memo key for nothing.
    const memoSupported =
      mode === "transfer-saving" ||
      mode === "withdraw-saving" ||
      mode === "claim-interest" ||
      mode === "transfer";

    let processedMemo = memo;
    if (memoSupported && memo.startsWith("#") && to && activeUser) {
      const loginType = getLoginType(activeUser.username);
      // Loaded on demand: it carries the AES code (#1434).
      const { encryptMemo } = await import("@/utils/memo-crypto");
      processedMemo = await encryptMemo(
        loginType,
        activeUser.username,
        to,
        memo.slice(1)
      );
    }

    const fullAmount = `${(+amount).toFixed(3)} ${effectiveAsset}`;
    const requestId = Date.now() >>> 0;

    try {
      switch (mode) {
        case "transfer":
          if (effectiveAsset === "POINT") {
            await transferPoint.mutateAsync({ to, amount: fullAmount, memo: processedMemo });
          } else if (effectiveAsset !== "HIVE" && effectiveAsset !== "HBD") {
            // Hive Engine token
            await transferEngine.mutateAsync({ to, quantity: amount, symbol: effectiveAsset, memo: processedMemo });
          } else {
            await transfer.mutateAsync({ to, amount: fullAmount, memo: processedMemo });
          }
          break;

        case "transfer-saving":
          await toSavings.mutateAsync({ to, amount: fullAmount, memo: processedMemo });
          break;

        case "withdraw-saving":
          await fromSavings.mutateAsync({ to, amount: fullAmount, memo: processedMemo, requestId });
          break;

        case "convert":
          await convert.mutateAsync({
            amount: fullAmount,
            requestId,
            collateralized: effectiveAsset === "HIVE",
          });
          break;

        case "claim-interest":
          await claimInterest.mutateAsync({ to, amount: fullAmount, memo: processedMemo, requestId });
          break;

        case "power-up":
          await toVesting.mutateAsync({ to, amount: fullAmount });
          break;

        case "power-down": {
          const vests = await vestsToSign(queryClient, Number(amount));
          await withdrawVesting.mutateAsync({ vestingShares: vests });
          break;
        }

        case "delegate": {
          const vests = await vestsToSign(queryClient, Number(amount));
          await delegate.mutateAsync({ delegatee: to, vestingShares: vests });
          break;
        }
      }
    } catch (e) {
      reportRcRejection(e, "transfer", activeUser?.username);
      throw e;
    }

    // Invalidate wallet caches after successful transaction
    invalidateWalletQueries(queryClient, activeUser?.username);
  };

  return {
    isPending,
    mutateAsync: async (payload: SignTransferPayload) => {
      setIsSigning(true);
      try {
        await sign(payload);
      } finally {
        setIsSigning(false);
      }
    }
  };
}
