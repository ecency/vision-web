import { callRPC } from "@ecency/sdk";
import type { FullAccount } from "@ecency/sdk";
import * as ls from "@/utils/local-storage";

const DAY = 24 * 60 * 60 * 1000;
/** New members have enough to learn, and "Not now" is a no for a good while. */
const QUIET_MS = 90 * DAY;
/** The accounts that create the accounts of people who sign up with Ecency. */
const CREATORS = ["ecency", "esteemapp", "appreciator", "ocd", "good-karma"];

const quietKey = (username: string) => `password_notice_${username}`;

/** From the data that is there anyway: whether the chain is worth a question. */
export function mayHaveFirstPassword(
  account:
    | Pick<FullAccount, "name" | "created" | "recovery_account" | "owner" | "active" | "posting">
    | null
    | undefined
) {
  return (
    !!account &&
    // Several people who sign together have no password in common.
    [account.owner, account.active, account.posting].every((auth) => auth?.weight_threshold === 1) &&
    CREATORS.includes(account.recovery_account) &&
    Date.now() - Date.parse(`${account.created}Z`) > QUIET_MS &&
    Date.now() - Number(ls.get(quietKey(account.name)) ?? 0) > QUIET_MS
  );
}

/** Whether the owner key is the one the account was created with. */
export async function hasFirstPassword(username: string): Promise<boolean> {
  const { accounts } = (await callRPC("database_api.find_accounts", { accounts: [username] })) as {
    accounts: { name: string; last_owner_update: string }[];
  };
  const row = accounts.find(({ name }) => name === username);
  if (!row) throw new Error("Account not found");
  return Date.parse(`${row.last_owner_update}Z`) < DAY;
}

export const keepQuiet = (username: string) => ls.set(quietKey(username), Date.now());
