import { config } from '../config'
import { TransactionStatus, TransactionType } from '../types'
import { callRPCBroadcast, isConnectionLost, isDuplicateTransactionError } from './call'
import { chainNow } from './chain-clock'
import { sleep } from './sleep'

const LOOKUP_INTERVAL_MS = 3_000
/** A node's head block may trail the clock, so a transaction is given up only this long after it expires. */
const EXPIRY_MARGIN_MS = 10_000
/** How long a broken connection gets to come back. Without one nobody can be asked. */
const RECONNECT_MS = 15_000

/**
 * Sends one signed transaction. Resolves with the node's answer, or with
 * undefined when the chain has the transaction but the answer was lost.
 *
 * A node that times out may have taken the transaction. The next one then
 * answers "Duplicate transaction", so failing over on a timeout is safe, as
 * long as the next attempt can finish (one broadcast timeout plus 5 s of
 * margin) before the transaction expires. When every attempt timed out, the
 * transaction is looked up until it is in a block or has expired: a failure
 * reported earlier makes the user send, and pay, a second time.
 *
 * The same goes for a connection that broke, except that it is not waited out:
 * after a short while the user is told to check instead.
 */
export async function sendTransaction<T>(
  method: string,
  transaction: TransactionType,
  checkStatus: () => Promise<TransactionStatus>
): Promise<T | undefined> {
  // By the clock of this device, which times what follows.
  const expiresAt = Date.parse(transaction.expiration + 'Z') - chainNow() + Date.now()
  // Nothing leaves a device that is offline, so then a failure is just that.
  const isOffline = globalThis.navigator?.onLine === false
  try {
    return await callRPCBroadcast<T>(method, [transaction], undefined, undefined, {
      failoverOnTimeoutUntil: expiresAt - config.broadcastTimeout - 5_000
    })
  } catch (e) {
    if (isDuplicateTransactionError(e)) return undefined
    const name = (e as Error | undefined)?.name
    const isTimeout = name === 'TimeoutError' || name === 'AbortError'
    if (!isTimeout && (isOffline || !isConnectionLost(e))) throw e
    const outcome = await lookUp(
      checkStatus,
      isTimeout ? expiresAt + EXPIRY_MARGIN_MS : Date.now() + RECONNECT_MS
    )
    if (outcome === 'included') return undefined
    const error = new Error(
      outcome === 'expired'
        ? 'The transaction timed out and expired. It did not go through.'
        : `${isTimeout ? 'Broadcast timed out' : 'The connection was lost'}. Check your history before you send it again.`
    )
    error.name = 'TimeoutError'
    throw error
  }
}

async function lookUp(
  checkStatus: () => Promise<TransactionStatus>,
  until: number
): Promise<'included' | 'expired' | 'unknown'> {
  do {
    try {
      const { status } = await checkStatus()
      if (status === 'within_reversible_block' || status === 'within_irreversible_block') return 'included'
      if (status === 'expired_reversible' || status === 'expired_irreversible') return 'expired'
    } catch {
      // Could not be asked now; the next pass asks again.
    }
    await sleep(LOOKUP_INTERVAL_MS)
  } while (Date.now() < until)
  return 'unknown'
}
