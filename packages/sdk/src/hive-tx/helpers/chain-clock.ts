/** A node may lag behind the chain, but not this long: then it is the device's clock that is fast. */
const FAST_CLOCK_MS = 30 * 60 * 1000

let offset = 0

/**
 * Whether a head block is so old that either the node has stopped or the device's clock is fast.
 * What is no time at all says nothing either.
 */
export const isLongAgo = (headBlockTime: unknown): boolean =>
  !(Date.parse(`${headBlockTime}Z`) - chainNow() >= -FAST_CLOCK_MS)

/**
 * Learns from the head block's time how wrong the device's clock is. The head block is never ahead
 * of the real time, so a clock that is behind it is slow for sure.
 */
export function observeChainTime(headBlockTime: unknown): void {
  const ahead = Date.parse(`${headBlockTime}Z`) - Date.now()
  if (Number.isNaN(ahead)) return
  const found = ahead > 0 || ahead < -FAST_CLOCK_MS ? ahead : 0
  // A node that only lags behind does not undo what another one has shown.
  if (found > offset || isLongAgo(headBlockTime)) offset = found
}

/** Now by the clock of the chain, which decides whether a transaction has expired. */
export const chainNow = (): number => Date.now() + offset
