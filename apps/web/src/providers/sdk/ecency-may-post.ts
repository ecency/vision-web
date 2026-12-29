import type { Authority } from "@ecency/sdk";

/**
 * Whether Ecency alone can post for the account: the chain adds up the weights, and one that is
 * lower than the account asks for is not enough.
 */
export const ecencyMayPost = (posting: Authority | undefined) =>
  !!posting?.account_auths?.some(
    ([name, weight]) => name === "ecency.app" && weight >= (posting.weight_threshold ?? 1)
  );
