import { getAccountFullQueryOptions, QueryKeys } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";

type Account = Awaited<
  ReturnType<NonNullable<ReturnType<typeof getAccountFullQueryOptions>["queryFn"]>>
>;

/**
 * Reads the account every 3 seconds, at most 5 times, until it shows what was just broadcast. The
 * broadcast itself only says that a node took the operation. Gives the account that shows it, or
 * nothing when none did.
 */
export async function waitForAccount(
  queryClient: QueryClient,
  username: string,
  shows: (account: NonNullable<Account>) => boolean
): Promise<Account | undefined> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await queryClient.invalidateQueries({ queryKey: QueryKeys.accounts.full(username) });

    // No answer says nothing about the operation, which a node has taken by then.
    const account = await queryClient
      .fetchQuery(getAccountFullQueryOptions(username))
      .catch(() => undefined);
    if (account && shows(account)) return account;
  }
  return undefined;
}
