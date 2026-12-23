"use client";

import { deleteFcmToken, getFcmToken, initFirebase, listenFCM } from "@/api/firebase";
import { useUpdateNotificationsSettings } from "@/api/mutations";
import {
  getWebNotificationsSettingsQueryOptions,
  forgetStoredPushToken,
  isPushTokenDue,
  PUSH_TOKEN_KEY as TOKEN_KEY,
  whenNotificationsEnded
} from "@/api/notifications-settings";
import { NotificationsWebSocket } from "@/api/notifications-ws-api";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { useGlobalStore } from "@/core/global-store";
import { ALL_NOTIFY_TYPES, NotifyTypes } from "@/enums";
import { getAccessToken, playNotificationSound } from "@/utils";
import * as ls from "@/utils/local-storage";
import { getNotificationsUnreadCountQueryOptions } from "@ecency/sdk";
import { isSupported, MessagePayload } from "@firebase/messaging";
import { useQuery } from "@tanstack/react-query";
import { PropsWithChildren, useCallback, useEffect, useRef } from "react";

// The registration of the stored token the server has not confirmed: the
// account, the time and a mark of the attempt. The same account tries again
// after a day, as a refusal shows an error; another account at once.
const UNREGISTERED_KEY = "fb-notifications-unregistered";
const REGISTRATION_RETRY_MS = 24 * 3_600_000;
const TOKEN_DELETION_WAIT_MS = 5000;

/**
 * Ends this device's push token. The service worker shows what is sent to it
 * whether or not anyone is signed in, so it goes with the account. The stored
 * key stays until the token is really gone: the next visit tries again.
 */
async function forgetPushToken() {
  const stored = ls.get(TOKEN_KEY);
  if (!stored) return;

  try {
    // Without the permission there is no token, and asking Firebase to delete
    // one would only register its service worker.
    if ("Notification" in window && Notification.permission === "granted" && (await isSupported())) {
      initFirebase();
      await deleteFcmToken();
    }
    if (ls.get(TOKEN_KEY) === stored) forgetStoredPushToken();
  } catch (e) {
    console.warn("Unable to delete the push token", e);
  }
}

