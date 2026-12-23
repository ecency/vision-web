"use client";

import { Suspense } from "react";
import { useHydrated } from "@/api/queries/useHydrated";
import { ProfileWalletSummary } from "./profile-wallet-summary";

function WalletSummarySkeleton() {
  return (
    <div className="bg-white rounded-xl p-3 mb-4 flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div className="w-[60px] rounded-lg animate-pulse h-[20px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
        <div className="w-[120px] rounded-lg animate-pulse h-[28px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
      </div>
      <div className="flex w-full gap-0.5">
        <div className="w-[40%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
        <div className="w-[30%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
        <div className="w-[30%] rounded-lg animate-pulse h-[36px] bg-blue-dark-sky-040 dark:bg-blue-dark-grey" />
      </div>
    </div>
  );
}

export function ProfileWalletSummaryWrapper() {
  // The server has no balances. The browser can have them, and the reader's own choice of what to show,
  // before React gets here, so the first pass renders what the server sent.
  if (!useHydrated()) {
    return <WalletSummarySkeleton />;
  }
  return (
    <Suspense fallback={<WalletSummarySkeleton />}>
      <ProfileWalletSummary />
    </Suspense>
  );
}
