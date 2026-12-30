import { callRPC } from "@/modules/core/hive-tx";
import { isQueryableAccountName } from "../utils/account-name-query";

/** What somebody typed as the beginning of an account name: names are lowercase, without the `@`. */
export const accountNamePrefix = (typed: string) =>
  typed.trim().replace(/^@/, "").toLowerCase();

/**
 * The account names from `prefix` on. `lower_bound_name` is an account_name_type, so
 * a prefix the chain cannot hold is an assert rather than an empty result. Callers feed
 * this from raw input (the editor's `@` autocomplete hands over whatever follows the
 * `@`, punctuation included), so answer "nothing matches" here instead.
 */
export async function lookupAccountNames(prefix: string, limit: number): Promise<string[]> {
  if (!isQueryableAccountName(prefix)) {
    return [];
  }

  return (await callRPC("condenser_api.lookup_accounts", [prefix, limit])) as string[];
}
