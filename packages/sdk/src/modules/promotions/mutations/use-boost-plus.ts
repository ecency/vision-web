import { invalidateAfterBroadcast, useBroadcastMutation, QueryKeys } from "@/modules/core";
import type { BroadcastMode } from "@/modules/core";
import { buildBoostPlusOp } from "@/modules/operations/builders";
import type { AuthContextV2 } from "@/modules/core/types";

export interface BoostPlusPayload {
  account: string;
  duration: number;
}

export function useBoostPlus(
  username: string | undefined,
  auth?: AuthContextV2,
  broadcastMode?: BroadcastMode
) {
  return useBroadcastMutation<BoostPlusPayload>(
    ["promotions", "boost-plus"],
    username,
    ({ account, duration }) => [
      buildBoostPlusOp(username!, account, duration)
    ],
    async (_data, { account }) => {
      await invalidateAfterBroadcast(auth?.adapter, broadcastMode, [
        QueryKeys.accounts.full(username),
        QueryKeys.promotions.boostPlusAccounts(account),
      ]);
    },
    auth,
    'active',
    { broadcastMode }
  );
}
