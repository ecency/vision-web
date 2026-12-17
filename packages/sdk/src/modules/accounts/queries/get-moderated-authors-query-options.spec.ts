import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { QueryKeys } from '@/modules/core'
import { getModeratedAuthorsQueryOptions } from './get-moderated-authors-query-options'

const mockCallRPC = vi.hoisted(() => vi.fn())

vi.mock('@/modules/core/hive-tx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/core/hive-tx')>()
  return {
    ...actual,
    callRPC: mockCallRPC,
  }
})

const rows = (names: string[]) =>
  names.map((name) => ({ name, blacklist_description: '', muted_list_description: '' }))

// Exercise the real query cache across successive refreshes.
let client: QueryClient
function runQueryFn(options = getModeratedAuthorsQueryOptions()) {
  return client.fetchQuery({ ...options, staleTime: 0 })
}

// Answer by the list asked for, so the spec does not depend on request order.
function answer(lists: Record<string, string[] | Error>) {
  mockCallRPC.mockImplementation(async (_method: string, params: { observer: string; follow_type: string }) => {
    const result = lists[`${params.observer}/${params.follow_type}`]
    if (result instanceof Error) throw result
    return rows(result ?? [])
  })
}

describe('getModeratedAuthorsQueryOptions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  })

  afterEach(() => client.clear())

  it('returns the names from both lists without duplicates', async () => {
    answer({
      'ecency/muted': ['reported.spam', 'lure.one'],
      'hiveio/blacklisted': ['lure.one', 'lure.two'],
    })

    const result = await runQueryFn(getModeratedAuthorsQueryOptions())

    expect([...result].sort()).toEqual(['lure.one', 'lure.two', 'reported.spam'])
    expect(mockCallRPC).toHaveBeenCalledWith('bridge.get_follow_list', {
      observer: 'ecency',
      follow_type: 'muted',
    })
    expect(mockCallRPC).toHaveBeenCalledWith('bridge.get_follow_list', {
      observer: 'hiveio',
      follow_type: 'blacklisted',
    })
  })

  it('keeps the other list when one request fails', async () => {
    answer({
      'ecency/muted': ['reported.spam'],
      'hiveio/blacklisted': new Error('node down'),
    })

    await expect(runQueryFn(getModeratedAuthorsQueryOptions())).resolves.toEqual(['reported.spam'])
  })

  it('throws when every list fails, so the query retries instead of caching nothing', async () => {
    answer({
      'ecency/muted': new Error('node down'),
      'hiveio/blacklisted': new Error('node down'),
    })

    await expect(runQueryFn(getModeratedAuthorsQueryOptions())).rejects.toThrow()
  })

  it('revalidates on mount and does not retry, since a comment thread waits for it', () => {
    const options = getModeratedAuthorsQueryOptions()
    expect(options.refetchOnMount).toBe(true)
    expect(options.retry).toBe(false)
  })

  it('keeps the names last loaded for a list that fails on a later refresh', async () => {
    answer({ 'ecency/muted': ['reported.spam'], 'hiveio/blacklisted': ['lure.two'] })
    await runQueryFn()
    answer({ 'ecency/muted': ['reported.spam'], 'hiveio/blacklisted': new Error('node down') })
    const result = await runQueryFn()

    expect([...result].sort()).toEqual(['lure.two', 'reported.spam'])
  })

  it('treats a reply that is not a list as a failed list, keeping the other one', async () => {
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'hiveio' ? { unexpected: true } : rows(['reported.spam'])
    )

    await expect(runQueryFn(getModeratedAuthorsQueryOptions())).resolves.toEqual(['reported.spam'])
  })

  it('removes names delisted by the answering source during an outage', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': [] })
    expect(await runQueryFn()).toEqual(['bob'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual([])
    expect(client.getQueryData(getModeratedAuthorsQueryOptions().queryKey)).toEqual([])
  })

  it('retains overlapping names until both sources have removed them', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['bob'] })
    expect(await runQueryFn()).toEqual(['bob'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual(['bob'])
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': [] })
    expect(await runQueryFn()).toEqual([])
  })

  it('retains cache on a complete outage and accepts later recovery', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': new Error('node down') })
    await expect(runQueryFn()).rejects.toThrow()
    expect(client.getQueryData(getModeratedAuthorsQueryOptions().queryKey)).toEqual(['bob', 'lure'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual(['lure'])
  })

  it('retains unattributed legacy names only until each source has answered', async () => {
    client.setQueryData(getModeratedAuthorsQueryOptions().queryKey, ['old'])
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual(['bob', 'old'])
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': ['lure'] })
    expect(await runQueryFn()).toEqual(['bob', 'lure'])
  })

  it('does not share list history between query clients', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    const other = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    try {
      answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
      expect(await other.fetchQuery(getModeratedAuthorsQueryOptions())).toEqual([])
    } finally {
      other.clear()
    }
  })

  it('retains known names when a later source response is malformed', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'hiveio' ? { unexpected: true } : rows([])
    )
    expect(await runQueryFn()).toEqual(['lure'])
  })

  it('shares the refresh across concurrent callers', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    expect(await Promise.all([runQueryFn(), runQueryFn()])).toEqual([
      ['bob', 'lure'], ['bob', 'lure'],
    ])
    expect(mockCallRPC).toHaveBeenCalledTimes(2)
  })

  it('keeps source history when the inactive public cache entry is removed', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    client.removeQueries({ queryKey: getModeratedAuthorsQueryOptions().queryKey, exact: true })
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual(['lure'])
  })

  it('clears source history together with the query client', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    client.clear()
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual([])
  })

  it('does not restore removed history when an in-flight refresh is cleared', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    mockCallRPC.mockImplementation(async () => {
      await gate
      return rows(['old'])
    })
    const refresh = runQueryFn()
    const settled = refresh.catch(() => undefined)
    client.clear()
    release()
    await settled
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual([])
  })

  it('refreshes once when an active public query is invalidated by accounts prefix', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    const options = getModeratedAuthorsQueryOptions()
    await runQueryFn(options)
    const observer = new QueryObserver(client, options)
    const unsubscribe = observer.subscribe(() => {})
    try {
      mockCallRPC.mockClear()
      answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
      await client.invalidateQueries({ queryKey: QueryKeys.accounts._prefix })
      expect(observer.getCurrentResult().data).toEqual(['lure'])
      expect(mockCallRPC).toHaveBeenCalledTimes(2)
    } finally {
      unsubscribe()
    }
  })

  it.each(['public', 'accounts'] as const)(
    'restarts the first source refresh after %s invalidation with a legacy public cache',
    async (scope) => {
      const options = getModeratedAuthorsQueryOptions()
      // The public query has data, but no attributed source history exists yet.
      client.setQueryData(options.queryKey, ['legacy'], { updatedAt: 1 })
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      let requests = 0
      mockCallRPC.mockImplementation(async () => {
        if (++requests <= 2) {
          await gate
          return rows(['outdated'])
        }
        return rows(['fresh'])
      })
      const observer = new QueryObserver(client, options)
      const unsubscribe = observer.subscribe(() => {})
      try {
        await vi.waitFor(() => expect(requests).toBe(2))
        const invalidation = client.invalidateQueries({
          queryKey: scope === 'public' ? options.queryKey : QueryKeys.accounts._prefix,
        })
        release()
        await invalidation
        expect(observer.getCurrentResult().data).toEqual(['fresh'])
        expect(requests).toBe(4)
      } finally {
        release()
        unsubscribe()
      }
    },
  )

  it.each(['invalidation', 'unmount'] as const)(
    'ignores late responses after %s and preserves the replacement source history',
    async (restart) => {
      const options = getModeratedAuthorsQueryOptions()
      answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
      await runQueryFn()
      // Make the public result stale while keeping the attributed history.
      client.setQueryData(options.queryKey, ['bob', 'lure'], { updatedAt: 1 })
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      let requests = 0
      mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) => {
        if (++requests <= 2) {
          await gate
          return rows(['outdated'])
        }
        return rows(params.observer === 'hiveio' ? ['fresh'] : [])
      })
      const observer = new QueryObserver(client, options)
      const unsubscribe = observer.subscribe(() => {})
      try {
        await vi.waitFor(() => expect(requests).toBe(2))
        let replacement: Promise<unknown>
        if (restart === 'unmount') {
          unsubscribe()
          replacement = runQueryFn()
        } else {
          replacement = client.invalidateQueries({ queryKey: options.queryKey })
        }
        await vi.waitFor(() => expect(requests).toBe(4))
        await replacement
        expect(client.getQueryData(options.queryKey)).toEqual(['fresh'])
        // The cancelled transport is not abortable; finish it after the new
        // request has committed and allow its promise continuations to settle.
        release()
        await gate
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(client.getQueryData(options.queryKey)).toEqual(['fresh'])
        // A subsequent outage must retain the replacement source history,
        // not the older RPC result which completed late.
        answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
        expect(await runQueryFn()).toEqual(['fresh'])
      } finally {
        release()
        unsubscribe()
      }
    },
  )

  it('loads moderation lists when AbortSignal.throwIfAborted is unavailable', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'throwIfAborted')
    Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
      configurable: true,
      value: undefined,
    })
    try {
      answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
      expect(await runQueryFn()).toEqual(['bob', 'lure'])
      expect(mockCallRPC).toHaveBeenCalledTimes(2)
    } finally {
      if (descriptor) {
        Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', descriptor)
      } else {
        Reflect.deleteProperty(AbortSignal.prototype, 'throwIfAborted')
      }
    }
  })

  it.each([
    { label: 'null row', malformed: [null] },
    { label: 'missing name', malformed: [{}] },
    { label: 'non-string name', malformed: [{ name: 123 }] },
    { label: 'empty name', malformed: [{ name: '' }] },
    { label: 'whitespace-only name', malformed: [{ name: '   ' }] },
    { label: 'mixed valid and invalid rows', malformed: [{ name: 'new' }, null] },
  ])('treats $label as a failed snapshot rather than a delisting', async ({ malformed }) => {
    const options = getModeratedAuthorsQueryOptions()
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await runQueryFn()
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) => {
      if (params.observer === 'hiveio') throw new Error('node down')
      return malformed
    })
    // Neither source returned a valid snapshot. The last successful result
    // must survive, just as it does when both RPC requests reject.
    await expect(runQueryFn()).rejects.toThrow()
    expect(client.getQueryData(options.queryKey)).toEqual(['bob', 'lure'])

    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'ecency' ? malformed : rows([])
    )
    // A valid empty response can delist lure, but the invalid response cannot
    // establish that bob was delisted.
    expect(await runQueryFn()).toEqual(['bob'])

    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await runQueryFn()).toEqual([])
  })

  it('matches a per-source snapshot oracle across two successive refreshes', async () => {
    // Each source can return a valid empty, unique or overlapping snapshot,
    // reject, or return malformed data. Cross every pair of source outcomes
    // across two refreshes, including a cold cache and both source directions.
    const outcomes: (string[] | 'error' | 'malformed')[] = [
      [], ['bob'], ['lure'], ['bob', 'lure'], 'error', 'malformed',
    ]
    const rounds = outcomes.flatMap((muted) => outcomes.map((blacklisted) => [muted, blacklisted]))
    const options = getModeratedAuthorsQueryOptions()
    for (const first of rounds) {
      for (const second of rounds) {
        client.clear()
        const history: string[][] = [[], []]
        let published: string[] | undefined
        for (const round of [first, second]) {
          mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) => {
            const outcome = round[params.observer === 'ecency' ? 0 : 1]
            if (outcome === 'error') throw new Error('node down')
            if (outcome === 'malformed') return [{ name: 'unexpected' }, null]
            return rows(outcome)
          })
          // Independent reference rule: replace only a complete valid snapshot.
          if (round.every((outcome) => !Array.isArray(outcome))) {
            await expect(runQueryFn()).rejects.toThrow()
          } else {
            round.forEach((outcome, index) => {
              if (Array.isArray(outcome)) history[index] = outcome
            })
            published = Array.from(new Set(history.flat()))
            expect((await runQueryFn()).slice().sort()).toEqual(published.slice().sort())
          }
          expect(client.getQueryData<string[]>(options.queryKey)?.slice().sort())
            .toEqual(published?.slice().sort())
        }
      }
    }
  }, 30_000)
})
