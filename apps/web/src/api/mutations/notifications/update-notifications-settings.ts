"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { NotifyTypes } from "@/enums";
import { error } from "@/features/shared";
import { formatError } from "@/api/format-error";
import {
  getNotificationsDeviceToken,
  notificationsRemovalOf,
  rememberNotificationsDevice
} from "@/api/notifications-settings";
import { saveNotificationSetting, QueryKeys } from "@ecency/sdk";
import { getAccessToken } from "@/utils";

export function useUpdateNotificationsSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["notifications", "update-settings"],
    // One at a time: each save replaces the whole record.
    scope: { id: "notifications-settings" },
    // The account is named by the caller: a save that waits for another may run
    // after a switch to a different one.
    mutationFn: async ({
      username,
      notifyTypes,
      isEnabled
    }: {
      username: string | undefined;
      notifyTypes: NotifyTypes[];
      isEnabled: boolean;
    }) => {
      if (!username) {
        return undefined;
      }

      const deviceToken = getNotificationsDeviceToken(username);
      const removal = notificationsRemovalOf(username);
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

      rememberNotificationsDevice(username, deviceToken, removal);
      return { ...settings, deviceToken };
    },
    onError: (e) => error(...formatError(e)),
    onSuccess: (settings, { username }) => {
      if (!settings || !username) {
        return;
      }

      queryClient.setQueryData(
        QueryKeys.notifications.settings(username),
        settings
      );
    }
  });
}
