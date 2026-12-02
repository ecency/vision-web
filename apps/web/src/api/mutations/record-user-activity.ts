"use client";

import { usrActivity } from "@ecency/sdk";
import { EcencyConfigManager } from "@/config";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { getAccessToken } from "@/utils";

export function useRecordUserActivity() {
  const { activeUser } = useActiveAccount();

  return EcencyConfigManager.useConditionalMutation(
    ({ visionFeatures }) => visionFeatures.userActivityTracking.enabled,
    {
      mutationKey: ["recordUserActivity", activeUser?.username],
      // `username` names the account to record for. Login passes it: its
      // callback was created before the new account became active, so
      // `activeUser` there is still the previous account, or none.
      mutationFn: async ({
        ty,
        bl = "",
        tx = "",
        username
      }: {
        ty: number;
        bl?: string | number;
        tx?: string | number;
        username?: string;
      }) => {
        const account = username ?? activeUser?.username;
        if (!account) {
          return;
        }

        await usrActivity(getAccessToken(account), ty, bl, tx);
      }
    }
  );
}
