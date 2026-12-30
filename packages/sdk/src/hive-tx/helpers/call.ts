import { config, serverRpcProxy, type ServerRpcProxyState } from '../config'
import { CallResponse } from '../types'
import type { APIMethods } from '../api-types'
import { sleep } from './sleep'

// ── Server identity (User-Agent) ────────────────────────────────────────────

/**
 * True only when running under Node.js (SSR / server / CLI). Computed once.
 *
 * We attach a descriptive `User-Agent` exclusively here because that is the only
 * place it (a) takes effect and (b) is wanted:
 *  - Node's undici fetch otherwise sends a bare `User-Agent: node`, which is
 *    indistinguishable from any anonymous script in node/CDN analytics.
 *  - Browsers treat `User-Agent` as a forbidden header and silently drop any
 *    override, so setting it there is pointless (and we avoid the churn).
 *  - React Native sets its own native UA (e.g. the mobile app's own string);
 *    overriding it would relabel real mobile traffic, so we explicitly exclude
 *    it via `navigator.product === 'ReactNative'`.
 */
const isNodeRuntime: boolean = (() => {
  try {
    const isReactNative =
      typeof navigator !== 'undefined' && (navigator as any).product === 'ReactNative'
    return (
      !isReactNative &&
      typeof process !== 'undefined' &&
      process.versions != null &&
      process.versions.node != null
    )
  } catch {
    return false
  }
})()

/**
 * Headers that identify the caller on server-side requests. Returns the
 * configured `User-Agent` only under Node; an empty object everywhere else so
 * browser and React Native requests are left exactly as they were.
 */
function serverIdentityHeaders(): Record<string, string> {
  return isNodeRuntime ? { 'User-Agent': config.userAgent } : {}
}

// ── Server-side read-through proxy ──────────────────────────────────────────

/**
 * Counters for the proxy path, readable by a host's diagnostics (the web
 * tier's event-loop monitor prints them). `served` = answered by the proxy,
 * `fallback` = proxy configured and eligible but the read went to the node
 * pool, with the reason.
 */
export const rpcProxyStats = {
  served: 0,
  fallback: 0,
  /** Reads that went straight to the nodes because the breaker was open. */
  skipped: 0,
  /** RATELIMITED proxy answers that ended without a node call: every
   *  configured node was one the answer named as rate limiting. */
  parkedOut: 0,
  fallbackByReason: { status: 0, rpcerror: 0, ratelimited: 0, upstream: 0, timeout: 0, transport: 0, validate: 0, parse: 0 } as Record<string, number>
}

/**
 * `rpcerror` is a 502 tagged `X-Ssr-Cache: RPCERROR`: the proxy reached a node
 * and relayed the node's own error (a tag or post that does not exist, a bad
 * argument). The read still falls back so the caller sees the node's answer
 * unchanged, but the proxy was healthy, so it does not count toward the
 * breaker; the other reasons do.
 *
 * `ratelimited` is a 503 tagged `X-Ssr-Cache: RATELIMITED`: every node behind
 * the proxy is rate-limiting the host. Also a healthy proxy answer, so also
 * outside the breaker: opening it would send every following read straight to
 * the same throttling nodes, per process and without the proxy's coalescing.
 * This read still falls back, since the node pool is not the proxy's pool.
 *
 * `upstream` is a 502 tagged `X-Ssr-Cache: UPSTREAM`: the proxy answered, but
 * every node behind it failed (part of its pool down, the rest throttled).
 * Outside the breaker for the same reason: it says nothing about the proxy. The
 * read falls back, since the node pool may reach a node the proxy has parked.
 * Still counted: 502 `UNAVAILABLE`, the proxy's own failure (its fill queue
 * full, an unexpected exception), and its 504 `TIMEOUT`, since its budget
 * firing is also what a wedged proxy looks like. Opening on those is what the
 * breaker is for. A tag on any other status is not the contract and counts as
 * `status`.
 */
type ProxyMissReason = 'status' | 'rpcerror' | 'ratelimited' | 'upstream' | 'timeout' | 'transport' | 'validate' | 'parse'

class ProxyMiss extends Error {
  constructor(
    public reason: ProxyMissReason,
    message: string,
    /** The relayed node error says the method does not exist there. */
    public unknownMethod = false,
    /** A plain 404 from the proxy itself: its route table has no such method. */
    public notFound = false,
    /** Configured nodes the proxy named as rate-limited in this answer. */
    public parked: ReadonlySet<string> = new Set()
  ) {
    super(message)
  }
}

/**
 * Longest a proxy hint may keep a node out: the proxy may relay a node's own
 * Retry-After, which no one caps, and this client re-learns a node's state from
 * its own calls anyway once the hint lapses.
 */
const PROXY_PARK_MAX_MS = 60_000

/**
 * Read the proxy's `X-Ssr-Node-Parks` (`authority=ms,...`: the nodes rate
 * limiting the proxy's client, and for how long), park the matching configured
 * nodes in this process's tracker, and return them. The authority is host plus
 * any non-default port, which is exactly URL#host for a node URL. Anything
 * malformed is skipped: a hint must never cost a read.
 */
function applyProxyParks(header: string | null): ReadonlySet<string> {
  const parked = new Set<string>()
  if (!header) return parked
  const ms = new Map<string, number>()
  for (const pair of header.split(',')) {
    const eq = pair.lastIndexOf('=')
    if (eq <= 0) continue
    const value = Number(pair.slice(eq + 1).trim())
    if (!Number.isFinite(value) || value <= 0) continue
    ms.set(pair.slice(0, eq).trim().toLowerCase(), Math.min(value, PROXY_PARK_MAX_MS))
  }
  if (ms.size === 0) return parked
  for (const node of config.nodes) {
    let host: string
    try {
      host = new URL(node).host.toLowerCase()
    } catch {
      continue
    }
    const park = ms.get(host)
    if (park === undefined) continue
    rpcHealthTracker.recordExternalPark(node, park)
    parked.add(node)
  }
  return parked
}

const errorMessage = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : String(e)

// Breaker: consecutive misses open it for the configured cooldown, a served
// call closes it. Module state, like the health tracker: one per process.
let proxyConsecutiveMisses = 0
let proxyOpenUntil = 0

/** Test seam: forget breaker state. */
export function resetRpcProxyBreaker(): void {
  proxyConsecutiveMisses = 0
  proxyOpenUntil = 0
}

/**
 * One proxy call for an eligible read. Resolves with the upstream `result` the
 * proxy served, or throws ProxyMiss; the caller then continues with the node
 * loop exactly as if the proxy did not exist. Never throws anything else,
 * except the caller's own abort.
 */
async function proxyRpcCall<T>(
  proxy: ServerRpcProxyState,
  method: string,
  params: unknown,
  callerTimeoutMs: number,
  externalSignal: AbortSignal | undefined,
  validate?: (result: unknown) => boolean
): Promise<T> {
  const dot = method.indexOf('.')
  if (dot <= 0 || dot === method.length - 1) {
    // Unreachable through setServerRpcProxy (it keeps only dotted names), kept
    // so a future allowlist change fails as a miss rather than a malformed call.
    throw new ProxyMiss('transport', `method without an api prefix: ${method}`)
  }
  // Never wait longer for the proxy than the caller would for one node.
  const { signal: tSignal, cleanup: cleanupTimeout } = createTimeoutSignal(
    Math.min(proxy.timeoutMs, callerTimeoutMs)
  )
  const { signal, cleanup: cleanupMerge } = mergeSignals(tSignal, externalSignal)
  try {
    let res: Response
    try {
      res = await fetch(proxy.url, {
        method: 'POST',
        body: JSON.stringify({ api: method.slice(0, dot), method: method.slice(dot + 1), params }),
        headers: { 'Content-Type': 'application/json', ...serverIdentityHeaders(), ...proxy.headers },
        signal
      })
    } catch (e: unknown) {
      if (externalSignal?.aborted) throw e
      throw new ProxyMiss(tSignal.aborted ? 'timeout' : 'transport', errorMessage(e))
    }
    // On every answer, served or not: a node the proxy just saw throttle is one
    // this process should not be first to try for its other reads either.
    const parked = applyProxyParks(res.headers.get('x-ssr-node-parks'))
    if (res.status !== 200) {
      const tag = (res.headers.get('x-ssr-cache') ?? '').toUpperCase()
      const relayed = res.status === 502 && tag === 'RPCERROR'
      const throttled = res.status === 503 && tag === 'RATELIMITED'
      const upstream = res.status === 502 && tag === 'UPSTREAM'
      let unknownMethod = false
      if (relayed) {
        // The relayed body is the node's error message (`{"error": "..."}`),
        // small by construction. Read it, which also releases the socket, so an
        // `unknown method` answer can switch this read to its fallback method.
        try {
          const relayedBody: unknown = JSON.parse(await res.text())
          unknownMethod = isUnknownMethodText((relayedBody as { error?: unknown } | null)?.error, method)
        } catch {
          // unreadable body: an ordinary relayed error
        }
      } else {
        // Release the connection: an unconsumed body pins a pooled socket.
        try {
          await res.body?.cancel()
        } catch {
          // nothing to release
        }
      }
      throw new ProxyMiss(
        relayed ? 'rpcerror' : throttled ? 'ratelimited' : upstream ? 'upstream' : 'status',
        relayed
          ? 'proxy relayed a node error'
          : throttled
            ? 'proxy upstream rate-limited'
            : upstream
              ? 'proxy upstream failed'
              : `proxy answered ${res.status}`,
        unknownMethod,
        !relayed && res.status === 404,
        parked
      )
    }
    let result: unknown
    try {
      result = await res.json()
    } catch (e: unknown) {
      if (externalSignal?.aborted) throw e
      throw new ProxyMiss(tSignal.aborted ? 'timeout' : 'parse', errorMessage(e))
    }
    if (validate && !validate(result)) {
      throw new ProxyMiss('validate', 'proxy result rejected by validator')
    }
    return result as T
  } finally {
    cleanupTimeout()
    cleanupMerge()
  }
}

// ── Per-node request counts ─────────────────────────────────────────────────

type NodeCallCount = { ok: number; failed: number; rateLimited: number }
const nodeCalls = new Map<string, NodeCallCount>()

/**
 * Count one HTTP request this process sent to a Hive node, by how it ended: an
 * answer (any JSON-RPC reply, error replies included), a 429, or anything else
 * (transport failure, timeout, 5xx). Counted where every single and batch
 * request is sent, so quorum checks, v1 retries and hedges all show up.
 */
function countNodeCall(node: string, outcome: keyof NodeCallCount): void {
  let c = nodeCalls.get(node)
  if (!c) {
    c = { ok: 0, failed: 0, rateLimited: 0 }
    nodeCalls.set(node, c)
  }
  c[outcome]++
}

/** Lifetime per-node request counts for this process (a copy). */
export function nodeCallCounts(): Record<string, NodeCallCount> {
  const out: Record<string, NodeCallCount> = {}
  for (const [node, c] of nodeCalls) out[node] = { ...c }
  return out
}

// ── Error Types ─────────────────────────────────────────────────────────────

export class RPCError extends Error {
  name = 'RPCError'
  data?: any
  code: number
  stack: undefined = undefined
  constructor(rpcError: { message: string; code: number; data?: any }) {
    super(rpcError.message)
    this.code = rpcError.code
    if ('data' in rpcError) {
      this.data = rpcError.data
    }
  }
}

/**
 * The node already knows this exact signed transaction: a retry or a failover
 * after a node accepted it and its answer was lost. Shared by every broadcast
 * path that treats that as accepted.
 */
export function isDuplicateTransactionError(error: unknown): boolean {
  return error instanceof RPCError && error.message.includes('Duplicate transaction check failed')
}

/**
 * Transport-level error thrown by jsonRPCCall for HTTP status errors (429, 503).
 * Carries node identity and rate-limit info so callers can record health
 * exactly once without double-counting.
 */
class NodeError extends Error {
  node: string
  /** Explicit server `Retry-After` in ms, or 0 when the 429 carried no usable header. */
  rateLimitMs: number
  /** True for an HTTP 429 regardless of whether a `Retry-After` header was present, so
   *  a header-less rate limit is still cooled down (with escalating backoff) rather than
   *  mis-recorded as a plain transport failure. */
  isRateLimit: boolean
  /** True when the node's front end refused the request (a non-RPC 4xx): counted
   *  against the node as a whole, like the parse errors these used to surface as,
   *  rather than starting a per-API cooldown. */
  nodeWide: boolean
  constructor(
    node: string,
    message: string,
    opts: { rateLimitMs?: number; isRateLimit?: boolean; nodeWide?: boolean } = {}
  ) {
    super(message)
    this.node = node
    this.rateLimitMs = opts.rateLimitMs ?? 0
    this.isRateLimit = opts.isRateLimit ?? false
    this.nodeWide = opts.nodeWide ?? false
  }
}

/**
 * Parse an HTTP `Retry-After` header to milliseconds. Supports both forms in the
 * spec: `<delay-seconds>` (e.g. "120") and `<http-date>`. Returns 0 when the header
 * is absent or unparseable (including a non-numeric junk value or a past date) so the
 * caller falls back to escalating backoff instead of a NaN/negative cooldown.
 */
function parseRetryAfterMs(header: string | null): number {
  if (!header) return 0
  const secs = Number(header)
  if (Number.isFinite(secs)) return secs > 0 ? secs * 1000 : 0
  const dateMs = Date.parse(header)
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now()
    return delta > 0 ? delta : 0
  }
  return 0
}

/** Errors that indicate the request definitely never reached the server. */
const PRE_CONNECTION_ERRORS = ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'EAI_AGAIN']

/** Browser fetch network-failure messages — emitted by Chromium/Firefox/Safari
 *  when CORS preflight fails, DNS fails, TLS fails, or the response is blocked.
 *  These map to scenarios where retrying the same signed broadcast is safe: the
 *  request either never reached the node, or its response was blocked but a
 *  re-broadcast of the *same* signed tx will be deduped by Hive (same trx_id). */
const BROWSER_NETWORK_ERRORS = [
  'Failed to fetch',                       // Chromium
  'NetworkError when attempting to fetch', // Firefox
  'Load failed',                           // Safari
  'Network request failed',                // React Native
  'network error',                         // Chromium, in the middle of the answer
  'The network connection was lost',       // Safari, in the middle of the answer
  'fetch failed'                           // Node 18+ undici / Bun — also covered via cause chain
]

/**
 * Concatenate the error's surface text + the messages/codes from up to 5
 * levels of nested `cause`. Node.js fetch wraps connection failures as
 * `TypeError('fetch failed')` with the real `code` (ECONNREFUSED, etc.)
 * nested in the cause chain. Browser fetch failures have no cause but
 * carry their identifier in `message`.
 */
