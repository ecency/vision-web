import { Account, ActiveUser } from "@/entities";
import * as ls from "@/utils/local-storage";
import Cookies from "js-cookie";
import { ACTIVE_USER_COOKIE_NAME } from "@/consts";
import { sentry } from "@/core/sentry/lazy-sentry";
import { clearSessionActiveKey, markLogout } from "@/utils/session-active-key";
import { clearTempMemoKey } from "@/features/shared/memo-key/memo-key-events";
import { resetChatSession } from "@/features/chat/chat-session";
import { dropCachedAccountResponses } from "@/core/pwa-account-cache";
import { removeActiveUserCookie, setActiveUserCookie, setSignedInMarker } from "@/utils/active-user-cookie";
import { showsNsfw } from "@/utils/nsfw-preference";

const makeActiveUser = (username: string): ActiveUser => ({
  username,
  data: {
    name: username
  } as Account
});

const load = (name?: string | null): ActiveUser | null => {
  const username = name ?? ls.get("active_user");

  if (username && ls.get(`user_${username}`)) {
    return makeActiveUser(username);
  }

  return null;
};

export function createAuthenticationState() {
  return {
    activeUser: null as ActiveUser | null
  };
}

export type AuthenticationState = ReturnType<typeof createAuthenticationState>;

export const createAuthenticationActions = (
  // `set` merges into the combined global store, so this action can also clear
  // cross-module state (the in-memory signing key) on every active-user change.
  set: (
    state: Partial<AuthenticationState & { signingKey: string | null; nsfw: boolean }>
  ) => void,
  getState: () => AuthenticationState
) => ({
  setActiveUser: (name: string | null) => {
    const currentUsername = getState().activeUser?.username;

    if (name === currentUsername) {
      // Choosing this tab's account again (a login while another tab switched
      // away or logged out) makes it the browser's active account again, or
      // its chat stays refused as a stale tab (#2023).
      if (name && Cookies.get(ACTIVE_USER_COOKIE_NAME) !== name) {
        ls.set("active_user", name);
        setActiveUserCookie(name);
      }
      // This tab's account is loaded: keep the shared marker in place.
      if (name) setSignedInMarker(true);
      return;
    }

    const nextActiveUser = name ? load(name) : null;

    // Logout or switch away from a signed-in account: its chat session cookie
    // must not carry over (#2023). A page load restoring the persisted account
    // starts from null and keeps the session it already has.
    if (currentUsername) {
      // A sync throw here must not abort the logout itself.
      // Another tab already made another account active: the shared session
      // cookies are that account's now (that tab expired this one's), so drop
      // only this tab's chat state. Covers a stale tab's logout or switch and
      // Raidstead following the other tab (#2087 review).
      const browserAccount = Cookies.get(ACTIVE_USER_COOKIE_NAME);
      const cookiesAreOurs =
        !browserAccount || browserAccount.toLowerCase() === currentUsername.toLowerCase();
      try {
        void resetChatSession({ expireServerSession: cookiesAreOurs });
      } catch {
        // The server-side account binding still keeps the old session out.
      }
      // Answers the service worker cached for the previous account.
      try {
        void dropCachedAccountResponses().catch(() => undefined);
      } catch {
        // Never block a logout on the cache.
      }
    }

    if (name) {
      ls.set("active_user", name);
      setActiveUserCookie(name);
      // Only a restore that found the account's record counts as signed in.
      setSignedInMarker(nextActiveUser !== null);
      // Clear any previous account's signing key so it can never pre-fill or be
      // reused under the newly activated account. Login sets the key AFTER
      // activating the user, so this does not wipe a fresh login's key.
      set({
        activeUser: nextActiveUser,
        signingKey: null,
        nsfw: showsNsfw(nextActiveUser?.username)
      });
      // Unconditional on purpose. A held key cannot predate this document, so a
      // page load restoring the persisted username has nothing to lose here.
      // Making a security-relevant clear depend on store state would turn into a
      // cross-account leak the day the key gains any persistent backing.
      clearSessionActiveKey();
      clearTempMemoKey();

      sentry.setUser({
        username: name
      });
    } else {
      // For the other tabs, which may hold a key of the account.
      if (currentUsername) markLogout(currentUsername);
      ls.remove("active_user");
      removeActiveUserCookie();
      setSignedInMarker(false);
      // Logout: drop the in-memory signing key alongside the active user.
      set({ activeUser: nextActiveUser, signingKey: null, nsfw: false });
      clearSessionActiveKey();
      clearTempMemoKey();
      sentry.setUser(null);
    }
  }
});
