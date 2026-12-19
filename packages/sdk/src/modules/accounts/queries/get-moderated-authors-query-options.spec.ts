import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { dehydrate, hydrate, QueryClient, QueryObserver } from '@tanstack/react-query'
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

// fetchQuery returns raw cache data; observers apply select.
let client: QueryClient
const selectedNames = (queryClient = client) =>
  new QueryObserver(queryClient, { ...getModeratedAuthorsQueryOptions(), enabled: false })
    .getCurrentResult().data

async function refresh() {
  await client.fetchQuery({ ...getModeratedAuthorsQueryOptions(), staleTime: 0 })
  return selectedNames()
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
    client = new QueryClient()
  })

  afterEach(() => client.clear())

  it('returns the names from both lists without duplicates', async () => {
    answer({
      'ecency/muted': ['reported.spam', 'lure.one'],
      'hiveio/blacklisted': ['lure.one', 'lure.two'],
    })

    expect((await refresh())?.slice().sort()).toEqual(['lure.one', 'lure.two', 'reported.spam'])
    expect(mockCallRPC).toHaveBeenCalledWith('bridge.get_follow_list', {
      observer: 'ecency',
      follow_type: 'muted',
    })
    expect(mockCallRPC).toHaveBeenCalledWith('bridge.get_follow_list', {
      observer: 'hiveio',
      follow_type: 'blacklisted',
    })
  })

  it('keeps the answering list on a cold-cache partial outage', async () => {
    answer({ 'ecency/muted': ['reported.spam'], 'hiveio/blacklisted': new Error('node down') })
    expect(await refresh()).toEqual(['reported.spam'])
  })

  it('throws when every list fails, so the query does not cache an empty list', async () => {
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': new Error('node down') })
    await expect(refresh()).rejects.toThrow()
    expect(client.getQueryData(getModeratedAuthorsQueryOptions().queryKey)).toBeUndefined()
  })

  it('revalidates on mount and does not retry, since a comment thread waits for it', () => {
    const options = getModeratedAuthorsQueryOptions()
    expect(options.refetchOnMount).toBe(true)
    expect(options.retry).toBe(false)
  })

  it('removes bob when the answering list delists him during an outage', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': [] })
    expect(await refresh()).toEqual(['bob'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await refresh()).toEqual([])
  })

  it('retains lure when the list that named lure fails and the other answers', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    expect(await refresh()).toEqual(['bob', 'lure'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await refresh()).toEqual(['lure'])
  })

  it('treats a non-list response as a failed list on a cold cache', async () => {
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'hiveio' ? { unexpected: true } : rows(['reported.spam'])
    )
    expect(await refresh()).toEqual(['reported.spam'])
  })

  it('retains overlapping names until both sources remove them', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['bob'] })
    expect(await refresh()).toEqual(['bob'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await refresh()).toEqual(['bob'])
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': [] })
    expect(await refresh()).toEqual([])
  })

  it('retains the previous result during a complete outage', async () => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await refresh()
    answer({ 'ecency/muted': new Error('node down'), 'hiveio/blacklisted': new Error('node down') })
    await expect(refresh()).rejects.toThrow()
    expect(selectedNames()).toEqual(['bob', 'lure'])
    answer({ 'ecency/muted': [], 'hiveio/blacklisted': new Error('node down') })
    expect(await refresh()).toEqual(['lure'])
  })

  it.each([
    { label: 'non-list response', malformed: { unexpected: true } },
    { label: 'null row', malformed: [null] },
    { label: 'missing name', malformed: [{}] },
    { label: 'non-string name', malformed: [{ name: 123 }] },
    { label: 'empty name', malformed: [{ name: '' }] },
    { label: 'whitespace-only name', malformed: [{ name: '   ' }] },
    { label: 'mixed valid and invalid rows', malformed: [{ name: 'new' }, null] },
  ])('treats $label as a failed snapshot rather than a delisting', async ({ malformed }) => {
    answer({ 'ecency/muted': ['bob'], 'hiveio/blacklisted': ['lure'] })
    await refresh()
    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) => {
      if (params.observer === 'hiveio') throw new Error('node down')
      return malformed
    })
    await expect(refresh()).rejects.toThrow()
    expect(selectedNames()).toEqual(['bob', 'lure'])

    mockCallRPC.mockImplementation(async (_method: string, params: { observer: string }) =>
      params.observer === 'ecency' ? malformed : rows([])
    )
    // The valid empty list removes lure; the malformed list cannot remove bob.
    expect(await refresh()).toEqual(['bob'])
  })

  it('stores names trimmed, so a padded row still matches the author', async () => {
    answer({ 'ecency/muted': [' bob '], 'hiveio/blacklisted': ['lure\n'] })
    expect(await refresh()).toEqual(['bob', 'lure'])
  })

  it('reuses one select function, so observers do not rerun it on every render', () => {
    expect(getModeratedAuthorsQueryOptions().select).toBe(getModeratedAuthorsQueryOptions().select)
  })

  it('hydrates per-list data from prefetch and selects the same string array', async () => {
    const options = getModeratedAuthorsQueryOptions()
    answer({ 'ecency/muted': ['bob', 'lure'], 'hiveio/blacklisted': ['lure'] })
    await client.prefetchQuery(options)
    const other = new QueryClient()
    try {
      hydrate(other, dehydrate(client))
      expect(other.getQueryData(options.queryKey)).toEqual({
        'ecency/muted': ['bob', 'lure'],
        'hiveio/blacklisted': ['lure'],
      })
      expect(selectedNames(other)).toEqual(['bob', 'lure'])
      expect(other.getQueryCache().getAll()).toHaveLength(1)
      expect(mockCallRPC).toHaveBeenCalledTimes(2)
    } finally {
      other.clear()
    }
  })
})
