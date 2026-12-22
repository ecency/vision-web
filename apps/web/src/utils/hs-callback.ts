/**
 * Build a HiveSigner callback URL that routes through /auth/hs-callback.
 *
 * HiveSigner replaces {{id}}, {{block}}, {{txn}} template vars in the callback
 * URL after the user signs, so the callback handler can detect success.
 *
 * @param redirect - Where to redirect the user after the callback page (e.g., "/@user/wallet")
 */
export function buildHsCallbackUrl(redirect: string): string {
  const base = typeof window !== "undefined" ? window.location.origin : "https://ecency.com";
  const params = new URLSearchParams({
    id: "{{id}}",
    block: "{{block}}",
    redirect
  });
  return `${base}/auth/hs-callback?${params.toString()}`;
}

/**
 * The page on this site that `raw` names, or "/" when it names anything else.
 * Read by the URL parser rather than by its first characters: the browser drops
 * tabs and reads a backslash as a slash, so a path can still name another host.
 */
export function safeRedirectPath(raw: string): string {
  const base = "https://this.site";
  if (!raw.startsWith("/")) return "/";
  try {
    const url = new URL(raw, base);
    const path = `${url.pathname}${url.search}${url.hash}`;
    // A path of "//host" would name a host once it is resolved again.
    return url.origin === base && !path.startsWith("//") ? path : "/";
  } catch {
    return "/";
  }
}
