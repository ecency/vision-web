import type { Operation } from "@ecency/sdk";

/** Whether this operation is the one that takes the posting authority from this app. */
export function takesPostingFrom(app: string, [name, body]: Operation): boolean {
  if (name !== "account_update") {
    return false;
  }
  const { posting } = body as { posting?: { account_auths: [string, number][] } };
  return !!posting && !posting.account_auths.some(([account]) => account === app);
}
