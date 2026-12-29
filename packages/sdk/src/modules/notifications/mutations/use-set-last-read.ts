import { invalidateAfterBroadcast, useBroadcastMutation, QueryKeys } from "@/modules/core";
import type { BroadcastMode } from "@/modules/core";
import { buildSetLastReadOps } from "@/modules/operations/builders";
import type { AuthContextV2 } from "@/modules/core/types";

export interface SetLastReadPayload {
  date?: string;
}

export function useSetLastRead(
  username: string | undefined,
  auth?: AuthContextV2,
  broadcastMode?: BroadcastMode
) {
  return useBroadcastMutation<SetLastReadPayload>(
    ["notifications", "set-last-read"],
    username,
    ({ date }) => buildSetLastReadOps(username!, date),
    async () => {
      await invalidateAfterBroadcast(auth?.adapter, broadcastMode, [
        QueryKeys.notifications.unreadCount(username),
      ]);
    },
    auth,
    'posting',
    { broadcastMode: broadcastMode ?? 'async' }
  );
}
