import { useUpdateNotificationsSettings } from "@/api/mutations";
import { getWebNotificationsSettingsQueryOptions } from "@/api/notifications-settings";
import { useMarkNotificationsMutation, useSetLastReadMutation } from "@/api/sdk-mutations";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { NotificationFilter, NotifyTypes } from "@/enums";
import { FormControl, Tooltip } from "@/features/ui";
import {
  getNotificationsInfiniteQueryOptions,
  getNotificationsUnreadCountQueryOptions
} from "@ecency/sdk";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Dropdown,
  DropdownItem,
  DropdownItemHeader,
  DropdownMenu,
  DropdownToggle
} from "@ui/dropdown";
import { checkSvg, settingsSvg, syncSvg } from "@ui/svg";
import { classNameObject } from "@ui/util";
import i18next from "i18next";
import { useState } from "react";
import { useDebounce } from "react-use";
import { getAccessToken } from "@/utils";

interface Props {
  filter?: NotificationFilter;
}

export function NotificationsActions({ filter }: Props) {
  const { activeUser } = useActiveAccount();

  // Switches the user flipped that are not saved yet, with their account. Each flip
  // is a new object, so a save clears only the flips it was made from.
  const [changes, setChanges] = useState<{ username?: string; types: Record<number, { isEnabled: boolean }> }>({
    types: {}
  });

  const { data: notificationSettings } = useQuery(
    getWebNotificationsSettingsQueryOptions(activeUser?.username)
  );
  const {
    data: unread,
    refetch: refetchUnread,
    isLoading: isUnreadLoading
  } = useQuery(
    getNotificationsUnreadCountQueryOptions(
      activeUser?.username,
      getAccessToken(activeUser?.username ?? "")
    )
  );
  const { refetch: refetchData, isLoading: isDataLoading } = useInfiniteQuery(
    getNotificationsInfiniteQueryOptions(
      activeUser?.username,
      getAccessToken(activeUser?.username ?? ""),
      filter
    )
  );

  const markNotifications = useMarkNotificationsMutation();
  const setLastRead = useSetLastReadMutation();
  const updateSettings = useUpdateNotificationsSettings();

  const savedTypes = (notificationSettings?.notify_types ?? []) as NotifyTypes[];
  const changedTypes = changes.username === activeUser?.username ? changes.types : {};
  const isTypeEnabled = (type: NotifyTypes) =>
    changedTypes[type as number]?.isEnabled ?? savedTypes.includes(type);

  const setTypeEnabled = (type: NotifyTypes, isEnabled: boolean) =>
    setChanges({
      username: activeUser?.username,
      types: { ...changedTypes, [type]: { isEnabled } }
    });

  useDebounce(
    () => {
      const changed = Object.keys(changedTypes).map(Number) as NotifyTypes[];
      if (!notificationSettings || changed.length === 0) {
        return;
      }

      // The saved list with only the user's changes applied to it
      const notifyTypes = [
        ...savedTypes.filter((type) => !changed.includes(type)),
        ...changed.filter(isTypeEnabled)
      ];
      updateSettings
        .mutateAsync({ username: changes.username, notifyTypes, isEnabled: notifyTypes.length > 0 })
        .catch(() => {}) // the mutation shows the error, the switches go back
        .finally(() =>
          setChanges((now) => ({
            ...now,
            // Keep what was flipped again while this was being saved
            types:
              now.username === changes.username
                ? Object.fromEntries(
                    Object.entries(now.types).filter(([type, flip]) => changes.types[+type] !== flip)
                  )
                : now.types
          }))
        );
    },
    500,
    [changes]
  );

  const getNotificationSettingsItem = (title: string, type: NotifyTypes) => (
    <div onClick={(e) => e.stopPropagation()}>
      <FormControl
        label={i18next.t(title)}
        type="checkbox"
        isToggle={true}
        disabled={!notificationSettings}
        checked={isTypeEnabled(type)}
        onChange={() => setTypeEnabled(type, !isTypeEnabled(type))}
      />
    </div>
  );

  const markAsRead = () => {
    markNotifications.mutateAsync({ id: undefined });
    setLastRead.mutate({});
  };

  const refresh = () => {
    refetchUnread();
    refetchData();
  };

  // Disabled here means CSS `pointer-events: none`, which stops mouse clicks but
  // not keyboard activation, so the handlers below also guard on these.
  const markDisabled = markNotifications.isPending || unread === 0;
  const refreshDisabled = isDataLoading || isUnreadLoading;

  return (
    <div className="list-actions [&_svg]:size-5">
      <Tooltip content={i18next.t("notifications.mark-all-read")}>
        <span
          className={classNameObject({
            "list-action": true,
            disabled: markDisabled
          })}
          role="button"
          tabIndex={markDisabled ? -1 : 0}
          aria-disabled={markDisabled}
          aria-label={i18next.t("notifications.mark-all-read")}
          onClick={() => {
            if (markDisabled) {
              return;
            }
            markAsRead();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (markDisabled) {
                return;
              }
              markAsRead();
            }
          }}
        >
          {checkSvg}
        </span>
      </Tooltip>
      <Tooltip content={i18next.t("notifications.refresh")}>
        <span
          className={classNameObject({
            "list-action": true,
            disabled: refreshDisabled
          })}
          role="button"
          tabIndex={refreshDisabled ? -1 : 0}
          aria-disabled={refreshDisabled}
          aria-label={i18next.t("notifications.refresh")}
          onClick={() => {
            if (refreshDisabled) {
              return;
            }
            refresh();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (refreshDisabled) {
                return;
              }
              refresh();
            }
          }}
        >
          {syncSvg}
        </span>
      </Tooltip>

      <Dropdown>
        <DropdownToggle>
          <span
            className={classNameObject({
              "list-action": true,
              disabled: updateSettings.isPending
            })}
          >
            {settingsSvg}
          </span>
        </DropdownToggle>
        <DropdownMenu align="right">
          <DropdownItemHeader>{i18next.t(`notifications.settings`)}</DropdownItemHeader>
          <DropdownItem>
            {getNotificationSettingsItem(i18next.t(`notifications.type-rvotes`), NotifyTypes.VOTE)}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-replies`),
              NotifyTypes.COMMENT
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-mentions`),
              NotifyTypes.MENTION
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-nfavorites`),
              NotifyTypes.FAVORITES
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-nbookmarks`),
              NotifyTypes.BOOKMARKS
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(i18next.t(`notifications.type-tags`), NotifyTypes.TAGS)}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-reblogs`),
              NotifyTypes.RE_BLOG
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-follows`),
              NotifyTypes.FOLLOW
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-transfers`),
              NotifyTypes.TRANSFERS
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-delegations`),
              NotifyTypes.DELEGATIONS
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-payouts`),
              NotifyTypes.PAYOUTS
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-account_updates`),
              NotifyTypes.ACCOUNT_UPDATE
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-weekly_earnings`),
              NotifyTypes.WEEKLY_EARNINGS
            )}
          </DropdownItem>
          <DropdownItem>
            {getNotificationSettingsItem(
              i18next.t(`notifications.type-scheduled-published`),
              NotifyTypes.SCHEDULED_PUBLISHED
            )}
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>
    </div>
  );
}
