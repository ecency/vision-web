"use client";

import { getWebNotificationsSettingsQueryOptions } from "@/api/notifications-settings";
import { NotificationsWebSocket } from "@/api/notifications-ws-api";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useGlobalStore } from "@/core/global-store";
import { NotifyTypes } from "@/enums";
import {
  getNotificationsInfiniteQueryOptions,
  getNotificationsUnreadCountQueryOptions
} from "@ecency/sdk";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { usePrevious } from "react-use";
import { getAccessToken } from "@/utils";

export function NotificationHandler() {
  const nws = useRef(new NotificationsWebSocket());

  const { activeUser } = useActiveAccount();
  const uiNotifications = useGlobalStore((state) => state.uiNotifications);
  const toggleUIProp = useGlobalStore((state) => state.toggleUiProp);
  const fbSupport = useGlobalStore((state) => state.fbSupport);

  const previousActiveUser = usePrevious(activeUser);
  const accessToken = getAccessToken(activeUser?.username ?? "");

  const { refetch: refetchUnreadCount } = useQuery(
    getNotificationsUnreadCountQueryOptions(activeUser?.username, accessToken)
  );
  const { refetch: refetchNotifications } = useInfiniteQuery(
    getNotificationsInfiniteQueryOptions(activeUser?.username, accessToken)
  );
  const notificationsSettingsQuery = useQuery(
    getWebNotificationsSettingsQueryOptions(activeUser?.username)
  );

  const refetchAllRef = useRef(() => {});
  refetchAllRef.current = () => {
    notificationsSettingsQuery.refetch();
    refetchUnreadCount();
    refetchNotifications();
  };

  useEffect(() => {
    nws.current
      .withActiveUser(activeUser)
      .withCallbackOnMessage(() => refetchAllRef.current())
      .withToggleUi(toggleUIProp)
      .setHasUiNotifications(uiNotifications)
      .setHasNotifications(Boolean(notificationsSettingsQuery.data?.allows_notify));
  }, [activeUser, notificationsSettingsQuery.data, toggleUIProp, uiNotifications]);

  useEffect(() => {
    nws.current.setEnabledNotificationsTypes(
      (notificationsSettingsQuery.data?.notify_types as NotifyTypes[]) || []
    );
  }, [notificationsSettingsQuery.data]);

  useEffect(() => {
    if (fbSupport === "denied" && activeUser) {
      nws.current.disconnect();
      nws.current.withActiveUser(activeUser).connect();
    }

    if (!previousActiveUser && activeUser && activeUser.username) {
      nws.current.disconnect();
      if (fbSupport === "denied") {
        nws.current.withActiveUser(activeUser).connect();
      }
    }

    if (activeUser?.username !== previousActiveUser?.username) {
      nws.current.disconnect();
      if (fbSupport === "denied") {
        nws.current.withActiveUser(activeUser).connect();
      }
    }
  }, [activeUser, fbSupport, previousActiveUser]);

  return <></>;
}