function flattenErrorText(e: any): string {
  if (!e) return ''
  const parts: string[] = [String(e.name || ''), String(e.message || ''), String(e.code || '')]
  let cause = e.cause
  for (let depth = 0; cause && depth < 5; depth++) {
    parts.push(String(cause.code || ''), String(cause.message || ''))
    cause = cause.cause
  }
  return parts.join(' ')
}

/**
 * No answer because the connection failed. The browser does not say whether that was
 * before the request reached the node or after. Nor does the server in front of a node
 * that gave up on it or lost it (5xx).
 */
export function isConnectionLost(e: unknown): boolean {
  if (e instanceof NodeError) return /^HTTP 5/.test(e.message)
  const text = flattenErrorText(e)
  return (
    BROWSER_NETWORK_ERRORS.some((msg) => text.includes(msg)) &&
    !PRE_CONNECTION_ERRORS.some((code) => text.includes(code))
  )
}

/**
 * Decide whether a broadcast attempt can safely be retried on another node.
 *
 * Safe to retry (same signed tx → Hive dedupes by trx_id at the mempool layer):
 *  - Pre-connection failures (ECONNREFUSED, ENOTFOUND, etc.) — request never sent.
 *  - Browser fetch network failures (CORS block, TLS error, DNS) — TypeError with
 *    a well-known message string.
 *  - JSON parse failures — node returned an HTML error page (typical for
 *    Cloudflare 1033 tunnel-down / 5xx interstitials), so the request never
 *    reached the Hive RPC layer.
 *  - NodeError (HTTP 429/5xx surfaced from jsonRPCCall) — already known transient.
 *
 * NOT safe to retry:
 *  - RPCError — the node accepted the request and the blockchain rejected it.
 *    Retrying on another node would either get the same rejection or accept
 *    a different one; surface the original error instead.
 */
function isBroadcastSafeToRetry(e: any): boolean {
  if (!e) return false
  if (e instanceof NodeError) return true
  if (e instanceof RPCError) return false

  const text = flattenErrorText(e)
  if (PRE_CONNECTION_ERRORS.some((code) => text.includes(code))) return true
  if (BROWSER_NETWORK_ERRORS.some((msg) => text.includes(msg))) return true

  // res.json() against an HTML body (Cloudflare/proxy interstitials) throws
  // SyntaxError. The Hive RPC layer never saw the tx, so failover is safe.
  if (e instanceof SyntaxError) return true
  // Some runtimes surface JSON parse errors as plain Error with this text.
  if (/Unexpected token|JSON\.parse|Unexpected end of JSON/i.test(text)) return true

  return false
}

// ── Node Health Tracker ─────────────────────────────────────────────────────

/** Node-level health state tracked by NodeHealthTracker. */
interface NodeHealth {
  /** Global consecutive-failure counter. Resets on success. */
  consecutiveFailures: number
  /** Timestamp of the most recent failure. Used with the 30s cooldown window. */
  lastFailureTime: number
  /** Epoch ms after which the node is no longer rate-limited. */
  rateLimitedUntil: number
  /** Count of consecutive 429s (no intervening success) with no usable Retry-After.
   *  Drives escalating backoff; reset by a success or by RATE_LIMIT_STREAK_RESET_MS. */
  rateLimitStreak: number
  /** Epoch ms of the most recent 429. Used to expire the escalation streak. */
  lastRateLimitAt: number
  /** Per-API failure counters. Some nodes disable specific API plugins; tracking
   * per-API lets us deprioritize a node only for the APIs that fail, not globally.
   * `defective` marks a cooldown set by recordDefectiveResponse (payload
   * validation failure) — unlike ordinary strike cooldowns it survives
   * recordSuccess and only expires on its own. */
  apiFailures: Map<
    string,
    { count: number; cooldownUntil: number; lastFailureTime: number; defective?: boolean }
  >
  /** Most recent head_block_number observed for this node. */
  headBlock: number
  /** Epoch ms when the head_block was recorded. Used to expire stale observations. */
  headBlockUpdatedAt: number

  // ── Latency tracking (adaptive ordering) ────────────────────────────────
  /** EWMA of observed round-trip ms. Fed by successful calls AND by slow/timeout
   *  failures (so a node that returns 200 in 15s, or aborts at the timeout, is
   *  ranked on its real slowness — not treated as merely "healthy"). `undefined`
   *  until the first sample. */
  ewmaLatencyMs?: number
  /** Number of latency samples folded into the EWMA. Gates "warmup": below
   *  LATENCY_MIN_SAMPLES the node is unproven and keeps its config-order prior. */
  latencySampleCount: number
  /** Epoch ms of the most recent latency sample. Used for usability expiry and to
   *  decide when a node is overdue for an exploratory re-probe. */
  latencyUpdatedAt: number
  /** Epoch ms of the most recent exploratory promotion. Single-flight guard so a
   *  burst of concurrent orderings doesn't all re-probe the same stale node. */
  lastProbeAt: number

  /**
   * Per-profile-key latency (same EWMA/warmup/expiry rules as the global one).
   * The global EWMA mixes cheap calls (get_accounts ~300ms) with heavy ones
   * (get_account_history, bridge.get_discussion — legitimately seconds), so it
   * ranks nodes fine but is the WRONG baseline for per-attempt deadlines: a
   * profile dominated by cheap calls would abort every legitimately-heavy call.
   * Deadlines/hedge delays therefore key on the FULL method for RPC
   * ("condenser_api.get_account_history") and api+endpoint template for REST —
   * an API prefix alone still mixes cheap and heavy methods. Ranking keeps the
   * global profile. Bounded: #nodes × #distinct methods called (code-defined,
   * not user input); fully cleared whenever the node's global profile expires
   * (the global clock advances on every sample, so global-stale ⇒ all stale).
   */
  apiLatency: Map<string, { ewmaMs: number; sampleCount: number; updatedAt: number }>
}

/**
 * JSON-RPC error codes that indicate the node itself is unhealthy, not that the
 * client sent a bad request. These should trigger failover to another node.
 *
 * Background: Hive nodes fronted by HAF/jussi/drone return HTTP 200 with a
 * JSON-RPC error body when a backing service (hivemind, postgrest, etc.) is down.
 * The HTTP layer looks healthy, so failover never triggers — the caller just gets
 * an error and gives up. This function identifies those node-level errors.
 */
/**
 * Asserts that mean "this node cannot serve this API or method": hived's
 * plugin registry and the hivemind redirect. Fixed server text at the START
 * of the message (verified live on api.hive.blog, api.deathwing.me and
 * rpc.mahdiyari.info), so request params cannot forge them; an echo later in
 * the text does not match.
 */
const NODE_CAPABILITY_ASSERT_PREFIXES = [
  'Assert Exception:api_itr != data._registered_apis.end(): Could not find API ',
  'Assert Exception:method_itr != api_itr->second.end(): Could not find method ',
  'Assert Exception:false: Supported by hivemind'
]

/** A node's assert that it cannot serve the API or method (see the prefixes above). */
export function isNodeCapabilityAssert(message: string): boolean {
  return NODE_CAPABILITY_ASSERT_PREFIXES.some((prefix) => message.startsWith(prefix))
}

/**
 * An error that is the chain or hivemind answering the request (the post or author does not
 * exist, a post was deleted), not a node that failed to serve it.
 */
export function isAnswerError(error: unknown): boolean {
  return (
    error instanceof RPCError &&
    /^\s*Assert Exception:/.test(error.message) &&
    !isNodeCapabilityAssert(error.message)
  )
}

function isNodeLevelRPCError(code: number, message: string): boolean {
  // A node that does not serve the API or method: fail over to one that does.
  if (isNodeCapabilityAssert(message)) return true
  // Any other "Assert Exception:" is the chain or hivemind answering the request (a
  // post that does not exist, a bad argument), whatever the code it comes
  // with (-32602 from hivemind, -32003 from a plain hived node), and it
  // echoes caller params: "Assert Exception:Post a/internal-notes does not
  // exist". Never node-level, or one such request fails over across the pool
  // and parks every node.
  if (/^\s*Assert Exception:/.test(message)) return false
  // -32603: Internal error — node is having problems
  if (code === -32603) return true
  // -32000 to -32099: Server error range (implementation-defined server errors)
  if (code <= -32000 && code >= -32099) return true
  // -32601: Method not found — node may be missing this API plugin
  if (code === -32601) return true
  // -32602 with node-sick indicators (vs normal "invalid params" from bad client input)
  // e.g. "Unable to parse endpoint data" from HAF when a backing service is down
  if (code === -32602 && /unable to parse|endpoint data|internal/i.test(message)) return true
  return false
}

// ── Per-node method fallback ────────────────────────────────────────────────

/**
 * Hivemind's name for an RPC method in its `unknown method` assert:
 * `bridge.get_post_v2` -> `bridge_apiget_post_v2`.
 */
function hivemindMethodName(method: string): string {
  const dot = method.indexOf('.')
  return dot > 0 ? `${method.slice(0, dot)}_api${method.slice(dot + 1)}` : method
}

/**
 * True when `text` is EXACTLY hivemind's answer for `method` missing:
 * `Assert Exception:unknown method: bridge_apiget_post_v2`, or the bare
 * assertion `unknown method: bridge_apiget_post_v2`. Exact, never a
 * substring: hivemind echoes caller params into the same -32602 assert
 * ("Post gtg/unknown method does not exist", "invalid tag `unknown method`"),
 * and a substring match would let one crafted URL mark a v2 node as v1-only.
 */
function isUnknownMethodText(text: unknown, method: string): boolean {
  if (typeof text !== 'string') return false
  const marker = `unknown method: ${hivemindMethodName(method)}`
  const t = text.trim()
  return t === `Assert Exception:${marker}` || t === marker
}

/**
 * True when an RPC error means "this node does not have `method`": hivemind's
 * -32602 assert naming exactly the method that was called. Each field is
 * checked on its own, never joined. A generic -32601 is deliberately NOT read
 * this way: no pool node answers a missing bridge method with it, and one
 * transient router answer would park a capable node for the whole TTL.
 */
function isUnknownMethodError(e: unknown, method: string): boolean {
  if (!(e instanceof RPCError)) return false
  if (e.code !== -32602) return false
  return (
    isUnknownMethodText(e.message, method) ||
    isUnknownMethodText(e.data?.extension?.assertion_expression, method)
  )
}

/**
 * How long a node stays marked as lacking a method. Nodes upgrade hivemind
 * independently, so the mark expires and the next call asks for the primary
 * method again: one extra round trip per node per TTL while it lacks it.
 */
const METHOD_UNSUPPORTED_TTL_MS = 30 * 60_000

/**
 * `${target}\n${method}` -> epoch ms the mark expires. A target is a node URL or
 * the server proxy URL. Bounded by (#nodes + 1) x (#methods that have a
 * fallback), both code-defined.
 */
const unsupportedMethods = new Map<string, number>()

function lacksMethod(target: string, method: string): boolean {
  const key = `${target}\n${method}`
  const until = unsupportedMethods.get(key)
  if (until === undefined) return false
  if (until > Date.now()) return true
  unsupportedMethods.delete(key)
  return false
}

/**
 * Methods that ship together: a node that lacks one lacks them all (the
 * bridge v2 reads and `bridge.list_votes` came in one hivemind release). One
 * unknown-method answer marks the whole family, so an old node is probed once
 * per TTL, not once per method.
 */
const METHOD_FAMILIES: readonly (readonly string[])[] = [
  [
    'bridge.get_post_v2',
    'bridge.get_ranked_posts_v2',
    'bridge.get_account_posts_v2',
    'bridge.get_discussion_v2',
    'bridge.list_votes'
  ]
]

function markLacksMethod(target: string, method: string): void {
  const until = Date.now() + METHOD_UNSUPPORTED_TTL_MS
  const family = METHOD_FAMILIES.find((f) => f.includes(method)) ?? [method]
  for (const m of family) unsupportedMethods.set(`${target}\n${m}`, until)
}

/**
 * Test seam and diagnostics for the per-node method fallback.
 * @internal Not re-exported by the package.
 */
export const __METHOD_FALLBACK__ = Object.freeze({
  TTL_MS: METHOD_UNSUPPORTED_TTL_MS,
  lacksMethod,
  reset: () => unsupportedMethods.clear()
})

/** One JSON-RPC request: a method and its params. */
export interface RpcCallSpec {
  method: string
  params: any[] | object
}

/** What `callRPCWithFallback` resolves with: the result and the method that produced it. */
export interface RpcFallbackResult<T> {
  result: T
  method: string
}

/** A node answer plus when the request that produced it started (latency). */
interface NodeAnswer<T> extends RpcFallbackResult<T> {
  startedAt: number
}

/**
 * One read against ONE node with an optional fallback method. A node known to
 * lack the primary gets the fallback straight away. Otherwise the primary is
 * sent, and an `unknown method` answer marks the node (for the TTL) and asks
 * the SAME node for the fallback at once, within what is left of the same
 * attempt's `timeout`. That answer is about the node's software, not its
 * health: nothing is recorded against it, and the caller sees one attempt, so
 * it causes no failover. `startedAt` is the start of the request that
 * answered, so latency is filed under the method that answered.
 */
async function nodeRpcCall<T>(
  node: string,
  primary: RpcCallSpec,
  fallback: RpcCallSpec | undefined,
  timeout: number,
  signal?: AbortSignal
): Promise<NodeAnswer<T>> {
  const attemptStart = Date.now()
  if (fallback && lacksMethod(node, primary.method)) {
    const result = await jsonRPCCall(node, fallback.method, fallback.params, timeout, false, signal)
    return { result, method: fallback.method, startedAt: attemptStart }
  }
  try {
    const result = await jsonRPCCall(node, primary.method, primary.params, timeout, false, signal)
    return { result, method: primary.method, startedAt: attemptStart }
  } catch (e) {
    if (!fallback || signal?.aborted || !isUnknownMethodError(e, primary.method)) throw e
    markLacksMethod(node, primary.method)
    const left = attemptStart + timeout - Date.now()
    if (left <= 0) throw createTimeoutReason()
    const fallbackStart = Date.now()
    const result = await jsonRPCCall(node, fallback.method, fallback.params, left, false, signal)
    return { result, method: fallback.method, startedAt: fallbackStart }
  }
}

/**
 * The method a node will actually be asked for this read: the fallback on a
 * node marked as lacking the primary. Latency is filed under the method that
 * answered, so deadlines and hedge delays must read the same key, or a
 * v2-less node is never profiled for the key they read.
 */
function profileKeyFor(node: string, primary: RpcCallSpec, fallback?: RpcCallSpec): string {
  return fallback && lacksMethod(node, primary.method) ? fallback.method : primary.method
}

/** Extract the API prefix from a method name like "rc_api.find_rc_accounts" -> "rc_api". */
function apiOf(method: string): string {
  const dot = method.indexOf('.')
  return dot > 0 ? method.slice(0, dot) : method
}

