import { User } from "@/entities";
import { ensureValidToken, getRefreshToken } from "@/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { error } from "../../feedback";
import { useGlobalStore } from "@/core/global-store";
import { useRouter } from "next/navigation";

export function useUserSelect(user: User) {
  const deleteUser = useGlobalStore((state) => state.deleteUser);
  const setActiveUser = useGlobalStore((state) => state.setActiveUser);
  const setLogin = useGlobalStore((state) => state.setLogin);
  const queryClient = useQueryClient();
  const router = useRouter();

  return useMutation({
    mutationKey: ["user-select", user.username],
    mutationFn: async () => {
      try {
        // Check if user still has valid token
        let token = getRefreshToken(user.username);
        if (!token) {
          deleteUser(user.username);
          throw new Error(`${i18next.t("login.error-user-not-found-cache")}`);
        }

        // Ensure access token is valid before switching — refreshes if expired
        await ensureValidToken(user.username);

        // Switch active user - this triggers re-render of components using activeUser.
        // PushNotificationsProvider registers this device for it when needed.
        setActiveUser(user.username);
      } catch (e) {
        console.error(e);
        throw new Error(i18next.t("g.server-error"));
      }
    },
    onSuccess: () => {
      // Close the login dialog
      setLogin(false);

      // Invalidate all queries to refetch data for the new account
      // This will cause all active queries to refetch with the new user context
      queryClient.invalidateQueries();

      // Refresh the router to update server components
      router.refresh();
    },
    onError: (e) => error(e.message)
  });
}
