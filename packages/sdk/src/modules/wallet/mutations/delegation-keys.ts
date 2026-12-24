import { QueryKeys } from "@/modules/core";

/** Every list and account a delegation of HP shows up in, on either side (#2198). */
export function delegationKeys(username: string, delegatee: string): (string | undefined)[][] {
  return [
    QueryKeys.accounts.full(username),
    QueryKeys.accounts.full(delegatee),
    QueryKeys.assets.hivePowerDelegates(username),
    QueryKeys.wallet.vestingDelegationsAll(username),
    QueryKeys.assets.accountDelegations(username),
    QueryKeys.assets.accountDelegations(delegatee),
    QueryKeys.assets.hivePowerDelegatings(delegatee),
    QueryKeys.wallet.receivedVestingShares(delegatee)
  ];
}
