import Cookies from "js-cookie";
import { ACTIVE_USER_COOKIE_NAME, SIGNED_IN_MARKER_COOKIE_NAME } from "@/consts";

// Only the main site's host writes the shared signed-in marker (www redirects
// there). Every other host (preview, localhost, self-hosted) behaves as before.
const SHARED_HOST = "ecency.com";
const SHARED_DOMAIN = ".ecency.com";
const MARKER_ATTRIBUTES = { domain: SHARED_DOMAIN, secure: true } as const;

function currentHost(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.hostname;
}

/** The host-only cookie the app reads, unchanged. */
export function setActiveUserCookie(name: string) {
  Cookies.set(ACTIVE_USER_COOKIE_NAME, name, { expires: 365 });
}

export function removeActiveUserCookie() {
  Cookies.remove(ACTIVE_USER_COOKIE_NAME);
}

/**
 * Shared marker for the main site's subdomains: present only while an account
 * is actually signed in on the main site. Holds no account data.
 */
export function setSignedInMarker(signedIn: boolean, host: string | undefined = currentHost()) {
  if (host !== SHARED_HOST) return;
  if (signedIn) {
    Cookies.set(SIGNED_IN_MARKER_COOKIE_NAME, "1", { expires: 365, ...MARKER_ATTRIBUTES });
  } else {
    Cookies.remove(SIGNED_IN_MARKER_COOKIE_NAME, MARKER_ATTRIBUTES);
  }
}

/**
 * Page start-up: restore the saved account, or, with none saved, make sure no
 * marker from an earlier session claims a signed-in visitor.
 */
export function restoreActiveUser(
  savedUsername: string | null | undefined,
  setActiveUser: (name: string) => void
) {
  if (savedUsername) {
    setActiveUser(savedUsername);
  } else {
    setSignedInMarker(false);
  }
}
