import type { EcencyTokenMetadata } from "@ecency/sdk/wallets";

export type ChainTokenEntry = EcencyTokenMetadata & { watchOnly: boolean };

/**
 * Chain addresses to save to the profile. The flag is always written, false
 * included: saving deep-merges into the existing entry for the same symbol, so
 * a MetaMask link must overwrite a watch-only flag left by Watch Wallet.
 */
export function toChainTokenEntries(
  addresses: Record<string, string | undefined>,
  { watchOnly }: { watchOnly: boolean }
): ChainTokenEntry[] {
  return Object.entries(addresses)
    .filter(([, address]) => Boolean(address?.trim()))
    .map(([currency, address]) => ({
      currency,
      type: "CHAIN" as const,
      address: address!.trim(),
      show: true,
      watchOnly
    }));
}
