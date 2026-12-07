import type { QueryClient } from "@tanstack/react-query";
import { getAccountsQueryOptions } from "@ecency/sdk";

/**
 * Whether a Hive account with this name exists. Resolves to undefined when the
 * lookup fails (every node timed out, offline): callers decide what that means,
 * and the lookup never leaves an unhandled rejection behind.
 */
export async function isUsernameTaken(queryClient: QueryClient, username: string): Promise<boolean | undefined> {
  try {
    const accounts = await queryClient.fetchQuery(getAccountsQueryOptions([username]));
    return accounts.length > 0;
  } catch {
    return undefined;
  }
}