// ── Rate-limit (429) backoff constants ───────────────────────────────────────
/** Base cooldown applied to a 429 with no usable `Retry-After` header. Matches the
 *  previous flat default so first-offence behaviour is unchanged. */
const RATE_LIMIT_BASE_MS = 10_000
/** Ceiling for the escalating header-less cooldown. Prevents a node from being
 *  parked far longer than a real public node's throttle window. */
const RATE_LIMIT_MAX_MS = 60_000
/** No 429 from a node for this long ⇒ its escalation streak resets to 0, so an
 *  occasional throttle hours apart doesn't compound into a long park. */
const RATE_LIMIT_STREAK_RESET_MS = 120_000

/** Per-API failure threshold before the node is deprioritized for that API only. */
const MAX_API_FAILURES_BEFORE_COOLDOWN = 2
/** How long a node stays deprioritized for a specific API after repeated failures. */
const API_COOLDOWN_MS = 60_000
/** How long head_block observations remain valid before being treated as unknown. */
const HEAD_BLOCK_MAX_AGE_MS = 120_000
/** Maximum lag (in blocks) before a node is considered stale relative to the best-known head. */
const STALE_BLOCK_THRESHOLD = 30

// ── Adaptive latency-ordering constants ──────────────────────────────────────
/** EWMA smoothing weight for a new latency sample. 0.3 ⇒ ~5–6 samples to converge;
 *  absorbs one-off GC/TLS spikes while still reacting to a real regional shift fast. */
const LATENCY_EWMA_ALPHA = 0.3
/** Samples required before a node's latency is trusted for ranking. Below this the
 *  node is "warming" and ranks at a neutral prior (config order via tiebreak), so a
 *  single fluke never reorders the list and cold start == today's behavior. */
const LATENCY_MIN_SAMPLES = 3
/** How long a latency sample stays usable for ranking. Past this a node reverts to
 *  warming. Must be > LATENCY_REPROBE_MS so re-probes keep a busy node's profile fresh. */
const LATENCY_MAX_AGE_MS = 5 * 60_000
/** A healthy node not sampled within this window is overdue for an exploratory
 *  re-probe (promoted to front of ONE ordering). This is what lets a demoted node
 *  climb back when it recovers — and what profiles a node that organic traffic never
 *  reaches. 60s ⇒ ~1 probe/node/min worst case = negligible cost. */
const LATENCY_REPROBE_MS = 60_000
/** Neutral score (ms) for an unproven/warming node: optimistic enough to sit ahead
 *  of a proven-slow node (so we explore an unknown before hammering a known-slow one)
 *  but behind a proven-fast node. Fixed, so a node makes at most ONE rank transition
 *  when it crosses LATENCY_MIN_SAMPLES — no churn. */
const LATENCY_UNPROVEN_PRIOR_MS = 1_000
/** A failed call only feeds a latency penalty if it was actually slow (≥ this). Keeps
 *  a genuine timeout / slow-5xx (a far-region node case) visible to the ranker while an
 *  instant ECONNREFUSED (a *down* node, handled by consecutiveFailures) is NOT mis-read
 *  as "slow". The penalty value is the *measured* elapsed, never a static constant. */
const LATENCY_SLOW_FAILURE_MS = 2_000

/**
 * Latency-ranking tuning, re-exported as a frozen bag so tests assert behaviour
 * against the real numbers instead of mirroring literals that can silently drift.
 * @internal — not part of the package's public API; for the co-located spec only.
 */
export const __LATENCY_TUNING__ = Object.freeze({
  EWMA_ALPHA: LATENCY_EWMA_ALPHA,
  MIN_SAMPLES: LATENCY_MIN_SAMPLES,
  MAX_AGE_MS: LATENCY_MAX_AGE_MS,
  REPROBE_MS: LATENCY_REPROBE_MS,
  UNPROVEN_PRIOR_MS: LATENCY_UNPROVEN_PRIOR_MS,
  SLOW_FAILURE_MS: LATENCY_SLOW_FAILURE_MS
})

/** @internal Exported for testing only. */
export class NodeHealthTracker {
  private health = new Map<string, NodeHealth>()

  private getOrCreate(node: string): NodeHealth {
    let h = this.health.get(node)
    if (!h) {
      h = {
        consecutiveFailures: 0,
        lastFailureTime: 0,
        rateLimitedUntil: 0,
        rateLimitStreak: 0,
        lastRateLimitAt: 0,
        apiFailures: new Map(),
        headBlock: 0,
        headBlockUpdatedAt: 0,
        ewmaLatencyMs: undefined,
        latencySampleCount: 0,
        latencyUpdatedAt: 0,
        // Stamp the probe clock at creation so a brand-new (never-sampled) node is
        // NOT treated as "overdue for re-probe" on its very first ordering pass.
        // With lastProbeAt=0 the re-probe gate (touch <= now - LATENCY_REPROBE_MS)
        // fired immediately, so the 2nd+ ordering on a cold worker promoted unproven
        // nodes ahead of the configured order for no measured reason. Seeding it to
        // "now" preserves configured order during warmup; a genuinely slow preferred
        // node is still demoted by its EWMA score (not by epoch-zero exploration),
        // and idle nodes are still re-probed once LATENCY_REPROBE_MS has truly elapsed.
        lastProbeAt: Date.now(),
        apiLatency: new Map()
      }
      this.health.set(node, h)
    }
    return h
  }

  recordSuccess(node: string, api?: string, durationMs?: number, profileKey?: string): void {
    const h = this.getOrCreate(node)
    h.consecutiveFailures = 0
    // A success means the node recovered — clear the escalation streak so the next
    // throttle starts from the base cooldown. We deliberately do NOT clear an active
    // rateLimitedUntil window here: under concurrency a success from a request that was
    // already in flight can resolve *after* another request recorded a fresh 429
    // Retry-After, and erasing the window would put a just-throttled node back into
    // rotation early. The window expires on its own (short for header-less; the server's
    // value for an explicit Retry-After).
    h.rateLimitStreak = 0
    if (api) {
      // A successful API call clears that API's failure counter — but never an
      // ACTIVE defective-response cooldown: the "success" may itself be an
      // unvalidated read from the same lying node (validated calls are the
      // minority of traffic), and re-admitting it early defeats the decisive
      // penalty. That window expires on its own, like rateLimitedUntil above.
      const apiFail = h.apiFailures.get(api)
      if (!apiFail || !(apiFail.defective && apiFail.cooldownUntil > Date.now())) {
        h.apiFailures.delete(api)
      }
    }
    if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
      // Latency profiles use the finest key available (full method / endpoint
      // template); the API prefix is only a fallback so bare callers still
      // profile SOMETHING. Failure state above stays per-API on purpose.
      this.recordLatency(h, durationMs, profileKey ?? api)
    }
  }

  /**
   * Record a *slow* failed call as a latency signal. The failure counters are
   * updated separately (recordFailure/recordError); this only feeds the EWMA so a
   * node that returns 200-but-too-slow, times out, or returns a slow 5xx is ranked
   * on its real slowness. Callers pass the MEASURED elapsed ms and only call this
   * when the call was genuinely slow (≥ LATENCY_SLOW_FAILURE_MS) — an instant
   * connection failure (a *down* node) must NOT look "slow".
   */
  recordSlowFailure(node: string, durationMs: number, profileKey?: string): void {
    if (!Number.isFinite(durationMs) || durationMs < LATENCY_SLOW_FAILURE_MS) return
    this.recordLatency(this.getOrCreate(node), durationMs, profileKey)
  }

  /**
   * Usable latency profile (EWMA ms), or `undefined` while unproven or stale.
   * With a `profileKey` (full RPC method / REST api+endpoint template),
   * returns that (node, key) profile ONLY — deliberately no fallback to the
   * mixed global profile, because an average dominated by cheap calls is the
   * wrong deadline baseline for a heavy method (that fallback is exactly the
   * "2s window starves get_account_history" failure mode). Without a key,
   * returns the global ranking profile. Both follow the same "profiled and
   * fresh" gate as the ranker.
   * @internal
   */
  getUsableLatencyMs(node: string, profileKey?: string): number | undefined {
    const h = this.health.get(node)
    if (!h) return undefined
    const now = Date.now()
    if (profileKey !== undefined) {
      const p = h.apiLatency.get(profileKey)
      return p &&
        p.sampleCount >= LATENCY_MIN_SAMPLES &&
        now - p.updatedAt <= LATENCY_MAX_AGE_MS
        ? p.ewmaMs
        : undefined
    }
    return this.isLatencyUsable(h, now) ? h.ewmaLatencyMs : undefined
  }

  /**
   * Censored latency sample for a request that was ABORTED because a hedge
   * completed first while it was still in flight. The elapsed-at-abort is a
   * *lower bound* on the true latency, so folding it in can only move the
   * node's EWMA toward the truth, never below it — which is what lets repeated
   * hedge-wins reorder the pool. Deliberately does NOT touch the failure
   * counters or rate-limit state: the node returned no error, it was merely
   * slow, and treating cancellation as failure would flap `isNodeHealthy`.
   * Callers must NOT record this for a primary that already settled on its own
   * (its outcome was recorded normally; a second sample would be fabricated).
   * Bypasses the `recordSlowFailure` 2s floor (a hedge can win well below it).
   * By construction the elapsed is ≥ the hedge delay, so only a degenerate
   * near-zero epsilon needs rejecting — anything under one LAN round trip is
   * noise, not a latency measurement.
   * @internal
   */
  recordCensoredLatency(node: string, elapsedMs: number, profileKey?: string): void {
    if (!Number.isFinite(elapsedMs) || elapsedMs < 50) return
    this.recordLatency(this.getOrCreate(node), elapsedMs, profileKey)
  }

  /**
   * Fold a latency sample into the node's global EWMA (warmup + usability
   * bookkeeping) and, when a profile key is given, into that (node, key)
   * profile — the global one ranks nodes, the keyed one calibrates deadlines.
   */
  private recordLatency(h: NodeHealth, durationMs: number, profileKey?: string): void {
    const now = Date.now()
    // A profile older than the usable window starts fresh, so an idled process
    // re-learns from scratch rather than ranking on hour-old data. Every keyed
    // profile shares this clock (each sample updates both), so global-stale
    // implies every keyed profile is stale too — clear the map rather than
    // leave never-again-read tombstone entries for the life of the process.
    if (h.latencyUpdatedAt > 0 && now - h.latencyUpdatedAt > LATENCY_MAX_AGE_MS) {
      h.ewmaLatencyMs = undefined
      h.latencySampleCount = 0
      h.apiLatency.clear()
    }
    h.ewmaLatencyMs =
      h.ewmaLatencyMs === undefined
        ? durationMs
        : LATENCY_EWMA_ALPHA * durationMs + (1 - LATENCY_EWMA_ALPHA) * h.ewmaLatencyMs
    h.latencySampleCount++
    h.latencyUpdatedAt = now

    if (profileKey !== undefined) {
      const p = h.apiLatency.get(profileKey)
      if (!p || now - p.updatedAt > LATENCY_MAX_AGE_MS) {
        h.apiLatency.set(profileKey, { ewmaMs: durationMs, sampleCount: 1, updatedAt: now })
      } else {
        p.ewmaMs = LATENCY_EWMA_ALPHA * durationMs + (1 - LATENCY_EWMA_ALPHA) * p.ewmaMs
        p.sampleCount++
        p.updatedAt = now
      }
    }
  }

  recordFailure(node: string, api?: string): void {
    const h = this.getOrCreate(node)
    if (api) {
      // API-specific failure: only update the per-API tracker.
      // This prevents e.g. 3 rc_api failures from marking the node
      // globally unhealthy for condenser_api too.
      const now = Date.now()
      const existing: {
        count: number
        cooldownUntil: number
        lastFailureTime: number
        defective?: boolean
      } = h.apiFailures.get(api) ?? { count: 0, cooldownUntil: 0, lastFailureTime: 0 }
      // Reset counter if previous cooldown expired OR last failure was >30s ago
      // (avoids sticky penalties from sparse failures hours apart)
      if (
        (existing.cooldownUntil > 0 && existing.cooldownUntil <= now) ||
        (existing.lastFailureTime > 0 && now - existing.lastFailureTime > 30_000)
      ) {
        existing.count = 0
        existing.cooldownUntil = 0
      }
      existing.count++
      existing.lastFailureTime = now
      if (existing.count >= MAX_API_FAILURES_BEFORE_COOLDOWN) {
        existing.cooldownUntil = now + API_COOLDOWN_MS
      }
      h.apiFailures.set(api, existing)
    } else {
      // Transport-level failure (no specific API): update global counter
      h.consecutiveFailures++
      h.lastFailureTime = Date.now()
    }
  }

  /**
   * A response that failed the caller's payload validation is a decisive,
   * reproducible node fault — the node answered 200 with data the caller KNOWS
   * to be impossible — so it trips the per-API cooldown immediately instead of
   * accruing ordinary strikes. Deliberately its own method rather than
   * recordFailure × N: ordinary strikes are cleared by any success, and a
   * top-ranked lying node keeps recording successes on the unvalidated calls
   * between probes, which would reset its strikes forever and keep it in
   * rotation (observed live). Scope stays per-API: the node may be perfectly
   * healthy for its other API families.
   */
  recordDefectiveResponse(node: string, api: string): void {
    const h = this.getOrCreate(node)
    const now = Date.now()
    const existing: {
      count: number
      cooldownUntil: number
      lastFailureTime: number
      defective?: boolean
    } = h.apiFailures.get(api) ?? { count: 0, cooldownUntil: 0, lastFailureTime: 0 }
    existing.count = Math.max(existing.count + 1, MAX_API_FAILURES_BEFORE_COOLDOWN)
    existing.lastFailureTime = now
    existing.cooldownUntil = now + API_COOLDOWN_MS
    existing.defective = true
    h.apiFailures.set(api, existing)
  }

  /**
   * Cool down a rate-limited node. Honors an explicit server `Retry-After`
   * (`retryAfterMs`) exactly — the server told us when to return. With no usable
   * header, applies escalating backoff: BASE, 2×BASE, 4×BASE … capped at
   * RATE_LIMIT_MAX_MS, indexed by the node's consecutive-429 streak (reset by a
   * success or after RATE_LIMIT_STREAK_RESET_MS of quiet). This stops a throttled
   * public node from being re-admitted every 10s and re-hammered under sustained
   * load, which matters most when the fleet's own unlimited node is removed.
   */
  recordRateLimit(node: string, retryAfterMs?: number): void {
    const h = this.getOrCreate(node)
    const now = Date.now()
    // Expire a stale streak so an occasional throttle hours apart doesn't compound.
    if (h.rateLimitStreak > 0 && now - h.lastRateLimitAt > RATE_LIMIT_STREAK_RESET_MS) {
      h.rateLimitStreak = 0
    }
    const hasHeader = typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0
    const cooldown = hasHeader
      ? retryAfterMs!
      : Math.min(RATE_LIMIT_BASE_MS * 2 ** h.rateLimitStreak, RATE_LIMIT_MAX_MS)
    // Only a header-less 429 advances the escalation streak — an explicit Retry-After is
    // honored exactly and must not compound the header-less backoff (else several
    // Retry-After 429s would push a later header-less 429 straight to the 60s cap).
    if (!hasHeader) h.rateLimitStreak++
    h.lastRateLimitAt = now
    // Explicit Retry-After is honored exactly (the server's current instruction). A
    // header-less cooldown may only move the window FORWARD — it must never truncate a
    // longer window already set, e.g. a node parked for an hour by an explicit
    // Retry-After that is later retried as a last resort and returns a header-less 429
    // must not have its 1h window cut down to the 10s base.
    h.rateLimitedUntil = hasHeader
      ? now + cooldown
      : Math.max(h.rateLimitedUntil, now + cooldown)
    h.consecutiveFailures++
    h.lastFailureTime = now
  }

  /** Whether the node is inside a rate-limit park right now, however it was set. */
  isRateLimited(node: string): boolean {
    return (this.health.get(node)?.rateLimitedUntil ?? 0) > Date.now()
  }

  /**
   * Keep a node out of the healthy order for `ms`, on another client's word (the
   * server proxy, which talks to the same nodes from the same address and has
   * just seen this one throttle or fail). Extend-only, and no failure is counted:
   * nothing went wrong on THIS client's own calls to the node.
   */
  recordExternalPark(node: string, ms: number): void {
    if (!Number.isFinite(ms) || ms <= 0) return
    const h = this.getOrCreate(node)
    h.rateLimitedUntil = Math.max(h.rateLimitedUntil, Date.now() + ms)
  }

  /** Record an observed head_block_number for this node. */
  recordHeadBlock(node: string, blockNum: number): void {
    if (!blockNum || !Number.isFinite(blockNum)) return
    const h = this.getOrCreate(node)
    h.headBlock = blockNum
    h.headBlockUpdatedAt = Date.now()
  }

  /**
   * Consensus head block from recent observations. Uses the median rather than the
   * max to prevent a single bad/misconfigured node from poisoning the reference.
   * A node reporting an inflated head_block won't affect the median unless the
   * majority of nodes agree on that range.
   */
  private consensusHeadBlock(): number {
    const now = Date.now()
    const recent: number[] = []
    for (const h of this.health.values()) {
      if (h.headBlock > 0 && now - h.headBlockUpdatedAt <= HEAD_BLOCK_MAX_AGE_MS) {
        recent.push(h.headBlock)
      }
    }
    if (recent.length < 2) return 0 // Need at least 2 observations to compare
    recent.sort((a, b) => a - b)
    // Median: for even length, use the lower-middle value (conservative)
    return recent[Math.floor((recent.length - 1) / 2)]
  }

  /** True if this node is healthy (globally and for the given API if provided). */
  isNodeHealthy(node: string, api?: string): boolean {
    const h = this.health.get(node)
    if (!h) return true // unknown nodes assumed healthy
    const now = Date.now()

    // Rate-limited and cooldown hasn't expired
    if (h.rateLimitedUntil > now) return false

    // Too many consecutive failures within the last 30 seconds
    if (h.consecutiveFailures >= 3 && now - h.lastFailureTime < 30_000) return false

    // Per-API cooldown: node may be healthy overall but missing this API plugin
    if (api) {
      const apiFail = h.apiFailures.get(api)
      if (apiFail && apiFail.cooldownUntil > now) return false
    }

    // Head-block staleness: deprioritize nodes lagging behind the consensus head
    const best = this.consensusHeadBlock()
    if (
      best > 0 &&
      h.headBlock > 0 &&
      now - h.headBlockUpdatedAt <= HEAD_BLOCK_MAX_AGE_MS &&
      best - h.headBlock > STALE_BLOCK_THRESHOLD
    ) {
      return false
    }

    return true
  }

  /**
   * Order nodes best-first: healthy nodes sorted by adaptive latency score, then
   * unhealthy nodes appended. Capability / staleness / rate-limit filtering stays in
   * `isNodeHealthy` and is unchanged — latency only reorders WITHIN the healthy set,
   * and only WITHIN the array it is handed (so it never leaves the configured list).
   *
   * One ordering per pass MAY promote a healthy node overdue for a re-probe (never
   * sampled, or not sampled within LATENCY_REPROBE_MS) to the front — single-flight
   * via `lastProbeAt`. This is what lets a demoted node climb back when it recovers,
   * and profiles a node that organic traffic (always served by a faster peer) never
   * reaches. Cold start: with no profiles, every node scores the neutral prior and the
   * stable config-index tiebreak yields the original order — i.e. today's behavior.
   */
  getOrderedNodes(nodes: string[], api?: string): string[] {
    const healthy: string[] = []
    const unhealthy: string[] = []
    for (const node of nodes) {
      if (this.isNodeHealthy(node, api)) {
        healthy.push(node)
      } else {
        unhealthy.push(node)
      }
    }
    if (healthy.length <= 1) {
      return [...healthy, ...unhealthy]
    }
    const now = Date.now()
    // Every score in THIS pass falls back to config index on ties → a total,
    // transitive order with no memo (so no stale-denominator inversions).
    const ordered = healthy
      .map((node, i) => ({ node, i, score: this.scoreNode(node, now) }))
      .sort((a, b) => a.score - b.score || a.i - b.i)
      .map((d) => d.node)
    const probe = this.pickReprobeCandidate(healthy, now)
    if (probe && ordered[0] !== probe) {
      return [probe, ...ordered.filter((n) => n !== probe), ...unhealthy]
    }
    return [...ordered, ...unhealthy]
  }

  /** A node's latency is usable for ranking only if profiled (≥ MIN_SAMPLES) and fresh. */
  private isLatencyUsable(h: NodeHealth | undefined, now: number): boolean {
    return (
      !!h &&
      h.ewmaLatencyMs !== undefined &&
      h.latencySampleCount >= LATENCY_MIN_SAMPLES &&
      now - h.latencyUpdatedAt <= LATENCY_MAX_AGE_MS
    )
  }

  /**
   * Ranking score (lower = better). Unproven/warming nodes get a fixed neutral prior
   * so they sit ahead of a proven-slow node but behind a proven-fast one, and make at
   * most one rank transition when they cross MIN_SAMPLES (no churn).
   */
  private scoreNode(node: string, now: number): number {
    const h = this.health.get(node)
    if (!this.isLatencyUsable(h, now)) return LATENCY_UNPROVEN_PRIOR_MS
    return h!.ewmaLatencyMs!
  }

  /**
   * At most one healthy node overdue for an exploratory re-probe: never sampled, or
   * neither sampled nor re-probed within LATENCY_REPROBE_MS. Returns the stalest such
   * node and stamps `lastProbeAt` to single-flight it against concurrent orderings.
   *
   * Note: `getOrCreate` here materializes a health entry per node in the passed list.
   * The node list (`config.nodes`/`restNodes`) is treated as effectively static — set
   * once via `setNodes` — so the map is bounded. If a host is ever removed from the
   * list at runtime its stale entry is simply ignored (never re-surfaced) and is a
   * negligible, bounded amount of memory.
   */
  private pickReprobeCandidate(healthy: string[], now: number): string | undefined {
    const threshold = now - LATENCY_REPROBE_MS
    let cand: string | undefined
    let candTouch = Infinity
    for (const n of healthy) {
      const h = this.getOrCreate(n)
      const touch = Math.max(h.latencyUpdatedAt, h.lastProbeAt)
      if (touch <= threshold && touch < candTouch) {
        cand = n
        candTouch = touch
      }
    }
    if (cand) this.getOrCreate(cand).lastProbeAt = now
    return cand
  }
}

