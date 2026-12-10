import { describe, it, expect, vi, beforeEach } from 'vitest'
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

// The query function reads the previous result through the context's client.
function runQueryFn<T extends { queryFn?: unknown; queryKey: readonly unknown[] }>(
  options: T,
  previous?: string[]
) {
  const queryFn = options.queryFn as (context: unknown) => Promise<string[]>
  return queryFn({
    queryKey: options.queryKey,
    client: { getQueryData: () => previous },
  })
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
  })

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
    answer({ 'ecency/muted': ['reported.spam'], 'hiveio/blacklisted': new Error('node down') })
    const result = await runQueryFn(getModeratedAuthorsQueryOptions(), ['reported.spam', 'lure.two'])

    expect([...result].sort()).toEqual(['lure.two', 'reported.spam'])
  })

  it('treats a reply that is not a list as a failed list, keeping the other one', async () => {
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'hiveio' ? { unexpected: true } : rows(['reported.spam'])
    )

    await expect(runQueryFn(getModeratedAuthorsQueryOptions())).resolves.toEqual(['reported.spam'])
  })
})
