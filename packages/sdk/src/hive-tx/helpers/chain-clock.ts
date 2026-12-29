/** A node may lag behind the chain, but not this long: then it is the device's clock that is fast. */
const FAST_CLOCK_MS = 30 * 60 * 1000
/** Head blocks of nodes that are all right are no further apart. */
const TOLERANCE_MS = 10_000

let offset = 0
let driftThen = 0

/** The device's clock against one that nobody can set: it jumps when the device's clock is set. */
const drift = () => Date.now() - (globalThis.performance?.now() ?? Date.now())

/** Now by the clock of the chain, which decides whether a transaction has expired. */
export const chainNow = (): number =>
  // What was learned of a clock is over once that was set.
  Date.now() + (Math.abs(drift() - driftThen) < TOLERANCE_MS ? offset : 0)

const aheadOfNow = (headBlockTime: unknown) => Date.parse(`${headBlockTime}Z`) - chainNow()

/** Whether a head block is so old that either the node has stopped or the device's clock is fast. */
export const isLongAgo = (headBlockTime: unknown): boolean => aheadOfNow(headBlockTime) < -FAST_CLOCK_MS

/** Whether a head block shows that the device's clock is slow. By how much, a node that lags does not say. */
export const isAhead = (headBlockTime: unknown): boolean => aheadOfNow(headBlockTime) > TOLERANCE_MS

/**
 * Learns from the head block's time how wrong the device's clock is. The head block is never ahead
 * of the real time, so a clock that is behind it is slow for sure.
 */
export function observeChainTime(headBlockTime: unknown): void {
  const ahead = Date.parse(`${headBlockTime}Z`) - Date.now()
  if (Number.isNaN(ahead)) return
  const known = chainNow() - Date.now()
  const found = ahead > 0 || ahead < -FAST_CLOCK_MS ? ahead : 0
  // A node that only lags behind does not undo what another one has shown.
  offset = found > known || isLongAgo(headBlockTime) ? found : known
  driftThen = drift()
}