// Exported for the co-located specs only (asserting the call sites' effect on
// health). Not re-exported by hive-tx/index.ts, so NOT part of the public API.
// @internal
export const rpcHealthTracker = new NodeHealthTracker()
// @internal
export const restHealthTracker = new NodeHealthTracker()

// ── Hedged-request budget ────────────────────────────────────────────────────

/**
 * Token bucket bounding hedged (duplicated) read requests to a fraction of
 * overall traffic. A hedge spends 1 token; every un-hedged success refills
 * `config.resilience.hedgeRefillPerSuccess` (default 0.1 ⇒ steady-state hedge
 * rate ≤ ~9% of successful traffic, with bursts up to `hedgeBucketCapacity`).
 * The self-limiting property this buys: under pool-wide slowness nearly every
 * request wants to hedge while successes (the refills) stagnate, so the bucket
 * drains and hedging auto-disables instead of doubling load into public-node
 * rate limits — the standard hedged-request guard (cf. gRPC's hedging throttle;
 * Dean & Barroso, "The Tail at Scale"). One instance per process shared across
 * concurrent calls; plain synchronous mutation is race-free on the JS event
 * loop. Reads config live so runtime tuning via `setResilience` applies.
 * @internal Exported for testing only.
 */
export class HedgeBudget {
  private tokens = config.resilience.hedgeBucketCapacity

  trySpend(): boolean {
    this.clamp()
    // Epsilon guards fractional-refill float accumulation (10 × 0.1 < 1 in FP64).
    if (this.tokens >= 1 - 1e-9) {
      this.tokens -= 1
      return true
    }
    return false
  }

  refill(): void {
    this.clamp()
    this.tokens = Math.min(
      config.resilience.hedgeBucketCapacity,
      this.tokens + config.resilience.hedgeRefillPerSuccess
    )
  }

  /** Capacity may be lowered at runtime; never let stored tokens exceed it. */
  private clamp(): void {
    if (this.tokens > config.resilience.hedgeBucketCapacity) {
      this.tokens = config.resilience.hedgeBucketCapacity
    }
  }

  /** @internal test hook */
  get available(): number {
    return this.tokens
  }

  /** @internal test hook */
  reset(tokens = config.resilience.hedgeBucketCapacity): void {
    this.tokens = tokens
  }
}

// @internal — exported for the co-located spec only, like the trackers above.
export const rpcHedgeBudget = new HedgeBudget()

/**
 * Per-attempt timeout for a read call. A node profiled for THIS profile key
 * (full RPC method / REST api+endpoint template) is given `factor × EWMA` —
 * floored (≥2s) so a moderate spike on a fast call is not cut off, and capped
 * at the caller's ceiling so this can only ever *shorten* the wait. The
 * effect: a node running far above its own baseline for this exact kind of
 * call is abandoned early and failover starts in seconds instead of the full
 * fixed window.
 *
 * Two deliberate exclusions:
 * - `explicit` callers (who passed a timeout argument) keep exactly what they
 *   asked for — the documented meaning of the parameter is preserved, and a
 *   consumer who knows their call is heavy is never second-guessed.
 * - The profile is per (node, full method) with NO fallback to the node's
 *   mixed global EWMA or even the API-prefix average: a baseline dominated by
 *   cheap `condenser_api.get_accounts` calls must not set the deadline for a
 *   heavy `condenser_api.get_account_history`. An unprofiled (node, method)
 *   pair keeps the caller's timeout unchanged (cold start == old behavior).
 */
function adaptiveAttemptTimeout(
  tracker: NodeHealthTracker,
  node: string,
  profileKey: string,
  callerTimeout: number,
  explicit: boolean
): number {
  const r = config.resilience
  if (!r.adaptiveTimeout || explicit) return callerTimeout
  const ewma = tracker.getUsableLatencyMs(node, profileKey)
  if (ewma === undefined) return callerTimeout
  // EWMAs are fractional, but the result feeds AbortSignal.timeout(), which
  // Node rejects with ERR_OUT_OF_RANGE for non-integer delays (browsers coerce).
  return Math.ceil(
    Math.min(callerTimeout, Math.max(r.adaptiveTimeoutFloorMs, r.adaptiveTimeoutFactor * ewma))
  )
}

// ── Internal helpers ────────────────────────────────────────────────────────

/** Record a caught error on the health tracker (handles NodeError to avoid double-counting). */
function recordError(tracker: NodeHealthTracker, node: string, e: any, api?: string): void {
  if (e instanceof NodeError) {
    if (e.isRateLimit) {
      // 0 → no usable Retry-After → let recordRateLimit apply escalating backoff.
      tracker.recordRateLimit(node, e.rateLimitMs || undefined)
    } else if (e.nodeWide) {
      tracker.recordFailure(node)
    } else {
      tracker.recordFailure(node, api)
    }
  } else if (e instanceof RPCError) {
    // RPC-level errors are API-specific (e.g., disabled API)
    tracker.recordFailure(node, api)
  } else {
    // Transport-level failures (DNS, TLS, timeout) affect the whole node
    tracker.recordFailure(node)
  }
}

/**
 * Passively extract head_block_number from known RPC responses
 * (e.g. `condenser_api.get_dynamic_global_properties`, `database_api.get_dynamic_global_properties`).
 * Silently ignores responses without that shape.
 */
function tryRecordHeadBlock(
  tracker: NodeHealthTracker,
  node: string,
  method: string,
  result: any
): void {
  if (!result || typeof result !== 'object') return
  if (!method.includes('get_dynamic_global_properties')) return
  const block = (result as any).head_block_number
  if (typeof block === 'number') {
    tracker.recordHeadBlock(node, block)
  }
}

// ── AbortSignal helpers (browser fallbacks) ─────────────────────────────────

/**
 * Build a TimeoutError "reason" for an aborted signal.
 * Prefers the standard `DOMException` when available. Runtimes that ship
 * `AbortController` without `DOMException` (notably React Native / Hermes,
 * old Node < 17) fall back to a plain Error tagged with `name: 'TimeoutError'`
 * — which is what consumers actually check on `signal.reason`.
 */
function createTimeoutReason(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted due to timeout', 'TimeoutError')
  }
  const err = new Error('The operation was aborted due to timeout')
  err.name = 'TimeoutError'
  return err
}

/** AbortSignal.timeout polyfill for pre-Chrome 103 / pre-Safari 16.4.
 *  Returns { signal, cleanup } — caller must invoke cleanup() on success
 *  to clear the dangling timer. */
function createTimeoutSignal(ms: number): { signal: AbortSignal; cleanup: () => void } {
  // Node's AbortSignal.timeout throws ERR_OUT_OF_RANGE on fractional delays
  // (browsers coerce them), so guard every caller here.
  ms = Math.ceil(ms)
  if (typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), cleanup: () => {} }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(createTimeoutReason()), ms)
  return { signal: controller.signal, cleanup: () => clearTimeout(timer) }
}

/** AbortSignal.any polyfill for pre-Chrome 116 / pre-Safari 17.4.
 *  Returns { signal, cleanup } — caller must invoke cleanup() on success
 *  to remove listeners from the input signals (prevents leaks when the
 *  same long-lived signal is reused across many callRPC invocations). */
