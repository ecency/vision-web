"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { NotifyTypes } from "@/enums";
import { error } from "@/features/shared";
import { formatError } from "@/api/format-error";
import { getNotificationsDeviceToken, rememberNotificationsDevice } from "@/api/notifications-settings";
import { saveNotificationSetting, QueryKeys } from "@ecency/sdk";
import { getAccessToken } from "@/utils";

export function useUpdateNotificationsSettings() {
  const { activeUser } = useActiveAccount();
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["notifications", "update-settings"],
    // One at a time: each save replaces the whole record.
    scope: { id: "notifications-settings" },
    mutationFn: async ({
      notifyTypes,
      isEnabled
    }: {
      notifyTypes: NotifyTypes[];
      isEnabled: boolean;
    }) => {
      const username = activeUser?.username;
      if (!username) {
        return undefined;
      }

      const deviceToken = getNotificationsDeviceToken(username);
      const settings = await saveNotificationSetting(
        getAccessToken(username),
        username,
        "web",
        Number(isEnabled),
        notifyTypes as number[],
        deviceToken
      );
      if (!settings) {
        return undefined;
      }

      rememberNotificationsDevice(username, deviceToken);
      return { ...settings, deviceToken };
    },
    onError: (e) => error(...formatError(e)),
    onSuccess: (settings) => {
      if (!settings || !activeUser?.username) {
        return;
      }

      queryClient.setQueryData(
        QueryKeys.notifications.settings(activeUser.username),
        settings
      );
    }
  });
}
