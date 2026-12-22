import { useHsLoginRefresh, useRecordUserActivity } from "@/api/mutations";
import { useGlobalStore } from "@/core/global-store";
import { Account, LoginType, User } from "@/entities";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback } from "react";
import { useAfterLoginTutorial } from "./use-after-login-tutorial";

export function useLoginInApp(username: string) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();

  const addUser = useGlobalStore((state) => state.addUser);
  const setActiveUser = useGlobalStore((state) => state.setActiveUser);
  const setLogin = useGlobalStore((state) => state.setLogin);

  const { mutateAsync: recordActivity } = useRecordUserActivity();
  const { mutateAsync: hsTokenRenew } = useHsLoginRefresh();

  const handleTutorial = useAfterLoginTutorial(username);

  const hide = useCallback(() => {
    setLogin(false);
  }, [setLogin]);

  return useCallback(
    async (
      code: string,
      postingKey: null | undefined | string,
      account: Account,
      loginType?: LoginType
    ) => {
      const token = await hsTokenRenew({ code });
      // get access token from code
      const user: User = {
        username: token.username,
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresIn: token.expires_in,
        tokenObtainedAt: Date.now(),
        postingKey,
        loginType
      };

      // add / update user data
      addUser(user);

      // activate user; PushNotificationsProvider registers this device for it
      setActiveUser(user.username);

      // Invalidate all queries immediately after setting active user
      // This ensures fresh data is fetched for the new account
      queryClient.invalidateQueries();

      // Login activity: a one-time points reward, not part of signing in, so a
      // failed request must not fail a login that has already happened.
      recordActivity({ ty: 20, username: user.username }).catch(() => {});

      // Close dialog before navigation/refresh
      hide();

      // redirection based on path name
      if (pathname?.startsWith("/signup/wallet")) {
        router.push(`/@${token.username}`);
      } else if (pathname?.startsWith("/signup/free") || pathname?.startsWith("/signup/premium") || pathname?.startsWith("/signup/email")) {
        router.push(`/@${token.username}/feed`);
      } else {
        // Refresh the page to fetch new account data
        router.refresh();
      }

      handleTutorial();
    },
    [
      addUser,
      handleTutorial,
      hide,
      hsTokenRenew,
      pathname,
      queryClient,
      recordActivity,
      router,
      setActiveUser
    ]
  );
}