export function PushNotificationsProvider({ children }: PropsWithChildren) {
  const { activeUser } = useActiveAccount();
  const wsRef = useRef(new NotificationsWebSocket());
  // Always-current active user, read inside init()'s async continuation to
  // detect a logout/switch that happened while its awaits were in flight.
  const activeUserRef = useRef(activeUser);
  activeUserRef.current = activeUser;
  // Every deletion of this device's push token that was started, most of them at a logout.
  const tokenDeletionRef = useRef<Promise<unknown>>(undefined);
  const setFbSupport = useGlobalStore((state) => state.setFbSupport);
  const toggleUiProp = useGlobalStore((state) => state.toggleUiProp);
  const uiNotifications = useGlobalStore((state) => state.uiNotifications);

  const notificationsSettingsQuery = useQuery(
    getWebNotificationsSettingsQueryOptions(activeUser?.username)
  );
  // Latest settings snapshot for the FCM callback, which is registered once
  // inside init() and would otherwise read a stale closure (ignoring later type
  // toggles or the global allows_notify switch).
  const notificationSettingsRef = useRef(notificationsSettingsQuery.data);
  notificationSettingsRef.current = notificationsSettingsQuery.data;

  const notificationUnreadCountQuery = useQuery(
    getNotificationsUnreadCountQueryOptions(
      activeUser?.username,
      getAccessToken(activeUser?.username ?? "")
    )
  );
  const updateNotificationsSettings = useUpdateNotificationsSettings();

  const init = useCallback(
    async (username: string) => {
      const isStale = () => activeUserRef.current?.username !== username;
      // An account was removed here and its messages could not be ended.
      const isReplaced = isPushTokenDue();
      if (isReplaced) {
        tokenDeletionRef.current = Promise.all([tokenDeletionRef.current, forgetPushToken()]);
      }
      // While the old token is still being deleted, Firebase may hand it out
      // again: use the websocket then, and Firebase from the next visit on.
      const isDeletionPending = await Promise.race([
        Promise.resolve(tokenDeletionRef.current).then(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), TOKEN_DELETION_WAIT_MS))
      ]);
      let isFbMessagingSupported = !isDeletionPending && (await isSupported());
      initFirebase(isFbMessagingSupported);
      let token = username + "-web";
      let oldToken = ls.get(TOKEN_KEY);

      let permission = "default";
      if ("Notification" in window) {
        permission = Notification.permission;

        if (
          permission === "default" &&
          typeof Notification.requestPermission === "function"
        ) {
          permission = await Notification.requestPermission();
        }
      }

      // Try FCM only if supported and granted
      if (isFbMessagingSupported && permission === "granted") {
        try {
          token = await getFcmToken();
        } catch (e) {
          isFbMessagingSupported = false;
          oldToken = null;
        }
      }

      await whenNotificationsEnded(username);
      let settingsData: typeof notificationsSettingsQuery.data | undefined;
      let isSettingsKnown = false;
      try {
        const result = await notificationsSettingsQuery.refetch();
        settingsData = result.data;
        // A failed read says nothing about the account's choice, so nothing is
        // registered from it. The next visit registers instead.
        isSettingsKnown = !result.isError;
      } catch (e) {
        ls.remove("notifications");
      }

      // Logged out or switched during the awaits: do not register this device
      // for the account that was left.
      if (isStale()) return;

      const failed: string | null = ls.get(UNREGISTERED_KEY);
      const [failedFor, failedAt] = failed?.split(" ") ?? [];
      const isRecentlyFailed =
        failedFor === username && Date.now() - Number(failedAt) < REGISTRATION_RETRY_MS;
      const isRetryDue = !!failed && !isRecentlyFailed;
      const deviceToken = settingsData?.deviceToken;
      // The account never chose anything: everything is on.
      const isMissingSettings = deviceToken === null;
      // Read from another record: this account has none for this token yet.
      const isUnregistered =
        deviceToken !== undefined && deviceToken !== token && !isRecentlyFailed;
      const isRegistrationDue =
        (isMissingSettings && !isRecentlyFailed) ||
        (permission === "granted" && (oldToken !== token || isRetryDue || isUnregistered));

      if (isSettingsKnown && isRegistrationDue) {
        // Only a push token: without one the account's page record is used, and
        // the token of an earlier visit still names this device.
        if (token !== username + "-web") ls.set(TOKEN_KEY, token);
        const attempt = `${username} ${Date.now()} ${Math.random()}`;
        ls.set(UNREGISTERED_KEY, attempt);
        try {
          settingsData = await updateNotificationsSettings.mutateAsync({
            username,
            notifyTypes: isMissingSettings
              ? [...ALL_NOTIFY_TYPES]
              : (settingsData?.notify_types ?? []),
            isEnabled: isMissingSettings ? true : Boolean(settingsData?.allows_notify)
          });
        } catch (e) {
          // The token that worked is gone: the next visit tries again, not the next day.
          if (isReplaced && !isPushTokenDue() && ls.get(UNREGISTERED_KEY) === attempt) {
            ls.remove(UNREGISTERED_KEY);
          }
          throw e;
        }
        if (ls.get(UNREGISTERED_KEY) === attempt) ls.remove(UNREGISTERED_KEY);
      }

      // If the user logged out or switched accounts during the awaits above,
      // bail instead of wiring up notifications for a stale user. The logout/
      // switch effect has already disconnected; resuming here would otherwise
      // re-set the stale user and reconnect as them.
      const currentUser = activeUserRef.current;
      if (!currentUser || currentUser.username !== username) {
        return;
      }

      if (isFbMessagingSupported && permission === "granted") {
        listenFCM((payload: MessagePayload, isShown: boolean) => {
          const settings = notificationSettingsRef.current;
          const notifyType = wsRef.current.getNotificationType(payload.data?.type ?? "");
          const typeAllowed =
            typeof notifyType === "number" &&
            settings?.notify_types &&
            settings.notify_types.length > 0
              ? settings.notify_types.includes(notifyType)
              : true;
          // Mirror the websocket gating: respect the global switch and the
          // latest per-type set (empty/unset → allow all).
          if (isShown && Boolean(settings?.allows_notify) && typeAllowed) {
            playNotificationSound();
          }
          notificationUnreadCountQuery.refetch();
        });
      } else {
        await wsRef.current
          .withActiveUser(currentUser)
          .setEnabledNotificationsTypes(settingsData?.notify_types ?? [])
          .setHasNotifications(Boolean(settingsData?.allows_notify))
          .withCallbackOnMessage(() => notificationUnreadCountQuery.refetch())
          .connect();
      }
      setFbSupport(isFbMessagingSupported ? "granted" : "denied");
    },
    [
      activeUser,
      notificationUnreadCountQuery,
      notificationsSettingsQuery,
      setFbSupport,
      updateNotificationsSettings
    ]
  );

  // Keep the latest `init` in a ref so the connection lifecycle effect below
  // does NOT depend on `init`'s identity. `init` is recreated on every
  // react-query refetch (its deps include the query result objects), so if the
  // effect depended on it, the 60s unread-count poll — and even the socket's
  // own on-message refetch — would re-run the effect, fire its cleanup, and
  // tear the socket down with no reconnect for the same user. Browsers without
  // FCM (e.g. Brave) rely on this socket staying alive, so this keeps it up.
  const initRef = useRef(init);
  initRef.current = init;

  useEffect(() => {
    const ws = wsRef.current;
    const username = activeUser?.username;

    // Runs only when the username actually changes (login / logout / switch).
    // The cleanup disconnects the previous user's socket before we connect the
    // next one, and on unmount.
    if (username) {
      initRef
        .current(username)
        .catch((e) => console.warn("Unable to set up notifications", e));
    } else {
      // Logged out: clear the active user so a pending reconnect timer can't
      // revive the socket, then close it.
      ws.withActiveUser(null).disconnect();
      tokenDeletionRef.current = Promise.all([tokenDeletionRef.current, forgetPushToken()]);
    }

    return () => {
      ws.disconnect();
    };
  }, [activeUser?.username]);

  // Keep the live socket's gating in sync when the user changes notification
  // settings WITHOUT reconnecting. The lifecycle effect above only runs on
  // username change, so without this a toggled type — or the global on/off —
  // wouldn't take effect until reload/account switch. onMessageReceive reads
  // these fields on each incoming message, so updating them in place is enough.
  useEffect(() => {
    wsRef.current
      .setEnabledNotificationsTypes(
        (notificationsSettingsQuery.data?.notify_types as NotifyTypes[]) ?? []
      )
      .setHasNotifications(Boolean(notificationsSettingsQuery.data?.allows_notify));
  }, [notificationsSettingsQuery.data]);

  // Keep the panel-toggle wiring and the live panel-open state on the socket
  // instance. This provider's instance owns the live socket on the websocket
  // path, so without this an OS notification's onclick would be a no-op — and a
  // stale open-state would close the panel instead of opening it.
  useEffect(() => {
    wsRef.current.withToggleUi(toggleUiProp).setHasUiNotifications(uiNotifications);
  }, [toggleUiProp, uiNotifications]);

  return children;
}