function mergeSignals(
  primary: AbortSignal,
  secondary?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  if (!secondary) return { signal: primary, cleanup: () => {} }
  if (typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([primary, secondary]), cleanup: () => {} }
  }
  // Fallback: controller that aborts with the winning signal's reason
  const controller = new AbortController()
  if (primary.aborted) {
    controller.abort(primary.reason)
    return { signal: controller.signal, cleanup: () => {} }
  }
  if (secondary.aborted) {
    controller.abort(secondary.reason)
    return { signal: controller.signal, cleanup: () => {} }
  }

  const onPrimaryAbort = () => controller.abort(primary.reason)
  const onSecondaryAbort = () => controller.abort(secondary.reason)
  primary.addEventListener('abort', onPrimaryAbort, { once: true })
  secondary.addEventListener('abort', onSecondaryAbort, { once: true })

  const cleanup = () => {
    primary.removeEventListener('abort', onPrimaryAbort)
    secondary.removeEventListener('abort', onSecondaryAbort)
  }
  return { signal: controller.signal, cleanup }
}

/**
 * Low-level JSON-RPC call to a single node. No failover.
 * Throws RPCError for blockchain rejections, NodeError for HTTP 429/5xx,
 * and generic Error for other transport failures.
 * @param shouldRetry - If true, retries once on the same node for transient errors.
 */
const jsonRPCCall = async (
  url: string,
  method: string,
  params: any,
  timeout = config.timeout,
  shouldRetry = false,
  externalSignal?: AbortSignal
) => {
  const id = Math.floor(Math.random() * 100_000_000)
  const body = {
    jsonrpc: '2.0',
    method,
    params,
    id
  }
  // Merge the per-call timeout with any external abort signal (e.g., SSR
  // request cancellation). Either one firing cancels the fetch.
  // Fallbacks for browsers without AbortSignal.timeout (pre-Chrome 103)
  // or AbortSignal.any (pre-Chrome 116).
  const { signal: tSignal, cleanup: cleanupTimeout } = createTimeoutSignal(timeout)
  const { signal, cleanup: cleanupMerge } = mergeSignals(tSignal, externalSignal)
  const cleanup = () => {
    cleanupTimeout()
    cleanupMerge()
  }

  let sent = false
  let outcome: keyof NodeCallCount = 'failed'
  try {
    // Counted once, in `finally`: `ok` only once a well-formed reply has been
    // read, so a 200 whose body stalls or does not parse counts as failed.
    sent = true
    const res = await fetch(url, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...serverIdentityHeaders() },
      signal
    })
    if (res.status === 429) outcome = 'rateLimited'

    // Handle HTTP-level errors before parsing JSON.
    // Throw NodeError so callers can record health exactly once.
    if (res.status === 429) {
      throw new NodeError(url, `HTTP 429 Rate Limited`, {
        rateLimitMs: parseRetryAfterMs(res.headers.get('Retry-After')),
        isRateLimit: true
      })
    }
    // Any other 5xx is a node-level failure. Common cases:
    //   502 Bad Gateway       — upstream HAF/jussi down
    //   503 Service Unavail   — node draining / maintenance
    //   504 Gateway Timeout   — slow upstream
    //   520-530               — Cloudflare interstitials (1033 tunnel error → 530)
    // Without this branch, the HTML error-page body would fall into res.json()
    // and throw a generic SyntaxError downstream, making failover guess at
    // whether the request reached the node.
    if (res.status >= 500 && res.status < 600) {
      throw new NodeError(url, `HTTP ${res.status} from ${url}`)
    }
    let result: CallResponse
    if (res.ok) {
      result = (await res.json()) as CallResponse
    } else {
      // Any other non-OK status is either a JSON-RPC reply to this request
      // (handled below like any other) or a proxy in front of the node
      // refusing it (a 403/413 with a text or non-RPC body). The latter is not
      // a chain verdict: fail over with the status in the message instead of a
      // JSON parse error or "JSONRPC id mismatch".
      let parsed: any
      try {
        parsed = JSON.parse(await res.text())
      } catch {
        parsed = undefined
      }
      if (parsed?.jsonrpc !== '2.0' || parsed?.id !== id) {
        throw new NodeError(url, `HTTP ${res.status} from ${url}`, { nodeWide: true })
      }
      result = parsed
    }
    if (
      !result ||
      typeof result.id === 'undefined' ||
      result.id !== id ||
      result.jsonrpc !== '2.0'
    ) {
      throw new Error('JSONRPC id mismatch')
    }
    // A well-formed reply to this request: answered, an RPC error included.
    outcome = 'ok'
    if ('result' in result) {
      return result.result
    }
    if ('error' in result) {
      const e = result.error
      if ('message' in e && 'code' in e) {
        throw new RPCError(e)
      }
      throw result.error
    }
    // No result and no error?
    throw result
  } catch (e) {
    if (e instanceof RPCError) {
      throw e
    }
    // NodeError should not be retried on the same node - it's an HTTP status issue
    if (e instanceof NodeError) {
      throw e
    }
    if (externalSignal?.aborted) {
      throw e
    }
    if (shouldRetry) {
      return jsonRPCCall(url, method, params, timeout, false, externalSignal)
    }
    throw e
  } finally {
    if (sent) countNodeCall(url, outcome)
    cleanup()
  }
}

/** Small jitter delay between failover attempts to prevent thundering herd. */
function jitterDelay(): Promise<void> {
  return sleep(50 + Math.random() * 50)
}

// ── Hedged read attempt ─────────────────────────────────────────────────────

/**
 * One hedged READ attempt: start the primary node, and if it is still pending
 * after `max(hedgeDelayFloorMs, hedgeDelayFactor × primary EWMA)`, race a
 * duplicate against the next healthy untried node. First success wins and the
 * loser is aborted. Resolution rules (mirroring the sequential path exactly):
 *
 * - External abort (caller cancelled): reject immediately, record nothing.
 * - Authoritative RPCError (non-node-level blockchain rejection) from either
 *   leg: an answer, not a fault — abort the other leg, reject immediately.
 * - Failover-class failure: record health for that leg (recordError +
 *   recordSlowFailure — identical to the sequential catch); if the other leg
 *   is still running, keep waiting on it; when both have failed, reject with
 *   the last error so the outer loop continues its normal failover.
 * - Primary fails BEFORE the hedge fires: reject immediately (plain failover —
 *   hedging only ever races slowness, never a node that failed fast).
 *
 * Health/budget bookkeeping on a win: winner records a normal success sample;
 * if the hedge won, the primary gets a censored latency sample (elapsed at
 * abort — a lower bound on its true latency) so repeated hedge-wins reorder
 * the pool; if the primary won without the hedge ever firing, the budget
 * refills. An aborted hedge leg records nothing (it was never given a fair
 * run). Broadcasts NEVER go through this path (double-broadcast risk) — it is
 * wired into `callRPC` only.
 */
function hedgedRpcAttempt<T>(opts: {
  /** Profile key for deadlines and latency samples: the primary method. */
  method: string
  call: RpcCallSpec
  /** Per-node fallback method, decided independently by each leg's node. */
  fallback?: RpcCallSpec
  api: string
  primary: string
  /**
   * Pre-selected healthy untried peers (up to a few, in rank order). The
   * actual hedge target is drawn uniformly at random at FIRE time: with many
   * concurrent callers behind one origin IP, always duplicating to the single
   * next-ranked node would concentrate the whole hedge stream on it and could
   * trip its per-IP rate limit — spreading over the top candidates keeps the
   * same budget bound without a single-target hotspot. Marked tried only if
   * the hedge actually fires.
   */
  hedgePool: string[]
  callerTimeout: number
  /** Caller passed an explicit timeout — adaptive shortening is disabled. */
  explicitTimeout: boolean
  /** The call's wall-clock deadline: a hedge must not START past it (it would
   *  be a brand-new request the outer loop itself would refuse to start). */
  deadlineAt: number
  externalSignal?: AbortSignal
  /** Lets the outer loop add the hedge node to its tried-set at fire time. */
  onHedgeFired: (node: string) => void
  /** Caller-supplied payload validation — see callRPC's `validate` param. */
  validate?: (result: unknown) => boolean
}): Promise<RpcFallbackResult<T> & { node: string }> {
  const {
    method,
    call,
    fallback,
    api,
    primary,
    hedgePool,
    callerTimeout,
    explicitTimeout,
    deadlineAt,
    externalSignal,
    onHedgeFired,
    validate
  } = opts
  return new Promise<RpcFallbackResult<T> & { node: string }>((resolve, reject) => {
    let done = false
    let pendingLegs = 0
    let hedgeFired = false
    /** The primary settled on its own (success OR failure). A censored latency
     *  sample is only valid for a primary that was still in flight when the
     *  hedge won — recording one after the primary already failed would
     *  fabricate a second sample for a request whose outcome was recorded. */
    let primarySettled = false
    let lastError: any
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined
    let primaryStart = 0
    const controllers: AbortController[] = []

    /** Settle exactly once: clear the timer, abort every other in-flight leg
     *  (their rejections land behind the `done` guard and are dropped). */
    const finish = (settle: () => void) => {
      if (done) return
      done = true
      if (hedgeTimer !== undefined) {
        clearTimeout(hedgeTimer)
        hedgeTimer = undefined
      }
      for (const c of controllers) {
        if (!c.signal.aborted) c.abort()
      }
      settle()
    }

    const startLeg = (node: string, isHedge: boolean) => {
      pendingLegs++
      const controller = new AbortController()
      controllers.push(controller)
      // Merge our cancellation handle with the caller's signal; jsonRPCCall
      // merges the result with its own per-attempt timeout signal.
      const merged = mergeSignals(controller.signal, externalSignal)
      const legTimeout = adaptiveAttemptTimeout(
        rpcHealthTracker,
        node,
        profileKeyFor(node, call, fallback),
        callerTimeout,
        explicitTimeout
      )
      const start = Date.now()
      if (!isHedge) primaryStart = start
      nodeRpcCall<T>(node, call, fallback, legTimeout, merged.signal)
        .then((answer) => {
          const res = answer.result
          merged.cleanup()
          pendingLegs--
          if (!isHedge) primarySettled = true
          if (done) return
          if (validate && !validate(res)) {
            // Well-formed envelope, impossible payload: a node fault the
            // HTTP/JSON-RPC layers cannot see. Same handling as the catch
            // path — record the fault against this node's API health, never
            // record a success for a lie, and let the other leg still win.
            rpcHealthTracker.recordDefectiveResponse(node, api)
            lastError = new Error(
              `[hive-tx] response validation failed for ${method} from ${node}`
            )
            if (!isHedge && !hedgeFired) {
              finish(() => reject(lastError))
              return
            }
            if (pendingLegs === 0) {
              finish(() => reject(lastError))
            }
            return
          }
          rpcHealthTracker.recordSuccess(node, api, Date.now() - answer.startedAt, answer.method)
          tryRecordHeadBlock(rpcHealthTracker, node, method, res)
          if (isHedge) {
            if (!primarySettled) {
              // Primary lost the race while still in flight: censored sample
              // (lower bound of its true latency) so the ranker learns without
              // marking it as failed. A primary that already failed was fully
              // recorded by its own catch — nothing more to record.
              rpcHealthTracker.recordCensoredLatency(
                primary,
                Date.now() - primaryStart,
                profileKeyFor(primary, call, fallback)
              )
            }
          } else if (!hedgeFired) {
            rpcHedgeBudget.refill()
          }
          finish(() => resolve({ result: answer.result, method: answer.method, node }))
        })
        .catch((e) => {
          merged.cleanup()
          pendingLegs--
          if (!isHedge) primarySettled = true
          if (done) return // aborted loser (or late settle) — already resolved
          if (externalSignal?.aborted) {
            // Caller cancelled — bail without recording (mirrors sequential path).
            finish(() => reject(e))
            return
          }
          if (e instanceof RPCError && !isNodeLevelRPCError(e.code, e.message)) {
            // Authoritative rejection: an answer, not a node fault.
            finish(() => reject(e))
            return
          }
          // Failover-class failure — record exactly as the sequential catch does.
          recordError(rpcHealthTracker, node, e, api)
          rpcHealthTracker.recordSlowFailure(node, Date.now() - start, profileKeyFor(node, call, fallback))
          lastError = e
          if (!isHedge && !hedgeFired) {
            // Primary failed fast, before the hedge delay: plain failover.
            finish(() => reject(e))
            return
          }
          if (pendingLegs === 0) {
            finish(() => reject(lastError))
          }
          // else: the other leg is still in flight and may still win.
        })
    }

    startLeg(primary, false)

    // Delay from the primary's per-method profile (the eligibility gate
    // ensured it is usable); a raced expiry just means the floor applies. It is
    // then clamped BELOW the primary's own attempt window: for a heavy API
    // (EWMA > window/hedgeDelayFactor) the un-clamped delay would land past
    // the primary's timeout-abort — which clears this timer — so hedging would
    // silently never fire for exactly the heavy tail it exists to protect.
    // Firing at ~80% of the window keeps the duplicate meaningful (it starts
    // while the primary is still allowed to win) for every profile shape.
    const primaryKey = profileKeyFor(primary, call, fallback)
    const ewma = rpcHealthTracker.getUsableLatencyMs(primary, primaryKey) ?? 0
    const primaryWindow = adaptiveAttemptTimeout(
      rpcHealthTracker,
      primary,
      primaryKey,
      callerTimeout,
      explicitTimeout
    )
    const delay = Math.min(
      Math.max(config.resilience.hedgeDelayFloorMs, config.resilience.hedgeDelayFactor * ewma),
      0.8 * primaryWindow
    )
    hedgeTimer = setTimeout(() => {
      hedgeTimer = undefined
      if (done || externalSignal?.aborted) return
      // Never START a duplicate past the call's wall-clock deadline — it would
      // extend the hold and spend a token on work the outer loop would refuse.
      if (Date.now() >= deadlineAt) return
      // Candidates were selected before the delay elapsed — re-check health at
      // fire time (one may have been rate-limited meanwhile) BEFORE spending a
      // token, so a stale pool costs nothing. Random draw spreads concurrent
      // callers' duplicates across the top candidates (see hedgePool doc).
      const live = hedgePool.filter((n) => rpcHealthTracker.isNodeHealthy(n, api))
      if (live.length === 0) return
      const target = live[Math.floor(Math.random() * live.length)]
      // Budget check at fire time, not arm time: only actual duplicates spend.
      if (!rpcHedgeBudget.trySpend()) return
      hedgeFired = true
      onHedgeFired(target)
      startLeg(target, true)
    }, delay)
  })
}

// ── Public API: callRPC ─────────────────────────────────────────────────────

