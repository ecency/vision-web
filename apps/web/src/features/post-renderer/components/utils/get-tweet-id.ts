const HOSTS = ["x.com", "www.x.com", "twitter.com", "www.twitter.com"];

/** The id of the tweet a link leads to. Undefined for any other link, a profile included. */
export function getTweetId(href: string | null): string | undefined {
  try {
    // The host is compared as a whole: a prefix check would accept twitter.com.evil.com.
    const { protocol, hostname, pathname } = new URL(href ?? "");
    if (protocol !== "https:" || !HOSTS.includes(hostname)) return undefined;
    // /alice/status/123, /alice/status/123/photo/1, /i/web/status/123
    return pathname.match(/[^/]\/status\/(\d+)(?:\/|$)/)?.[1];
  } catch {
    return undefined;
  }
}
