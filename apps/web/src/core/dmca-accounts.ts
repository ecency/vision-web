import dmcaAccounts from "../../public/dmca/dmca-accounts.json";

/**
 * The taken-down account list, with NO `@ecency/sdk` import, like
 * `core/dmca-posts`. The SDK only empties a listed account's own post lists;
 * the profile page itself is taken down here (#2242): no card, no fields in its
 * metadata, out of search results.
 */
const TAKEN_DOWN_ACCOUNTS: ReadonlySet<string> = new Set(
  (dmcaAccounts.accounts ?? []).map((a: string) => a.toLowerCase())
);

/**
 * A URL may carry any case and an "@", plain or as "%40". The profile and
 * agent routes drop every one of them before they read the account, so this
 * does too, or a name with an "@" inside would reach them unchecked. A chain
 * name never contains one.
 */
export const isTakenDownAccount = (username: string): boolean =>
  TAKEN_DOWN_ACCOUNTS.has(username.replace(/%40/gi, "").replace(/@/g, "").toLowerCase());
