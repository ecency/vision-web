import type { AccountProfile } from "@ecency/sdk";

type ProfileTokens = NonNullable<AccountProfile["tokens"]>;

/** The tokens of a profile. Its owner can write anything there, an empty entry too. */
export function getProfileTokens(profile?: { tokens?: unknown } | null): ProfileTokens {
  const tokens = profile?.tokens;
  return Array.isArray(tokens) ? tokens.filter((token) => typeof token?.symbol === "string") : [];
}
