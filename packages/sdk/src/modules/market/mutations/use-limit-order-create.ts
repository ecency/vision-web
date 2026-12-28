import { invalidateAfterBroadcast, useBroadcastMutation, QueryKeys } from "@/modules/core";
import type { BroadcastMode } from "@/modules/core";
import { buildLimitOrderCreateOp } from "@/modules/operations/builders";
import type { AuthContextV2 } from "@/modules/core/types";

export interface LimitOrderCreatePayload {
  amountToSell: string;
  minToReceive: string;
  fillOrKill: boolean;
  expiration: string;
  orderId: number;
}

export function useLimitOrderCreate(
  username: string | undefined,
  auth?: AuthContextV2,
  broadcastMode?: BroadcastMode
) {
  return useBroadcastMutation<LimitOrderCreatePayload>(
    ["market", "limit-order-create"],
    username,
    (payload) => [
      buildLimitOrderCreateOp(
        username!,
        payload.amountToSell,
        payload.minToReceive,
        payload.fillOrKill,
        payload.expiration,
        payload.orderId
      )
    ],
    async () => {
      await invalidateAfterBroadcast(auth?.adapter, broadcastMode, [
        QueryKeys.accounts.full(username),
        QueryKeys.wallet.openOrders(username!),
        ["ecency-wallets", "asset-info", username],
        ["wallet", "portfolio", "v2", username]
      ]);
    },
    auth,
    'active',
    { broadcastMode }
  );
}
