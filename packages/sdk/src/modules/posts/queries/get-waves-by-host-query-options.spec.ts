import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getWavesByHostQueryOptions } from './get-waves-by-host-query-options'

const mockCallRPC = vi.hoisted(() => vi.fn())
const mockGetVisibleFirstLevelThreadItems = vi.hoisted(() => vi.fn())
const mockMapThreadItemsToWaveEntries = vi.hoisted(() => vi.fn())

// Only callRPC needs stubbing; @/modules/core (QueryKeys) is used as-is. The
// hive-tx subpath mock below is intercepted even when imported via the core barrel.
vi.mock('@/modules/core/hive-tx', () => ({
  callRPC: mockCallRPC,
  callRPCWithFallback: vi.fn(async (primary: { method: string; params: unknown }) => ({ result: await mockCallRPC(primary.method, primary.params), method: primary.method })),
}))

vi.mock('../utils/waves-helpers', () => ({
  getVisibleFirstLevelThreadItems: mockGetVisibleFirstLevelThreadItems,
  mapThreadItemsToWaveEntries: mockMapThreadItemsToWaveEntries
}))

const HOST = 'ecency.waves'

function makeContainer(permlink: string, postId: number) {
  return { author: HOST, permlink, post_id: postId, stats: { gray: false } }
}

// Drive the first page of the infinite query (pageParam === undefined).
function loadFirstPage(host = HOST) {
  const options = getWavesByHostQueryOptions(host)
  type QueryFn = NonNullable<typeof options.queryFn>
  return (options.queryFn as QueryFn)({ pageParam: undefined } as Parameters<QueryFn>[0])
}

describe('getWavesByHostQueryOptions getThreads', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  it('returns the first non-gray container\'s waves on the happy path', async () => {
    const container = makeContainer('c-a', 1)
    const waves = [{ author: 'bob', permlink: 'w1', container }]
    mockCallRPC.mockResolvedValue([container])
    mockGetVisibleFirstLevelThreadItems.mockResolvedValue([{ author: 'bob', permlink: 'w1' }])
    mockMapThreadItemsToWaveEntries.mockReturnValue(waves)

    await expect(loadFirstPage()).resolves.toEqual(waves)
    expect(mockGetVisibleFirstLevelThreadItems).toHaveBeenCalledTimes(1)
  })

  // Regression: a transient bridge.get_discussion failure on ONE container
  // (RPC timeout / node error / oversized late-day container) must not collapse
  // the whole "For you" feed into the "Nothing here" empty/error state. The
  // scan should skip that container and surface the next one's waves instead.
  it('skips a container whose get_discussion throws and returns the next container\'s waves', async () => {
    const containerA = makeContainer('c-a', 1)
    const containerB = makeContainer('c-b', 2)
    const waves = [{ author: 'bob', permlink: 'w1', container: containerB }]
    mockCallRPC.mockResolvedValue([containerA, containerB])
    mockGetVisibleFirstLevelThreadItems
      .mockRejectedValueOnce(new Error('RPC timeout')) // containerA get_discussion fails
      .mockResolvedValueOnce([{ author: 'bob', permlink: 'w1' }]) // containerB succeeds
    mockMapThreadItemsToWaveEntries.mockReturnValue(waves)

    await expect(loadFirstPage()).resolves.toEqual(waves)
    expect(mockGetVisibleFirstLevelThreadItems).toHaveBeenCalledTimes(2)
    expect(mockMapThreadItemsToWaveEntries).toHaveBeenCalledWith(
      [{ author: 'bob', permlink: 'w1' }],
      // A normalized copy of containerB (the response is no longer mutated in place).
      expect.objectContaining({ ...containerB, host: HOST, id: `${HOST}/c-b` }),
      HOST
    )
  })

  // A failed read is not "no more waves": as an empty page it would end the
  // list, and show a first page as an empty feed without a retry.
  it('fails when the containers can not be read', async () => {
    mockCallRPC.mockRejectedValue(new Error('RPC timeout'))

    await expect(loadFirstPage()).rejects.toThrow('RPC timeout')
    expect(mockGetVisibleFirstLevelThreadItems).not.toHaveBeenCalled()
  })

  it('fails when no container has waves to show and one could not be read', async () => {
    mockCallRPC
      .mockResolvedValueOnce([makeContainer('c-a', 1), makeContainer('c-b', 2)])
      .mockResolvedValueOnce([])
    mockGetVisibleFirstLevelThreadItems
      .mockRejectedValueOnce(new Error('RPC timeout'))
      .mockResolvedValueOnce([])

    await expect(loadFirstPage()).rejects.toThrow('RPC timeout')
  })

  it('fails when the scan stops at its limit after containers that could not be read', async () => {
    let id = 0
    mockCallRPC.mockImplementation(async () => [makeContainer(`c-${++id}`, id)])
    mockGetVisibleFirstLevelThreadItems.mockRejectedValue(new Error('RPC timeout'))

    await expect(loadFirstPage()).rejects.toThrow('RPC timeout')
  })

  it('goes on with older waves after a page that could not be read, and ends behind the last', async () => {
    const container = makeContainer('c-a', 1)
    const older = makeContainer('c-b', 2)
    const wave = (permlink: string, of: object) => ({ author: 'bob', permlink, container: of })
    mockGetVisibleFirstLevelThreadItems.mockResolvedValue([{ author: 'bob', permlink: 'w' }])
    mockMapThreadItemsToWaveEntries.mockImplementation((_items, of) => [wave(`in-${of.permlink}`, of)])

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const list = new InfiniteQueryObserver(client, getWavesByHostQueryOptions(HOST))
    mockCallRPC.mockResolvedValueOnce([container])
    await list.fetchNextPage()

    mockCallRPC.mockRejectedValueOnce(new Error('RPC timeout'))
    await list.fetchNextPage()
    expect(list.getCurrentResult().isFetchNextPageError).toBe(true)
    expect(list.getCurrentResult().hasNextPage).toBe(true)

    mockCallRPC.mockResolvedValueOnce([container, older])
    await list.fetchNextPage()
    expect(list.getCurrentResult().data?.pages.flat().map((w) => w.permlink)).toEqual(['in-c-a', 'in-c-b'])

    mockCallRPC.mockResolvedValueOnce([older]).mockResolvedValueOnce([])
    await list.fetchNextPage()
    expect(list.getCurrentResult().isError).toBe(false)
    expect(list.getCurrentResult().hasNextPage).toBe(false)
    client.clear()
  })
})
