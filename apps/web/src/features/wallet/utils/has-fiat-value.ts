/**
 * Whether an asset carries a fiat value in the wallet. Ecency Points do not: no price, no fiat balance, and they
 * stay out of the wallet total and its distribution, whatever price a source reports.
 */
export function hasFiatValue(asset: string | undefined): boolean {
  return asset?.toUpperCase() !== "POINTS";
}