/**
 * Makes API calls to Hive blockchain nodes with automatic retry and failover support.
 * Uses per-request retry counters, node health tracking, jitter between retries,
 * and HTTP status awareness (429 rate limiting, 503).
 *
 * If the current node fails, it will automatically try the next healthy node.
 * When all nodes have been tried, wraps around to give earlier nodes another chance
 * until the full retry budget (config.retry) is exhausted.
 * RPCErrors (valid blockchain rejections) are never retried.
 *
 * @param method - The API method name (e.g., 'condenser_api.get_accounts')
 * @param params - Parameters for the API method as array or object
 * @param timeout - Request timeout in milliseconds (default: config.timeout)
 * @param retry - Maximum number of retry attempts (default: config.retry). The
 *   wall-clock budget (`config.resilience.totalBudgetFactor` × timeout) may end
 *   the failover walk before the retry count is exhausted.
 * @param validate - Optional payload validation. Some nodes return a valid
 *   JSON-RPC envelope carrying an impossible payload (e.g. account rows with
 *   metadata fields stripped to ""), which no transport-level check can catch.
 *   When the callback returns false the response is treated as a node fault:
 *   recorded against that node's per-API health (repeat offenders get an API
 *   cooldown and are deprioritized) and the failover walk continues to the
 *   next node instead of returning the lie. Keep validators conservative —
 *   reject only payloads the caller KNOWS cannot be correct, or a strict
 *   validator turns every node's honest answer into a failover storm.
 * @returns Promise resolving to the API response
 * @throws {RPCError} On blockchain-level errors (bad params, missing authority, etc.)
 * @throws {Error} If all retry attempts fail
 *
 * @example
 * ```typescript
 * import { callRPC } from 'hive-tx'
 *
 * // Get account information
 * const accounts = await callRPC('condenser_api.get_accounts', [['alice']])
 *
 * // Custom timeout and retry settings
 * const data = await callRPC('condenser_api.get_content', ['alice', 'test-post'], 10_000, 5)
 * ```
 */
export const callRPC = async <T = any>(
  method: string,
  params: any[] | object = [],
  timeout?: number,
  retry = config.retry,
  signal?: AbortSignal,
  validate?: (result: unknown) => boolean
): Promise<T> => {
  const answer = await callRPCCore<T>({ method, params }, undefined, timeout, retry, signal, validate)
  return answer.result
}

/**
 * Options for `callRPCWithFallback`; the same knobs `callRPC` takes positionally.
 */
export interface CallRPCWithFallbackOptions {
  timeout?: number
  retry?: number
  signal?: AbortSignal
  validate?: (result: unknown) => boolean
  /**
   * Told which node produced the returned result (the read proxy's URL when
   * the proxy served it). Not called when the call throws. It does not change
   * what the call returns or throws: a caller uses it to leave that node out
   * of a follow-up check (a node that answered `null` because it lags).
   */
  onAnswer?: (node: string) => void
}

/**
 * A read with a per-node fallback method, for methods that only some nodes
 * serve yet (bridge `*_v2`, `bridge.list_votes`). Each node is asked for the
 * primary method unless it answered `unknown method` for it (or for another
 * method of the same family) within the last 30 minutes; such an answer
 * switches that node to the fallback on the spot (same node, same attempt,
 * within what is left of the attempt's timeout). It is never counted as a node
 * failure and never triggers failover. It starts no hedge of its own; the
 * extra round trip is ordinary time on that attempt, so a hedge that was
 * already due can still fire while it runs. Every other error behaves exactly
 * as in `callRPC`. The server read cache (`setServerRpcProxy`) is handled the
 * same way, and a plain 404 from it for the primary method means the cache
 * does not serve that method yet.
 *
 * Resolves with the result and the method that produced it. Callers that
 * parse the result must still go by its SHAPE: a cache in front of the nodes
 * may answer a primary request with the fallback's shape.
 *
 * @example
 * ```typescript
 * const { result, method } = await callRPCWithFallback(
 *   { method: 'bridge.get_post_v2', params: { author, permlink, observer } },
 *   { method: 'bridge.get_post', params: { author, permlink, observer } }
 * )
 * ```
 */
export const callRPCWithFallback = async <T = any>(
  primary: RpcCallSpec,
  fallback: RpcCallSpec,
  options: CallRPCWithFallbackOptions = {}
): Promise<RpcFallbackResult<T>> =>
  callRPCCore<T>(
    primary,
    fallback,
    options.timeout,
    options.retry ?? config.retry,
    options.signal,
    options.validate,
    options.onAnswer
  )

const callRPCCore = async <T = any>(
  primary: RpcCallSpec,
  fallback: RpcCallSpec | undefined,
  timeout: number | undefined,
  retry: number,
  signal?: AbortSignal,
  validate?: (result: unknown) => boolean,
  onAnswer?: (node: string) => void
): Promise<RpcFallbackResult<T>> => {
  const answered = (node: string) => {
    if (!onAnswer) return
    try {
      onAnswer(node)
    } catch {
      // An observer must not change the call's outcome.
    }
  }
  const method = primary.method
  if (!Array.isArray(config.nodes)) {
    throw new Error('config.nodes is not an array')
  }
  if (config.nodes.length === 0) {
    throw new Error('config.nodes is empty')
  }
  // An explicit timeout argument is authoritative: adaptive shortening only
  // applies to callers who left the window to the SDK (timeout === undefined),
  // so `callRPC(m, p, 10_000)` still means "give each attempt 10s" exactly.
  const explicitTimeout = timeout !== undefined
  const ceiling = timeout ?? config.timeout
  const api = apiOf(method)
  // Wall-clock budget across ALL failover attempts. Without it the worst case
  // is (retry+1) × timeout ≈ 30s — exactly the render pile-up this feature
  // exists to prevent — whenever the WHOLE pool is slow (adaptive timeouts
  // rise with the EWMAs and hedging self-throttles, both by design). The
  // deadline is checked before each new attempt AND before a hedge fires; an
  // in-flight attempt still finishes its own window, so the true ceiling is
  // deadline + one attempt window (up to ~2× the window if a hedge fired just
  // before the deadline and the attempt then waits out the hedge leg too).
  // Note this budget also bounds callers who passed an explicit `retry`: the
  // wall clock, not the attempt count, is the stronger promise here.
  // Server-side read-through proxy, when configured and the method is on its
  // allowlist: one call, and on any miss the node loop below runs unchanged.
  // It runs BEFORE the node deadline is taken, so a slow proxy costs its own
  // timeout and nothing of the failover budget the nodes get today.
  // Snapshot: the binding can be cleared by the host while this call awaits.
  const proxy = serverRpcProxy
  // The proxy is one more "node" for the method fallback: once it relayed an
  // `unknown method` for the primary, it is asked for the fallback directly.
  let proxySpec: RpcCallSpec | undefined = primary
  // After a RATELIMITED answer: the nodes it named as rate limiting. The
  // fallback below skips them while the tracker still has them parked (the
  // longer of this hint and any park already recorded): the proxy reached them
  // from this same address moments ago, so asking them again only draws the
  // same 429 and deepens the throttle. Any other miss (a relayed node error, a
  // timeout) falls back to every node as before.
  let proxyParked: ReadonlySet<string> = new Set()
  if (proxy && fallback && lacksMethod(proxy.url, primary.method)) proxySpec = fallback
  if (proxy && isNodeRuntime && proxySpec && proxy.methodSet.has(proxySpec.method)) {
    if (Date.now() < proxyOpenUntil) {
      rpcProxyStats.skipped++
    } else {
      while (proxySpec) {
        const spec: RpcCallSpec = proxySpec
        proxySpec = undefined
        try {
          const served = await proxyRpcCall<T>(proxy, spec.method, spec.params, ceiling, signal, validate)
          rpcProxyStats.served++
          proxyConsecutiveMisses = 0
          answered(proxy.url)
          return { result: served, method: spec.method }
        } catch (e: unknown) {
          if (signal?.aborted) throw e
          if (
            fallback &&
            spec === primary &&
            e instanceof ProxyMiss &&
            ((e.reason === 'rpcerror' && e.unknownMethod) || (e.reason === 'status' && e.notFound))
          ) {
            // The proxy's upstream lacks the primary (a relayed unknown-method
            // answer), or the proxy itself does not serve it yet (a plain 404:
            // a cache deployed before the method was added, or rolled back).
            // Same as a node saying so: not a miss, never toward the breaker;
            // ask the proxy for the fallback when it may serve it.
            markLacksMethod(proxy.url, primary.method)
            proxyConsecutiveMisses = 0
            if (proxy.methodSet.has(fallback.method)) {
              proxySpec = fallback
              continue
            }
          }
          if (e instanceof ProxyMiss && e.reason === 'ratelimited') proxyParked = e.parked
          rpcProxyStats.fallback++
          const reason: string = e instanceof ProxyMiss ? e.reason : 'transport'
          rpcProxyStats.fallbackByReason[reason] = (rpcProxyStats.fallbackByReason[reason] ?? 0) + 1
          if (reason === 'rpcerror' || reason === 'ratelimited' || reason === 'upstream') {
            // A relayed node error is a healthy proxy answer: it closes the
            // count like a served call. Crawler-made feed URLs produce these in
            // runs, and counting them opened the breaker on a working proxy.
            // Upstream throttling and upstream failure likewise: the proxy
            // answered correctly about its nodes.
            proxyConsecutiveMisses = 0
          } else if (++proxyConsecutiveMisses >= proxy.failureThreshold) {
            proxyOpenUntil = Date.now() + proxy.cooldownMs
            proxyConsecutiveMisses = 0
          }
        }
      }
    }
  }

  const deadline = Date.now() + config.resilience.totalBudgetFactor * ceiling

  // Track nodes tried in the current round. When all nodes have been tried,
  // clear the set to allow a second round (wrap-around) using the retry budget.
  const triedInRound = new Set<string>()
  let lastError: any

  for (let attempt = 0; attempt <= retry; attempt++) {
    if (attempt > 0 && Date.now() >= deadline) {
      break
    }
    // Re-evaluate node order each attempt so health changes are respected.
    // Pass api so nodes with an API-specific cooldown are deprioritized.
    const orderedNodes =
      proxyParked.size === 0
        ? rpcHealthTracker.getOrderedNodes(config.nodes, api)
        : rpcHealthTracker
            .getOrderedNodes(config.nodes, api)
            .filter((n) => !(proxyParked.has(n) && rpcHealthTracker.isRateLimited(n)))
    if (orderedNodes.length === 0) {
      // Every node this process would try is rate limiting this address right
      // now, per the proxy: fail now, as the nodes would, without sending them
      // another request.
      rpcProxyStats.parkedOut++
      throw lastError ?? new NodeError('', 'every node is out of rotation per the server proxy', { isRateLimit: true })
    }
    // Pick the healthiest untried node. If all tried, start a new round.
    let node = orderedNodes.find((n) => !triedInRound.has(n))
    if (!node) {
      triedInRound.clear()
      node = orderedNodes[0]
    }
    triedInRound.add(node)

    // Hedge eligibility for THIS attempt: opted in, the primary has a usable
    // latency profile for this exact method (so the hedge delay is grounded in
    // data — cold starts stay sequential), and healthy untried peers exist.
    // The profile is the one for the method THIS node will be asked.
    const nodeKey = profileKeyFor(node, primary, fallback)
    let hedgePool: string[] = []
    if (
      config.resilience.hedge &&
      rpcHealthTracker.getUsableLatencyMs(node, nodeKey) !== undefined
    ) {
      hedgePool = orderedNodes
        .filter((n) => !triedInRound.has(n) && rpcHealthTracker.isNodeHealthy(n, api))
        .slice(0, 3)
    }

    if (hedgePool.length > 0) {
      try {
        // All health/budget recording happens inside the hedged attempt —
        // the catch below must NOT record again (unlike the sequential path).
        const won = await hedgedRpcAttempt<T>({
          method,
          call: primary,
          fallback,
          api,
          primary: node,
          hedgePool,
          callerTimeout: ceiling,
          explicitTimeout,
          deadlineAt: deadline,
          externalSignal: signal,
          onHedgeFired: (n) => triedInRound.add(n),
          validate
        })
        answered(won.node)
        return { result: won.result, method: won.method }
      } catch (e: any) {
        if (e instanceof RPCError && !isNodeLevelRPCError(e.code, e.message)) {
          throw e
        }
        if (signal?.aborted) {
          throw e
        }
        lastError = e
        if (attempt < retry) {
          await jitterDelay()
        }
        continue
      }
    }

    const callStart = Date.now()
    try {
      const answer = await nodeRpcCall<T>(
        node,
        primary,
        fallback,
        adaptiveAttemptTimeout(rpcHealthTracker, node, nodeKey, ceiling, explicitTimeout),
        signal
      )
      const res = answer.result
      if (validate && !validate(res)) {
        // Well-formed envelope, impossible payload: a node fault the
        // HTTP/JSON-RPC layers cannot see. Count it against this node's API
        // health (never record a success or refill the hedge budget for a
        // lie) and fail over to the next node.
        rpcHealthTracker.recordDefectiveResponse(node, api)
        lastError = new Error(`[hive-tx] response validation failed for ${method} from ${node}`)
        if (attempt < retry) {
          await jitterDelay()
        }
        continue
      }
      rpcHealthTracker.recordSuccess(node, api, Date.now() - answer.startedAt, answer.method)
      // An un-hedged success is what earns hedge budget back (see HedgeBudget).
      rpcHedgeBudget.refill()
      tryRecordHeadBlock(rpcHealthTracker, node, method, res)
      answered(node)
      return { result: answer.result, method: answer.method }
    } catch (e: any) {
      // RPCErrors: distinguish node-level failures from genuine blockchain rejections.
      // Node-level errors (e.g. -32602 "Unable to parse endpoint data" from a sick
      // HAF/jussi backend) should failover; real rejections (bad params, missing
      // authority, etc.) propagate immediately.
      if (e instanceof RPCError) {
        if (!isNodeLevelRPCError(e.code, e.message)) {
          throw e
        }
        // Node-level RPC error — record failure and fall through to failover
      }
      // External abort — stop retrying immediately
      if (signal?.aborted) {
        throw e
      }
      recordError(rpcHealthTracker, node, e, api)
      // A genuinely slow failure (timeout/abort/slow-5xx) is also a latency signal so
      // a node that 200s-but-too-slow or aborts at the timeout is demoted by the
      // ranker, not only by the (transient) failure gate. Measured elapsed, never a
      // constant; recordSlowFailure ignores instant (down-node) failures.
      rpcHealthTracker.recordSlowFailure(node, Date.now() - callStart, nodeKey)
      lastError = e

      // Add jitter before trying next node
      if (attempt < retry) {
        await jitterDelay()
      }
    }
  }

  throw lastError
}

// ── Public API: callRPCBatch ────────────────────────────────────────────────

/** One answer of a batch: the result, or the node's error for that request. */
export type RpcBatchAnswer<T = any> = { result: T; error?: undefined } | { result?: undefined; error: RPCError | Error }

