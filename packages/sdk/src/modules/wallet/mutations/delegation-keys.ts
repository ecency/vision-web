import { QueryKeys } from "@/modules/core";

/** Where a delegation of HP shows up, on either side, beside the account that gives it (#2198). */
export function delegationKeys(username: string, delegatee: string): (string | undefined)[][] {
  return [
    QueryKeys.accounts.full(delegatee),
    QueryKeys.assets.hivePowerDelegates(username),
    QueryKeys.wallet.vestingDelegationsAll(username),
    QueryKeys.assets.accountDelegations(username),
    QueryKeys.assets.accountDelegations(delegatee),
    QueryKeys.assets.hivePowerDelegatings(delegatee),
    QueryKeys.wallet.receivedVestingShares(delegatee)
  ];
}
