import { invalidateAfterBroadcast, useBroadcastMutation, QueryKeys } from "@/modules/core";
import type { BroadcastMode } from "@/modules/core";
import { buildWitnessProxyOp } from "@/modules/operations/builders";
import type { AuthContextV2 } from "@/modules/core/types";

export interface WitnessProxyPayload {
  proxy: string;
}

export function useWitnessProxy(
  username: string | undefined,
  auth?: AuthContextV2,
  broadcastMode?: BroadcastMode
) {
  return useBroadcastMutation<WitnessProxyPayload>(
    ["witnesses", "proxy"],
    username,
    ({ proxy }) => [
      buildWitnessProxyOp(username!, proxy)
    ],
    async () => {
      await invalidateAfterBroadcast(auth?.adapter, broadcastMode, [
        QueryKeys.accounts.full(username),
        QueryKeys.witnesses.proxy(),
      ]);
    },
    auth,
    'active',
    { broadcastMode }
  );
}