/**
 * Several reads in ONE HTTP request (a JSON-RPC batch array) to one node.
 * The batch fails over as a unit: an HTTP error, a transport failure or a
 * malformed answer moves the whole batch to the next healthy node, exactly
 * as `callRPC` moves one request. A JSON-RPC error for one request is that
 * request's answer (`{ error }`), not a node fault. Answers come back in the
 * order of `calls`. No server proxy and no hedging: this is for many small
 * reads a client issues at once (one vote lookup per card).
 */
export const callRPCBatch = async <T = any>(
  calls: RpcCallSpec[],
  options: { timeout?: number; retry?: number; signal?: AbortSignal } = {}
): Promise<RpcBatchAnswer<T>[]> => {
  if (calls.length === 0) return []
  if (!Array.isArray(config.nodes) || config.nodes.length === 0) {
    throw new Error('config.nodes is empty')
  }
  const api = apiOf(calls[0].method)
  const timeout = options.timeout ?? config.timeout
  const retry = options.retry ?? config.retry
  const signal = options.signal
  const deadline = Date.now() + config.resilience.totalBudgetFactor * timeout
  const triedInRound = new Set<string>()
  let lastError: unknown

  // Answers so far, and the requests still waiting for one. A request is
  // answered by a result or by an error that is about the REQUEST (an
  // application error such as an echoed assert). A node-level error, a
  // transport failure or a request the node never got to stays pending and
  // moves to the next node; answered requests are never sent again.
  const answers: Array<RpcBatchAnswer<T> | undefined> = new Array(calls.length)
  let pending = calls.map((_c, i) => i)

  for (let attempt = 0; attempt <= retry && pending.length > 0; attempt++) {
    if (attempt > 0 && Date.now() >= deadline) break
    const ordered = rpcHealthTracker.getOrderedNodes(config.nodes, api)
    let node = ordered.find((n) => !triedInRound.has(n))
    if (!node) {
      triedInRound.clear()
      node = ordered[0]
    }
    triedInRound.add(node)
    const start = Date.now()
    let nodeFault: unknown
    try {
      const got = await batchOnNode<T>(node, pending.map((i) => calls[i]), timeout, signal, deadline)
      const stillPending: number[] = []
      // An index loop, not forEach: unanswered requests are HOLES in `got`,
      // which forEach would skip (and so drop instead of moving them on).
      for (let k = 0; k < pending.length; k++) {
        const i = pending[k]
        const a = got[k]
        if (a === undefined || (a.error !== undefined && isNodeFailure(a.error))) {
          stillPending.push(i)
          if (a?.error !== undefined && nodeFault === undefined) nodeFault = a.error
        } else {
          answers[i] = a
        }
      }
      if (stillPending.length > 0 && nodeFault === undefined) {
        if (got.transportError !== undefined) {
          nodeFault = got.transportError
        } else if (Date.now() < deadline) {
          nodeFault = new Error(`[hive-tx] ${stillPending.length} batch requests unanswered by ${node}`)
        } else {
          // Not sent before the CALL's deadline: the budget ran out, not the
          // node. No failure is recorded; the requests end unanswered.
          lastError ??= new Error(`[hive-tx] batch time budget spent with ${stillPending.length} requests unanswered`)
          pending = stillPending
          break
        }
      }
      pending = stillPending
    } catch (e: unknown) {
      if (signal?.aborted) throw e
      nodeFault = e
    }
    if (nodeFault === undefined) {
      rpcHealthTracker.recordSuccess(node, api)
      break
    }
    // One record per node and attempt, however many requests it failed.
    recordError(rpcHealthTracker, node, nodeFault, api)
    rpcHealthTracker.recordSlowFailure(node, Date.now() - start)
    lastError = nodeFault
    if (pending.length > 0 && attempt < retry) await jitterDelay()
  }
  if (pending.length === calls.length) throw lastError
  for (const i of pending) answers[i] = { error: lastError instanceof Error ? lastError : new Error(String(lastError)) }
  return answers as RpcBatchAnswer<T>[]
}

/** Pseudo-method under which a node is marked as not taking batch arrays. */
const BATCH_CAPABILITY = 'jsonrpc.batch'

/** One element of a JSON-RPC batch answer. */
interface JsonRpcBatchElement {
  jsonrpc?: unknown
  id: number
  result?: unknown
  error?: unknown
}

function isBatchElement(value: unknown): value is JsonRpcBatchElement {
  return !!value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'number'
}

/** The `{ code, message }` of a JSON-RPC error answer, if `value` is one. */
function rpcErrorOf(value: unknown): { code: number; message: string; data?: unknown } | undefined {
  const e = value && typeof value === 'object' ? (value as { error?: unknown }).error : undefined
  if (!e || typeof e !== 'object') return undefined
  const { code, message, data } = e as { code?: unknown; message?: unknown; data?: unknown }
  if (typeof code !== 'number' || typeof message !== 'string') return undefined
  return data === undefined ? { code, message } : { code, message, data }
}

/** Plain refusals (not an error object) in a row, per node; 2 mark it. */
const batchRefusals = new Map<string, number>()
const BATCH_REFUSALS_TO_MARK = 2

/** Single calls in flight per node when a batch is sent one by one. */
const SINGLES_CONCURRENCY = 6

/**
 * @internal Test seam and diagnostics for batch support. Not re-exported.
 */
export const __BATCH_SUPPORT__ = {
  reset: (): void => {
    batchRefusals.clear()
    for (const key of [...unsupportedMethods.keys()]) {
      if (key.endsWith(`\n${BATCH_CAPABILITY}`)) unsupportedMethods.delete(key)
    }
  },
  refused: (node: string): number => batchRefusals.get(node) ?? 0,
  markUnsupported: (node: string): void => markLacksMethod(node, BATCH_CAPABILITY)
}

/** The node answered a batch array with something other than a batch answer. */
class BatchRefused extends Error {
  /** True for a plain answer (not a JSON-RPC error object). */
  constructor(message: string, public plain: boolean) {
    super(message)
  }
}

/** An answer error that is about the node, not the request. */
function isNodeFailure(e: RPCError | Error): boolean {
  if (e instanceof RPCError) return isNodeLevelRPCError(e.code, e.message)
  return true
}

/**
 * One node's answers to a batch: one JSON-RPC batch POST, unless the node is
 * known not to take batches. Requests the batch answer left out are re-sent
 * as single calls. A plain refusal (a non-array, non-error answer) twice in a
 * row marks the node as not taking batches for the TTL; a whole-batch error
 * object with a node-level code is a node fault (thrown, so the batch fails
 * over); any other refusal is answered with single calls this time only.
 */
async function batchOnNode<T>(
  node: string,
  calls: RpcCallSpec[],
  timeout: number,
  signal?: AbortSignal,
  deadline = Infinity
): Promise<NodeAnswers<T>> {
  if (lacksMethod(node, BATCH_CAPABILITY)) {
    return singleCallsAsBatch<T>(node, calls, timeout, signal, deadline)
  }
  let partial: NodeAnswers<T>
  try {
    partial = await jsonRPCBatchCall<T>(node, calls, timeout, signal)
  } catch (e) {
    if (!(e instanceof BatchRefused)) throw e
    if (e.plain) {
      const n = (batchRefusals.get(node) ?? 0) + 1
      batchRefusals.set(node, n)
      if (n >= BATCH_REFUSALS_TO_MARK) markLacksMethod(node, BATCH_CAPABILITY)
    }
    return singleCallsAsBatch<T>(node, calls, timeout, signal, deadline)
  }
  // A batch array came back: the node takes batches; its refusal count restarts.
  batchRefusals.delete(node)
  const missing = partial.flatMap((a, i) => (a === undefined ? [i] : []))
  if (missing.length > 0) {
    const filled = await singleCallsAsBatch<T>(node, missing.map((i) => calls[i]), timeout, signal, deadline)
    missing.forEach((i, k) => {
      partial[i] = filled[k]
    })
    if (filled.transportError !== undefined) partial.transportError = filled.transportError
  }
  return partial
}

/**
 * A node's answers, one per request, `undefined` for a request it did not
 * answer. `transportError` is set when some of those were lost to a transport
 * failure (a node fault); without it, unanswered requests were simply not
 * sent before the call's deadline (not the node's fault).
 */
type NodeAnswers<T> = Array<RpcBatchAnswer<T> | undefined> & { transportError?: unknown }

/** Transport failures in a row after which a node gets no more single calls. */
const SINGLES_TRANSPORT_FAILURES_TO_STOP = 2

/**
 * The requests sent one by one to one node, at most SINGLES_CONCURRENCY in
 * flight, answers in order. A failure of one call is that call's answer and
 * never rejects the others. A worker whose call failed in transport stops;
 * after SINGLES_TRANSPORT_FAILURES_TO_STOP such failures in a row (the node
 * died), or once the call's deadline passed, no worker starts another call:
 * the requests not sent are left
 * `undefined`, so the caller moves them to the next node as a unit instead of
 * paying a timeout per request here.
 */
async function singleCallsAsBatch<T>(
  node: string,
  calls: RpcCallSpec[],
  timeout: number,
  signal?: AbortSignal,
  deadline = Infinity
): Promise<NodeAnswers<T>> {
  const answers: NodeAnswers<T> = new Array(calls.length)
  let next = 0
  let transportFailuresInARow = 0
  // Latched: once the node failed twice in a row, a later success of a call
  // already in flight does not reopen it.
  let givenUp = false
  const stopped = () => givenUp || Date.now() >= deadline
  const worker = async () => {
    while (next < calls.length && !stopped()) {
      const i = next++
      try {
        const result = await jsonRPCCall(node, calls[i].method, calls[i].params, timeout, false, signal)
        transportFailuresInARow = 0
        answers[i] = { result: result as T }
      } catch (e: unknown) {
        if (signal?.aborted) throw e
        if (e instanceof RPCError) {
          transportFailuresInARow = 0
          answers[i] = { error: e }
        } else {
          transportFailuresInARow++
          answers.transportError ??= e
          if (transportFailuresInARow >= SINGLES_TRANSPORT_FAILURES_TO_STOP) givenUp = true
          // Left undefined: a transport failure is about the node, so this
          // request moves on with the others that were not answered. This
          // worker stops here: on a dead node every worker stops after its
          // first timeout, so the node costs one timeout, not two, and the
          // call's budget still has room to fail over.
          return
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(SINGLES_CONCURRENCY, calls.length) }, worker))
  return answers
}

/**
 * One batch POST. Resolves with an answer per request, `undefined` for a
 * request the answer left out. Throws BatchRefused for a non-array answer that
 * is not a node fault, and an RPCError for a whole-batch node-level error.
 */
async function jsonRPCBatchCall<T>(
  url: string,
  calls: RpcCallSpec[],
  timeout: number,
  externalSignal?: AbortSignal
): Promise<Array<RpcBatchAnswer<T> | undefined>> {
  const base = Math.floor(Math.random() * 100_000_000)
  const body = calls.map((c, i) => ({ jsonrpc: '2.0', method: c.method, params: c.params, id: base + i }))
  const { signal: tSignal, cleanup: cleanupTimeout } = createTimeoutSignal(timeout)
  const { signal, cleanup: cleanupMerge } = mergeSignals(tSignal, externalSignal)
  let sent = false
  let outcome: keyof NodeCallCount = 'failed'
  try {
    // Counted once, in `finally`: `ok` only once a well-formed reply has been
    // read, so a 200 whose body stalls or does not parse counts as failed.
    sent = true
    const res = await fetch(url, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...serverIdentityHeaders() },
      signal
    })
    if (res.status === 429) outcome = 'rateLimited'
    const release = async () => {
      // An unconsumed body pins a pooled connection.
      try {
        await res.body?.cancel()
      } catch {
        // nothing to release
      }
    }
    if (res.status === 429) {
      await release()
      throw new NodeError(url, 'HTTP 429 Rate Limited', {
        rateLimitMs: parseRetryAfterMs(res.headers.get('Retry-After')),
        isRateLimit: true
      })
    }
    if (res.status >= 500) {
      await release()
      throw new NodeError(url, `HTTP ${res.status} from ${url}`)
    }
    // A 4xx may still carry a JSON-RPC answer (some nodes and routers send
    // their RPC errors that way): read it by the usual per-element and
    // whole-batch rules. Only a 4xx without one is the node refusing us.
    let parsedBody: unknown
    if (!res.ok) {
      let text = ''
      try {
        text = await res.text()
      } catch {
        // unreadable: treated as no JSON-RPC body
      }
      try {
        parsedBody = JSON.parse(text)
      } catch {
        parsedBody = undefined
      }
      const isRpcBody =
        (Array.isArray(parsedBody) && parsedBody.some(isBatchElement)) || rpcErrorOf(parsedBody) !== undefined
      if (!isRpcBody) {
        throw new NodeError(url, `HTTP ${res.status} from ${url}`, { nodeWide: true })
      }
    }
    const parsed: unknown = parsedBody !== undefined ? parsedBody : await res.json()
    // A JSON-RPC answer (an array, or a whole-batch error object): answered.
    if (Array.isArray(parsed) || rpcErrorOf(parsed) !== undefined) outcome = 'ok'
    if (!Array.isArray(parsed)) {
      const e = rpcErrorOf(parsed)
      if (e) {
        if (isNodeLevelRPCError(e.code, e.message)) throw new RPCError(e)
        throw new BatchRefused(`batch refused: ${e.message}`, false)
      }
      throw new BatchRefused('JSONRPC batch answer is not an array', true)
    }
    const byId = new Map<number, JsonRpcBatchElement>()
    for (const item of parsed as unknown[]) {
      if (isBatchElement(item)) byId.set(item.id, item)
    }
    return calls.map((_c, i): RpcBatchAnswer<T> | undefined => {
      const item = byId.get(base + i)
      if (!item || item.jsonrpc !== '2.0') return undefined
      if ('result' in item) return { result: item.result as T }
      const e = rpcErrorOf(item)
      // An error without a numeric code keeps its message ("boom"), not the
      // "[object Object]" of the object itself.
      const message = (item.error as { message?: unknown } | null | undefined)?.message
      return { error: e ? new RPCError(e) : new Error(String(message ?? item.error)) }
    })
  } finally {
    if (sent) countNodeCall(url, outcome)
    cleanupTimeout()
    cleanupMerge()
  }
}

// ── Public API: callRPC for broadcasts ──────────────────────────────────────

/**
 * Broadcast-safe RPC call. Fails over only when re-sending the same signed
 * transaction is safe (see isBroadcastSafeToRetry). A timeout throws at once,
 * unless the caller passes `failoverOnTimeoutUntil`: see that option.
 *
 * Tries each node once (no wrap-around) since broadcast retries are dangerous.
 *
 * @internal Used by Transaction.broadcast()
 */
