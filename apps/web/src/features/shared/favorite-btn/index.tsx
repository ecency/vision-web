import { useActiveAccount } from "@/core/hooks/use-active-account";
import { error, LoginRequired, success } from "@/features/shared";
import {
  getFavoritesQueryOptions,
  useAccountFavoriteAdd,
  useAccountFavoriteDelete
} from "@ecency/sdk";
import { useQuery } from "@tanstack/react-query";
import { UilHeart } from "@tooni/iconscout-unicons-react";
import { NotificationBadgeIcon } from "../notification-badge-icon";
import { Button } from "@ui/button";
import { Tooltip } from "@ui/tooltip";
import i18next from "i18next";
import { useMemo } from "react";
import { getAccessToken } from "@/utils";

interface Props {
  targetUsername: string;
}

export function FavoriteBtn({ targetUsername }: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const accessToken = useMemo(
    () => (username ? getAccessToken(username) : undefined),
    [username]
  );

  const { data, isPending } = useQuery(
    getFavoritesQueryOptions(username, accessToken)
  );

  const { mutate: add, isPending: isAddPending } = useAccountFavoriteAdd(
    username,
    accessToken,
    () => success(i18next.t("favorite-btn.added")),
    () => error(i18next.t("g.server-error"))
  );
  const { mutate: deleteFrom, isPending: isDeletePending } = useAccountFavoriteDelete(
    username,
    accessToken,
    () => success(i18next.t("favorite-btn.deleted")),
    () => error(i18next.t("g.server-error"))
  );

  const favorited = useMemo(
    () => data?.some((item) => item.account === targetUsername),
    [data, targetUsername]
  );

  const inProgress = useMemo(
    () => isAddPending || isDeletePending || isPending,
    [isAddPending, isDeletePending, isPending]
  );
  const canMutate = !!accessToken;

  const favoriteIcon = (
    <NotificationBadgeIcon>
      <UilHeart className="size-6" />
    </NotificationBadgeIcon>
  );

  return (
    <>
      {!activeUser && (
        <LoginRequired promptOnAnon>
          <span className="favorite-btn">
            <Tooltip content={i18next.t("favorite-btn.add")}>
              <Button
                size="sm"
                icon={favoriteIcon}
                aria-label={i18next.t("favorite-btn.add")}
              />
            </Tooltip>
          </span>
        </LoginRequired>
      )}
      {activeUser && !accessToken && (
        <Tooltip content={i18next.t("favorite-btn.add")}>
          <Button
            appearance="primary"
            size="sm"
            noPadding={true}
            className="w-8"
            disabled={true}
            icon={favoriteIcon}
            aria-label={i18next.t("favorite-btn.add")}
          />
        </Tooltip>
      )}
      {activeUser && accessToken && (
        <Tooltip content={i18next.t(favorited ? "favorite-btn.delete" : "favorite-btn.add")}>
          <Button
            appearance={favorited ? "pressed" : "primary"}
            size="sm"
            noPadding={true}
            className="w-8"
            isLoading={inProgress}
            onClick={() => (favorited ? deleteFrom(targetUsername) : add(targetUsername))}
            icon={favoriteIcon}
            aria-label={i18next.t(favorited ? "favorite-btn.delete" : "favorite-btn.add")}
            aria-pressed={favorited}
          />
        </Tooltip>
      )}
    </>
  );
}
