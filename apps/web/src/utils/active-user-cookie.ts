import Cookies from "js-cookie";
import { ACTIVE_USER_COOKIE_NAME, SIGNED_IN_MARKER_COOKIE_NAME } from "@/consts";

// Only these hosts write the shared signed-in marker. Every other host
// (preview, localhost, self-hosted) behaves exactly as before.
const SHARED_HOSTS = new Set(["ecency.com", "www.ecency.com"]);
const SHARED_DOMAIN = ".ecency.com";

function currentHost(): string | undefined {
  return typeof window === "undefined" ? undefined : window.location.hostname;
}

function sharedDomainFor(host: string | undefined): string | undefined {
  return host && SHARED_HOSTS.has(host) ? SHARED_DOMAIN : undefined;
}

export function setActiveUserCookie(name: string, host: string | undefined = currentHost()) {
  Cookies.set(ACTIVE_USER_COOKIE_NAME, name, { expires: 365 });
  const domain = sharedDomainFor(host);
  if (domain) {
    Cookies.set(SIGNED_IN_MARKER_COOKIE_NAME, "1", { expires: 365, domain });
  }
}

export function removeActiveUserCookie(host: string | undefined = currentHost()) {
  Cookies.remove(ACTIVE_USER_COOKIE_NAME);
  const domain = sharedDomainFor(host);
  if (domain) {
    Cookies.remove(SIGNED_IN_MARKER_COOKIE_NAME, { domain });
  }
}
