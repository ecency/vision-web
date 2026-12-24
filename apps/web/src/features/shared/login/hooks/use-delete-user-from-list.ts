import { endNotifications } from "@/api/notifications-settings";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { User } from "@/entities";
import { useCallback } from "react";
import { useGlobalStore } from "@/core/global-store";

export function useDeleteUserFromList(user: User) {
  const { activeUser } = useActiveAccount();
  const setActiveUser = useGlobalStore((state) => state.setActiveUser);
  const deleteUser = useGlobalStore((state) => state.deleteUser);

  return useCallback(() => {
    deleteUser(user.username);

    // logout if active user, which ends this browser's push token for all accounts
    if (activeUser && user.username === activeUser.username) {
      setActiveUser(null);
      return;
    }

    endNotifications(user).catch((e) =>
      console.warn("Unable to end the notifications of a removed account", e)
    );
  }, [user, activeUser]);
}
