import { error, ProfileLink, success, UserAvatar } from "@/features/shared";
import { Button } from "@ui/button";
import { UilTrash } from "@tooni/iconscout-unicons-react";
import React, { useCallback, useMemo } from "react";
import { Favorite } from "@/entities";
import { useQuery } from "@tanstack/react-query";
import { getAccountFullQueryOptions, useAccountFavoriteDelete } from "@ecency/sdk";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { getAccessToken } from "@/utils";
import i18next from "i18next";

interface Props {
  item: Favorite;
  onHide: () => void;
  i: number;
}

export function FavoriteItem({ item, onHide, i }: Props) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const accessToken = useMemo(
    () => (username ? getAccessToken(username) : undefined),
    [username]
  );

  const { data: account } = useQuery(getAccountFullQueryOptions(item.account));
  const { mutate: removeFromFavourites, isPending: isDeletePending } =
    useAccountFavoriteDelete(
      username,
      accessToken,
      () => success(i18next.t("favorite-btn.deleted")),
      () => error(i18next.t("g.server-error"))
    );

  const remove = useCallback(
    (e: React.MouseEvent, item: Favorite) => {
      e.stopPropagation();
      e.preventDefault();
      removeFromFavourites(item.account);
    },
    [removeFromFavourites]
  );

  return (
    <div className="animate-fade-in-up" style={{ animationDelay: `${Math.min(i, 5) * 50}ms` }}>
      <ProfileLink key={item._id} username={item.account} afterClick={onHide}>
        <div className="bg-white rounded-lg border border-[--border-color] p-2 md:p-4 flex items-center justify-between gap-2 md:gap-4">
          <div className="flex items-center gap-2">
            <UserAvatar username={item.account} size="medium" />
            <div className="flex flex-col">
              <span className="font-bold notranslate">
                {account?.profile?.name ?? item.account}
              </span>
              <span className="text-sm text-gray-600 dark:text-gray-400 notranslate">
                {item.account}
              </span>
            </div>
          </div>
          <Button
            icon={<UilTrash />}
            appearance="gray-link"
            size="sm"
            isLoading={isDeletePending}
            onClick={(e: React.MouseEvent<Element, MouseEvent>) => remove(e, item)}
            aria-label={i18next.t("favorite-btn.delete", { defaultValue: "Remove favorite" })}
          />
        </div>
      </ProfileLink>
    </div>
  );
}
