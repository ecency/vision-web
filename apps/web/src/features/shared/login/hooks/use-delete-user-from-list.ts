import { endNotifications } from "@/api/notifications-settings";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { User } from "@/entities";
import { ensureValidTokenWithin } from "@/utils";
import { useCallback } from "react";
import { useGlobalStore } from "@/core/global-store";

export function useDeleteUserFromList(user: User) {
  const { activeUser } = useActiveAccount();
  const setActiveUser = useGlobalStore((state) => state.setActiveUser);
  const deleteUser = useGlobalStore((state) => state.deleteUser);

  return useCallback(async () => {
    // logout if active user, which ends the browser's push token
    if (activeUser && user.username === activeUser.username) {
      deleteUser(user.username);
      setActiveUser(null);
      return;
    }

    // The access token goes with the account.
    const code = await ensureValidTokenWithin(user.username, 3000);
    deleteUser(user.username);
    try {
      await endNotifications(user.username, code);
    } catch (e) {
      console.warn("Unable to end the notifications of a removed account", e);
    }
  }, [user, activeUser]);
}