export const callRPCBroadcast = async <T = any>(
  method: string,
  params: any[] | object = [],
  timeout = config.broadcastTimeout,
  signal?: AbortSignal,
  options: {
    /**
     * Epoch ms until which a node's timeout fails over to the next node instead
     * of throwing. Only for callers that treat the next node's "Duplicate
     * transaction" answer as success (Transaction.broadcast), since the node
     * that timed out may have accepted the transaction. Set it short of the
     * transaction's expiration: a later node would answer "expired" for a
     * transaction the slow node may have included, which reads as definitive.
     */
    failoverOnTimeoutUntil?: number
  } = {}
): Promise<T> => {
  if (!Array.isArray(config.nodes)) {
    throw new Error('config.nodes is not an array')
  }
  if (config.nodes.length === 0) {
    throw new Error('config.nodes is empty')
  }
  const api = apiOf(method)
  // Track which nodes we've already tried - broadcasts must never retry the same node
  const triedNodes = new Set<string>()
  let lastError: any
  // Set once a node has timed out: the transaction may be in, so from then on the
  // failover window bounds every attempt, and the timeout is what gets reported.
  let timeoutError: any
  // The same for a broken connection, which a timeout outranks: the node may still answer.
  let lostError: any

  for (let attempt = 0; attempt < config.nodes.length; attempt++) {
    if (timeoutError && !(Date.now() < (options.failoverOnTimeoutUntil ?? 0))) {
      throw timeoutError
    }
    // Re-evaluate order each attempt so health changes are respected
    const orderedNodes = rpcHealthTracker.getOrderedNodes(config.nodes, api)
    const node = orderedNodes.find((n) => !triedNodes.has(n))
    if (!node) break
    triedNodes.add(node)
    if (signal?.aborted) {
      throw new Error('Aborted')
    }
    try {
      const res = await jsonRPCCall(node, method, params, timeout, false, signal)
      // Deliberately no latency sample for broadcasts: broadcast_transaction_synchronous
      // blocks for block inclusion (~1.5–3s+) regardless of the node's read speed, so
      // feeding it into the shared read EWMA would wrongly demote a fast node for reads.
      // The same nodes are profiled by callRPC read traffic, so a genuinely slow node is
      // still demoted there.
      rpcHealthTracker.recordSuccess(node, api)
      return res as T
    } catch (e: any) {
      // RPCErrors are valid blockchain rejections - never retry. After a timeout or a
      // broken connection only the chain's own refusal says that the transaction is not
      // in: a node that is out of order, busy or behind answers with an error as well, and
      // an expired one may be in already.
      if (e instanceof RPCError) {
        const isChainAnswer =
          (e.code === -32003 || /^\s*Assert Exception:/.test(e.message)) &&
          !/expir|tapos|could not find|unable to acquire/i.test(e.message)
        throw isChainAnswer ? e : (timeoutError ?? lostError ?? e)
      }
      if (signal?.aborted) {
        throw e
      }
      recordError(rpcHealthTracker, node, e, api)
      lastError = e

      // Broadcast safety: only fail over when the request is safe to re-send.
      // `broadcastOperations` signs the tx exactly once and `callRPCBroadcast`
      // reuses that signed payload across nodes, so any case where the next
      // node would dedupe by trx_id is fine. RPCErrors (real blockchain
      // rejections) propagate immediately — see isBroadcastSafeToRetry.
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError'
      const timeoutFailover =
        timedOut && options.failoverOnTimeoutUntil !== undefined && Date.now() < options.failoverOnTimeoutUntil
      if (timedOut) timeoutError ??= e
      else if (isConnectionLost(e)) lostError ??= e
      if (!isBroadcastSafeToRetry(e) && !timeoutFailover) {
        throw timeoutError ?? lostError ?? e
      }
    }
  }

  throw timeoutError ?? lostError ?? lastError
}

// ── Public API: callREST ────────────────────────────────────────────────────

const apiMethods: Record<APIMethods, string> = {
  balance: '/balance-api',
  hafah: '/hafah-api',
  hafbe: '/hafbe-api',
  hivemind: '/hivemind-api',
  hivesense: '/hivesense-api',
  reputation: '/reputation-api',
  'nft-tracker': '/nft-tracker-api',
  hafsql: '/hafsql',
  status: '/status-api'
}

/**
 * Makes REST API calls to Hive blockchain REST endpoints with automatic retry and failover support.
 * Uses per-request retry counters, node health tracking, and timeout support.
 * Wraps around the node list to honor the full retry budget.
 *
 * @template Api - The REST API method type (e.g., 'balance', 'hafah', 'hivemind', etc.)
 * @template P - The endpoint path type for the specified API
 *
 * @param api - The REST API method name to call
 * @param endpoint - The specific endpoint path within the API
 * @param params - Optional parameters for path and query string replacement
 * @param timeout - Request timeout in milliseconds (default: config.timeout)
 * @param retry - Number of retry attempts before throwing an error (default:
 *   config.retry). The wall-clock budget (`config.resilience.totalBudgetFactor`
 *   × timeout) may end the failover walk before the retry count is exhausted.
 *
 * @returns Promise resolving to the API response data with proper typing
 * @throws Error if all retry attempts fail
 *
 * @example
 * ```typescript
 * import { callREST } from 'hive-tx'
 *
 * // Get account balance
 * const balance = await callREST('balance', '/accounts/{account-name}/balances', { "account-name": 'alice' })
 *
 * // Custom timeout and retry settings
 * const data = await callREST('status', '/status', undefined, 10_000, 3)
 * ```
 */
export async function callREST(
  api: APIMethods,
  endpoint: string,
  params?: Record<string, any>,
  timeout?: number,
  retry = config.retry,
  signal?: AbortSignal
): Promise<any> {
  if (!Array.isArray(config.restNodes)) {
    throw new Error('config.restNodes is not an array')
  }
  if (config.restNodes.length === 0) {
    throw new Error('config.restNodes is empty')
  }
  // Same contract as callRPC: an explicit timeout argument is authoritative
  // (no adaptive shortening), and a wall-clock deadline bounds the total
  // failover walk when the whole pool is slow.
  const explicitTimeout = timeout !== undefined
  const ceiling = timeout ?? config.timeout
  const deadline = Date.now() + config.resilience.totalBudgetFactor * ceiling
  // Latency-profile key: api + endpoint TEMPLATE (pre-substitution, so the
  // cardinality is code-defined) — a cheap endpoint's baseline must not set
  // the deadline for a heavy one within the same REST api.
  const restProfileKey = `${api}:${endpoint}`
  // Per-API node override: an API served by only a subset of nodes (e.g.
  // hivesense) uses its own capable-host list so the small retry budget and
  // cold starts aren't wasted on nodes that 404/503 it. Any API without an
  // override (or with an empty one) falls back to the generic restNodes.
  const apiNodes =
    config.restNodesByApi?.[api]?.length
      ? config.restNodesByApi[api]!
      : config.restNodes
  const triedInRound = new Set<string>()
  let lastError: any
  // Track whether the error was already recorded by the HTTP status handler
  let alreadyRecorded = false

  for (let attempt = 0; attempt <= retry; attempt++) {
    if (attempt > 0 && Date.now() >= deadline) {
      break
    }
    // Re-evaluate node order each attempt so health changes are respected.
    // Pass api so per-API cooldowns are respected.
    const orderedNodes = restHealthTracker.getOrderedNodes(apiNodes, api)
    let node = orderedNodes.find((n) => !triedInRound.has(n))
    if (!node) {
      triedInRound.clear()
      node = orderedNodes[0]
    }
    triedInRound.add(node)
    const baseUrl = node + apiMethods[api]
    let path = endpoint as string
    const paramObj = params || ({} as Record<string, any>)
    const processedPathParams = new Set<string>()

    // Replace path params ONLY
    Object.entries(paramObj).forEach(([key, value]) => {
      if (path.includes(`{${key}}`)) {
        path = path.replace(`{${key}}`, encodeURIComponent(String(value)))
        processedPathParams.add(key)
      }
    })
    const url = new URL(baseUrl + path)
    // Add ONLY remaining params as query (if any)
    Object.entries(paramObj).forEach(([key, value]) => {
      if (!processedPathParams.has(key)) {
        if (Array.isArray(value)) {
          value.forEach((v) => url.searchParams.append(key, String(v)))
        } else {
          url.searchParams.set(key, String(value))
        }
      }
    })

    if (signal?.aborted) {
      throw new Error('Aborted')
    }
    alreadyRecorded = false
    // Adaptive per-attempt timeout (see adaptiveAttemptTimeout): a profiled
    // REST node is abandoned at factor×EWMA instead of the full fixed window.
    const { signal: tSignal, cleanup: cleanupTimeout } = createTimeoutSignal(
      adaptiveAttemptTimeout(restHealthTracker, node, restProfileKey, ceiling, explicitTimeout)
    )
    const { signal: restSignal, cleanup: cleanupMerge } = mergeSignals(tSignal, signal)
    const restCleanup = () => { cleanupTimeout(); cleanupMerge() }
    const restCallStart = Date.now()
    try {
      const response = await fetch(url.toString(), {
        signal: restSignal,
        headers: serverIdentityHeaders()
      })
      if (response.status === 404) {
        throw new Error('HTTP 404 - Hint: can happen on wrong params')
      }
      if (response.status === 429) {
        // 0 (no usable Retry-After) → undefined → escalating backoff in recordRateLimit.
        restHealthTracker.recordRateLimit(
          node,
          parseRetryAfterMs(response.headers.get('Retry-After')) || undefined
        )
        alreadyRecorded = true
        throw new Error(`HTTP 429 Rate Limited by ${node}`)
      }
      if (response.status === 503) {
        restHealthTracker.recordFailure(node, api)
        alreadyRecorded = true
        throw new Error(`HTTP 503 Service Unavailable from ${node}`)
      }
      if (!response.ok) {
        restHealthTracker.recordFailure(node, api)
        alreadyRecorded = true
        throw new Error(`HTTP ${response.status} from ${node}`)
      }
      // Read before it counts as a success: a page of a proxy or a cut-off body is the node's failure.
      const body = await response.json()
      restHealthTracker.recordSuccess(node, api, Date.now() - restCallStart, restProfileKey)
      return body
    } catch (e: any) {
      // 404 is not a node issue, don't failover
      if (e?.message?.includes('HTTP 404')) {
        throw e
      }
      // External abort (caller unmounted / React Query cancelled the request) is the
      // client's decision, NOT a node fault. Mirror callRPC: bail before recording any
      // failure or slow-latency sample so a healthy REST node (e.g. an own node) is never
      // demoted by routine navigation/cancellation.
      if (signal?.aborted) {
        throw e
      }
      // Only record if not already recorded by 429/503 handler above
      if (!alreadyRecorded) {
        restHealthTracker.recordFailure(node, api)
      }
      // A slow failure (timeout/abort/slow-5xx — e.g. an own node from a far region) is a
      // latency signal too, so it is demoted by the ranker, not only the failure gate.
      // Measured elapsed; recordSlowFailure floors at LATENCY_SLOW_FAILURE_MS so a fast
      // 404/429 or instant down-node failure is NOT mis-read as "slow".
      restHealthTracker.recordSlowFailure(node, Date.now() - restCallStart, restProfileKey)
      lastError = e

      if (attempt < retry) {
        await jitterDelay()
      }
    } finally {
      restCleanup()
    }
  }

  throw lastError
}

// ── Public API: callWithQuorum ───────────────────────────────────────────────

/** What one node called by callWithQuorum answered, or the error it threw. */
export type QuorumNodeOutcome =
  | { node: string; result: unknown; error?: undefined }
  | { node: string; error: unknown; result?: undefined }

function notifyNodeSettled(
  observer: ((outcome: QuorumNodeOutcome) => void) | undefined,
  outcome: QuorumNodeOutcome
) {
  if (!observer) return
  try {
    observer(outcome)
  } catch {
    // An observer must not change the quorum outcome.
  }
}

/**
 * Make a JSONRPC call with quorum. The method will cross-check the result
 * with `quorum` number of nodes before returning the result.
 * @param method - The API method name (e.g., 'condenser_api.get_accounts')
 * @param params - Parameters for the API method as array or object
 * @param quorum - Default: 2 (recommended)
 * @param signal - Optional abort signal for every node call
 * @param onNodeSettled - Optional observer, told what each node called answered
 *   (`result`) or threw (`error`). It does not change what this returns or
 *   throws: a caller uses it to tell "every node answered nothing" apart from
 *   "every node failed", which both end in the same thrown error.
 */
export const callWithQuorum = async <T = any>(
  method: string,
  params: any[] | object = [],
  quorum = 2,
  signal?: AbortSignal,
  onNodeSettled?: (outcome: QuorumNodeOutcome) => void
): Promise<T> => {
  if (!Array.isArray(config.nodes)) {
    throw new Error('config.nodes is not an Array')
  }
  if (quorum > config.nodes.length) {
    throw new Error('quorum > config.nodes.length')
  }
  // We call random nodes for better security (Fisher-Yates shuffle)
  const shuffleNodes = (arr: string[]) => {
    const a = [...arr]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  let allNodes = shuffleNodes(config.nodes)
  let currentBatchSize = Math.min(quorum, allNodes.length)
  let allResults: any[] = []
  while (currentBatchSize > 0 && allNodes.length > 0) {
    // Take next batch of nodes
    const batchNodes = allNodes.splice(0, currentBatchSize)
    const promises: Promise<any>[] = []
    const batchResults: any[] = []
    // Launch batch calls in parallel
    for (let i = 0; i < batchNodes.length; i++) {
      promises.push(
        jsonRPCCall(batchNodes[i], method, params, undefined, true, signal)
          .then((data) => {
            batchResults.push(data)
            notifyNodeSettled(onNodeSettled, { node: batchNodes[i], result: data })
          })
          .catch((error) => {
            notifyNodeSettled(onNodeSettled, { node: batchNodes[i], error })
          })
      )
    }
    await Promise.all(promises)
    allResults.push(...batchResults)
    // Check for consensus in successful results
    const consensusResult = findConsensus(allResults, quorum)
    if (consensusResult) {
      return consensusResult
    }
    // Prepare next batch
    currentBatchSize = Math.min(quorum, allNodes.length)
    if (currentBatchSize === 0) {
      throw new Error('No more nodes available.')
    }
  }
  throw new Error("Couldn't reach quorum.")
}

function findConsensus(results: any[], quorum: number) {
  const resultGroups = new Map<string, any[]>()
  for (const result of results) {
    const key = JSON.stringify(result)
    if (!resultGroups.has(key)) {
      resultGroups.set(key, [])
    }
    resultGroups.get(key)!.push(result)
  }
  // A falsy result (a node answering null) is never a consensus: the caller
  // keeps asking. It must not shadow a later group that holds a real result,
  // or one lagging node's null hides a post every other node has.
  const consensusGroup = Array.from(resultGroups.values()).find(
    (group) => group.length >= quorum && group[0]
  )
  return consensusGroup ? consensusGroup[0] : null
}
