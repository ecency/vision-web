/** A token may cost less than 0.001 SWAP.HIVE: up to the 8 decimals of the side chain, at least 3. */
export const formatPrice = (value: number | string) =>
  (Number(value) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 8
  });
